"""The brief model: one reader's weekly brief as plain data, built from the pool. Renderers turn it into Word, PowerPoint,
Excel, or Markdown. Every format says the same thing.

The model applies the reader's routing (spec 24 aperture and spec 29 priority) and reader profile (spec 39) to the shared
signals. The profile orders signals within a priority tier and hides none. It never changes a shared fact. Citations stay as signal ids until a renderer prints the outlet, the date, and the link.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Mapping, Sequence

from grit.core.canonical import canonical_hash
from grit.core.corrections import ledger_view
from grit.core.routing import aperture_routing
from grit.ontology.pack import load_ontology_pack
from grit.pipeline.exposure_snapshot import EXPOSURE_MAX_AGE_DAYS, ExposureRecord, PrincipalAsk
from grit.pool import Pool
from grit.profiles import Profile
from grit.profiles.emphasis import profile_effect
from grit.profiles.memory import build_memory
from grit.report.sentences import split_sentences
from grit.settings import CONFIG_DIR

CITE = re.compile(r"\[((?:SIG-[0-9a-f]{16})(?:\s*,\s*SIG-[0-9a-f]{16})*)\]")
STATUS = "DRAFT_FOR_REVIEW"
PROJECT_TIER_LABEL = {"TIER_1_ACTIVE": "Tier-1 active", "PIPELINE": "Pipeline"}


@dataclass(frozen=True)
class TierOnePhysicalThreat:
    signal_id: str
    title: str
    tier: int
    reader_band: str
    override_rule_id: str
    override_reason: str
    outlet: str
    published_at: str
    url: str | None


@dataclass(frozen=True)
class ExposureAskBlock:
    """Typed Exposure & Ask report block built from the approved contracts."""

    pack: str
    exposures: tuple[ExposureRecord, ...]
    principal_ask: PrincipalAsk | None
    owner_label: str | None
    owner_role: str | None
    red_triggers: tuple[str, ...]
    tier1_physical_threats: tuple[TierOnePhysicalThreat, ...]
    stale_warning: str | None


def _exposure_ask_raw(config: Mapping[str, Any]) -> Mapping[str, Any] | None:
    direct = config.get("principal_ask") or config.get("principalAsk")
    context = config.get("weekly_context") or {}
    snapshot = config.get("exposure_snapshot") or {}
    value = (
        direct
        or context.get("principal_ask")
        or context.get("principalAsk")
        or snapshot.get("principal_ask")
        or snapshot.get("principalAsk")
    )
    return value if isinstance(value, Mapping) else None


def exposure_ask_block(
    run: Mapping[str, Any],
    routed: Sequence[Mapping[str, Any]],
    *,
    profiles: Any = None,
) -> ExposureAskBlock:
    """Normalise the approved exposure snapshot and principal ask for one pack.

    Physical-threat overrides are collected from every routed assessment before the
    Spec-49 section cap is applied.
    """
    from grit.core.overrides import OVERRIDE_STAFF_THREAT, reader_band_of
    from grit.pipeline.exposure_snapshot import (
        exposure_freshness,
        normalize_exposure_records,
        normalize_principal_ask,
    )
    from grit.profiles import load_profiles

    config = run.get("config") or {}
    pack = str(run.get("pack") or "").strip()
    snapshot = config.get("exposure_snapshot")
    exposures: tuple[Any, ...] = ()
    stale_warning = None
    if isinstance(snapshot, Mapping) and not snapshot.get("notSupplied"):
        # snapshot_summary intentionally omits row references from the report
        # view. Restore its source-level reference before the typed normaliser;
        # no snapshot field is interpreted here.
        report_snapshot = dict(snapshot)
        report_snapshot.setdefault("pack", pack)
        source_reference = "; ".join(str(item) for item in snapshot.get("sources") or [])
        for section in ("sites", "travel", "projects", "financial", "alerts"):
            if section in report_snapshot:
                report_snapshot[section] = [
                    {**dict(row), "reference": str(row.get("reference") or source_reference)}
                    for row in report_snapshot.get(section) or []
                ]
        exposures = tuple(normalize_exposure_records(report_snapshot, pack=pack))
        run_date = date.fromisoformat(str(run["run_date"]))
        as_at_text, stale = exposure_freshness(snapshot, run_date=run_date)
        as_at = date.fromisoformat(as_at_text)
        if stale:
            stale_warning = (
                f"STALE EXPOSURE DATA: the approved snapshot is dated "
                f"{as_at.isoformat()}. It is older than {EXPOSURE_MAX_AGE_DAYS} days "
                "or does not agree with the report run date. Reconfirm staff counts and safety."
            )

    known_profiles = load_profiles() if profiles is None else profiles
    profile_map = (
        known_profiles if isinstance(known_profiles, Mapping)
        else {str(profile.profile_id): profile for profile in known_profiles}
    )
    ask_raw = _exposure_ask_raw(config)
    ask = normalize_principal_ask(ask_raw, pack=pack, profiles=profile_map) if ask_raw is not None else None
    profile = profile_map.get(ask.owner_profile_id) if ask else None
    threats = []
    seen: set[str] = set()
    for row in routed:
        priority = row.get("priority") if isinstance(row.get("priority"), Mapping) else row.get("priority_json")
        if isinstance(priority, str):
            continue
        if not isinstance(priority, Mapping) or priority.get("override_rule_id") != OVERRIDE_STAFF_THREAT:
            continue
        editorial = row.get("editorial") if isinstance(row.get("editorial"), Mapping) else {}
        editorial_decision = editorial.get("decision")
        if editorial_decision is not None:
            if editorial_decision not in {"INCLUDE", "WATCH"}:
                continue
        elif row.get("decision") not in {"KEEP", "INCLUDE", "WATCH"}:
            continue
        signal_id = str(row.get("signal_id") or "")
        if signal_id in seen:
            continue
        seen.add(signal_id)
        threats.append(TierOnePhysicalThreat(
            signal_id=signal_id,
            title=str(row.get("title") or signal_id),
            tier=1,
            reader_band=reader_band_of(row),
            override_rule_id=OVERRIDE_STAFF_THREAT,
            override_reason=str(priority.get("override_reason") or ""),
            outlet=str(row.get("publisher") or "source"),
            published_at=str(row.get("published_at") or "")[:10],
            url=str(row["url"]) if row.get("url") is not None else None,
        ))
    return ExposureAskBlock(
        pack=pack,
        exposures=exposures,
        principal_ask=ask,
        owner_label=getattr(profile, "label", None),
        owner_role=getattr(profile, "role", None),
        red_triggers=tuple(ask.red_triggers) if ask else (),
        tier1_physical_threats=tuple(threats),
        stale_warning=stale_warning,
    )


def exposure_ask_record(block: ExposureAskBlock) -> dict[str, Any]:
    """The serialisable report-model view of a typed ExposureAskBlock."""
    ask = block.principal_ask
    return {
        "pack": block.pack,
        "exposures": [
            {
                "country": row.country,
                "entity": row.entity,
                "staff_count": row.staff_count,
                "staff_scope": row.staff_scope,
                "snapshot_date": row.snapshot_date.isoformat(),
                "last_safety_confirmation": (
                    row.last_safety_confirmation.isoformat() if row.last_safety_confirmation else None
                ),
                "status": row.status,
                "record_type": row.record_type,
            }
            for row in block.exposures
        ],
        "principal_ask": None if ask is None else {
            "text": ask.text,
            "owner_profile_id": ask.owner_profile_id,
            "owner_label": block.owner_label,
            "owner_role": block.owner_role,
            "due_date": ask.due_date.isoformat(),
        },
        "red_triggers": list(block.red_triggers),
        "tier1_physical_threats": [
            {
                "signal_id": row.signal_id,
                "title": row.title,
                "tier": row.tier,
                "reader_band": row.reader_band,
                "override_rule_id": row.override_rule_id,
                "override_reason": row.override_reason,
                "outlet": row.outlet,
                "published_at": row.published_at,
                "url": row.url,
            }
            for row in block.tier1_physical_threats
        ],
        "stale_warning": block.stale_warning,
    }


def fmt_date(value: str | None) -> str | None:
    for pattern in ("%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d"):
        try:
            parsed = datetime.strptime(str(value or ""), pattern)
            return f"{parsed.day} {parsed.strftime('%b %Y')}"
        except ValueError:
            continue
    return None


def fmt_when(value: str | None) -> str | None:
    """The publication date, with the time when the source states one: '3 Oct 2026, 08:15 UTC'."""
    try:
        parsed = datetime.strptime(str(value or ""), "%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        return fmt_date(value)
    day = f"{parsed.day} {parsed.strftime('%b %Y')}"
    return day if (parsed.hour, parsed.minute, parsed.second) == (0, 0, 0) else f"{day}, {parsed.strftime('%H:%M')} UTC"


def normalize_rendered_spacing(text: str) -> str:
    """Join sentence punctuation without splitting decimals or dotted abbreviations."""
    value = re.sub(
        r"\b((?:[A-Z]\.\s+)+[A-Z]\.)",
        lambda match: re.sub(r"\s+", "", match.group(1)),
        str(text or ""),
    )
    return re.sub(r"(?<=[a-z)\]])\.(?=[A-Z])", ". ", value)


def text_only(runs: Sequence[Mapping[str, Any]]) -> str:
    """Runs as one line of text with the citations left out, for a table whose source column lists them."""
    text = re.sub(r"\s+([.,;])", r"\1", re.sub(r"\s+", " ", "".join(run["text"] for run in runs if "text" in run))).strip()
    return normalize_rendered_spacing(text)


def window_label(run_date: date, days: int) -> str:
    """The window the keep rule uses: the run date and the days - 1 days before it."""
    start = run_date - timedelta(days=days - 1)
    if start.year == run_date.year:
        return f"{start.day} {start.strftime('%B')} – {run_date.day} {run_date.strftime('%B %Y')}"
    return f"{start.day} {start.strftime('%B %Y')} – {run_date.day} {run_date.strftime('%B %Y')}"


def citations(text: str | None, signals: Mapping[str, Mapping[str, Any]]) -> tuple[list[dict[str, Any]], list[dict[str, str | None]]]:
    """Split text at its citation marks. Returns runs [{text}|{cite:[...]}] and the distinct sources cited."""
    from grit.acquisition.brave_plan import canonical_url

    runs: list[dict[str, Any]] = []
    cited: dict[str, dict[str, str | None]] = {}
    seen_pages: set[str] = set()
    last = 0
    from grit.agents.checks import INTERNAL_CLAIM

    for match in CITE.finditer(text or ""):
        if match.start() > last:
            runs.append({"text": text[last : match.start()]})
        sentence = re.split(r"(?<=[.!?])\s+", text[last : match.start()].strip())[-1]
        if INTERNAL_CLAIM.search(sentence):
            last = match.end()  # no outlet can stand behind the business's own status, so the mark is dropped
            continue
        refs = []
        for signal_id in (part.strip() for part in match.group(1).split(",")):
            signal = signals.get(signal_id)
            if signal is None:
                continue
            ref = {
                "signal_id": signal_id, "outlet": signal.get("publisher") or "source", "date": fmt_date(signal.get("published_at")),
                "when": fmt_when(signal.get("published_at")), "url": signal.get("url"), "title": signal.get("title"),
            }
            page = canonical_url(str(signal.get("url") or "")) if signal.get("url") else f"signal:{signal_id}"
            if page in seen_pages:
                continue
            stated = [fmt_date(day) for day in signal.get("event_dates") or [] if day != str(signal.get("published_at") or "")[:10]]
            if stated and ref.get("when"):
                ref["when"] = f"{ref['when']}; event dated {', '.join(stated)}"
            scope_label = {"HINDSIGHT": "hindsight", "EARLIER_CONTEXT": "earlier context"}.get(signal.get("time_scope"))
            if scope_label:
                for key in ("date", "when"):
                    if ref.get(key):
                        ref[key] = f"{ref[key]} ({scope_label})"
            refs.append(ref)
            cited[signal_id] = ref
            seen_pages.add(page)
        if refs:
            runs.append({"cite": refs})
        last = match.end()
    if last < len(text or ""):
        runs.append({"text": text[last:]})
    return runs, list(cited.values())


def plain(runs: Sequence[Mapping[str, Any]]) -> str:
    """Runs as one line of text with citations in the reference style: (Outlet, 1 Oct 2026)."""
    parts = []
    for run in runs:
        if "text" in run:
            parts.append(run["text"])
        else:
            if parts and not str(parts[-1]).endswith((" ", "\n", "(")):
                parts.append(" ")
            parts.append("(" + "; ".join(f"{ref['outlet']}, {ref['date']}" if ref.get("date") else str(ref["outlet"]) for ref in run["cite"]) + ")")
    text = re.sub(r"\s+([.,;:?!])", r"\1", re.sub(r"\s+", " ", "".join(parts))).strip()
    return normalize_rendered_spacing(text)


def _signals(pool: Pool, ids: set[str]) -> dict[str, dict[str, Any]]:
    found = {}
    for signal_id in ids:
        signal = pool.signal(signal_id)
        if signal:
            found[signal_id] = signal
    return found


def _cited_ids(*texts: str | None) -> set[str]:
    found: set[str] = set()
    for text in texts:
        for group in CITE.findall(text or ""):
            found.update(part.strip() for part in group.split(","))
    return found


def routed_signals(pool: Pool, run_id: str, profile: Profile) -> list[dict[str, Any]]:
    """Every kept signal with this reader's route and profile effect. Signals outside the aperture stay in the list with the
    reason. The profile only reorders."""
    rows = pool.weekly_assessments(run_id, include_excluded=True)
    memory = None
    if profile.signal_buttons:
        feedback = pool.feedback(profile.profile_id)
        memory = build_memory(profile.profile_id, feedback, pool.latest_assessments(row["signal_id"] for row in feedback))
    run = pool.run(run_id) or {}
    requests = pool.management_requests(active_only=True, as_of=run.get("run_date"))
    decisions = pool.red_decisions(str(run.get("pack") or "")) if any(row.get("red") for row in rows) else {}
    off_scope = out_of_scope(str(run.get("pack") or ""))
    out = []
    for row in rows:
        if row.get("red"):
            decision = decisions.get(row["signal_id"])
            row = {**row, "red_status": decision["decision"] if decision else "CANDIDATE", "red_decision": decision}
        route = aperture_routing(row, aperture=profile.aperture, packs=profile.packs, requests=requests)
        effect = profile_effect(row, profile, protected=bool(row.get("red")) or route.priority == "P1", memory=memory)
        selected = (row.get("editorial") or {}).get("decision", "INCLUDE") in {"INCLUDE", "WATCH"}
        # A headline the pack names as outside its business, such as a defence programme in a commercial pack, is not shown.
        # A RED candidate is always shown.
        if selected and off_scope and not row.get("red") and off_scope.search(str(row.get("title") or "")):
            selected = False
        out.append({**row, "route": route.as_record(), "preference": effect.as_record(), "shown": route.include and selected})
    from grit.agents.weekly import order_in_band_of
    from grit.core.overrides import band_sort_key, reader_band_of

    out.sort(key=lambda row: str(row.get("published_at") or ""), reverse=True)
    out.sort(key=lambda row: (
        not row["shown"],
        row["route"]["priority"] or "P9",
        band_sort_key(reader_band_of(row)),
        order_in_band_of(row),
        -row["preference"]["affinity"],
        row.get("tier") or 9,
        not row.get("condition_ids"),
        -(row.get("corroboration") or 1),
    ))
    return out


def out_of_scope(pack_name: str) -> re.Pattern[str] | None:
    """The pack.json "outOfScope" headline terms as one pattern, or None when the pack names none."""
    from grit.ontology.pack import manifests

    terms = [str(term).strip() for term in (manifests().get(pack_name) or {}).get("outOfScope") or [] if str(term).strip()]
    if not terms:
        return None
    return re.compile(r"(?<![A-Za-z0-9])(?:" + "|".join(re.escape(term) for term in terms) + r")(?![A-Za-z0-9])", re.IGNORECASE)


def build_brief(pool: Pool, run_id: str, profile: Profile) -> dict[str, Any]:
    run = pool.run(run_id)
    if run is None:
        raise KeyError(f"No run {run_id} in the pool.")
    pack_name = run["pack"]
    brief_config = profile.brief_for(pack_name)
    if brief_config is None:
        raise ValueError(f"{profile.label} receives no brief for the {pack_name} pack.")
    pack = load_ontology_pack(CONFIG_DIR, pack_name)
    if pack.level in {"BA", "ENTITY"}:
        return business_area_brief(pool, run, pack, profile, brief_config)
    plan_config = pack.scan_plan or {}
    run_date = date.fromisoformat(run["run_date"])
    from grit.pipeline.reader_scan import scan_window

    window = scan_window(pack)
    previous = pool.latest_run(pack_name, before=run["run_date"], kind="READER_SCAN")

    from grit.pipeline.reader_scan import standing_items

    register_order = {item["id"]: number for number, item in enumerate(standing_items(pack))}
    conditions = sorted(pool.conditions(run_id), key=lambda row: (register_order.get(row["condition_id"], 999), row["condition_id"]))
    checks = pool.exposure_checks(run_id)
    watchpoints = pool.watchpoints(pack_name, open_only=False)
    updates = {row["watchpoint_id"]: row for row in pool.watchpoint_updates(run_id)}
    qa = pool.qa_log(run_id)
    routed = routed_signals(pool, run_id, profile)

    cards = {row["signal_id"]: row for row in pool.findings(run_id)}

    ids = _cited_ids(*(row.get("summary") for row in conditions), *(row.get("implication") for row in conditions), *(row.get("opportunity") for row in conditions), *(row.get("summary") for row in checks))
    ids |= {signal_id for row in conditions for option in row.get("options") or [] for signal_id in option.get("source_ids") or []}
    ids |= {signal_id for row in checks for signal_id in row.get("signal_ids") or []}
    ids |= {signal_id for row in conditions for signal_id in row.get("source_ids") or []}
    ids |= {signal_id for row in qa for signal_id in row.get("source_ids") or []}
    ids |= {signal_id for row in updates.values() for signal_id in row.get("signal_ids") or []}
    signals = _signals(pool, ids)

    def render(text: str | None) -> dict[str, Any]:
        runs, cited = citations(text, signals)
        return {"runs": runs, "plain": plain(runs), "sources": cited}

    projects_by_id = {row["projectId"]: row for row in pack.exposure.get("projects") or []}
    entity_lobs = {row["entityId"]: (row.get("lobGrouping") or "Other", row.get("lob")) for row in pack.exposure.get("entities") or []}
    project_groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    entity_groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    suppliers, customers, hazards, competitors = [], [], [], []
    for row in checks:
        entry = {"item_id": row["item_id"], "name": row["item_name"], "status": row["status"], "text": render(row["summary"]) if row["summary"] else None}
        if row["item_type"] == "PROJECT":
            project = projects_by_id.get(row["item_id"], {})
            entry["tier"] = PROJECT_TIER_LABEL.get(project.get("tier"), project.get("tier"))
            entry["note"] = project.get("scopeNote")
            project_groups[project.get("city") or "Other"].append(entry)
        elif row["item_type"] == "SUPPLIER":
            suppliers.append(entry)
        elif row["item_type"] == "CUSTOMER":
            customers.append(entry)
        elif row["item_type"] == "HAZARD":
            hazards.append(entry)
        elif row["item_type"] == "ENTITY":
            grouping, lob = entity_lobs.get(row["item_id"], (f"{pack.label} and the Group", None))
            entry["lob"] = lob
            entity_groups[grouping].append(entry)
        elif row["item_type"] == "COMPETITOR":
            competitors.append(entry)
    order = {row["projectId"]: number for number, row in enumerate(pack.exposure.get("projects") or [])}
    for items in project_groups.values():
        items.sort(key=lambda item: order.get(item["item_id"], 99))
    groups = []
    for city, items in sorted(project_groups.items(), key=lambda pair: min(order.get(item["item_id"], 99) for item in pair[1])):
        names = [re.sub(rf"^{re.escape(city)}\s+", "", item["name"]) for item in items]
        groups.append({"heading": f"{city}: {', '.join(names)}", "items": items})

    entities = [{"heading": grouping, "items": items} for grouping, items in sorted(entity_groups.items(), key=lambda pair: (pair[0].startswith(pack.label), pair[0]))]

    sections = set(brief_config.get("sections") or [])
    reader_priority = {row["signal_id"]: row["route"]["priority"] for row in routed if row["route"].get("priority")}
    # A Group condition names the business areas it touches (spec 37). The scan plan proposes them by pack id.
    from grit.ontology.pack import manifests

    labels = {name: manifest.get("label") or name for name, manifest in manifests(CONFIG_DIR).items()}
    areas = {row["conditionId"]: [labels.get(item, item) for item in row.get("businessAreas") or []] for row in plan_config.get("conditions") or []}
    group = pack.level == "GROUP"
    condition_rows = []
    for number, row in enumerate(conditions, start=1):
        ranking = row.get("ranking") or {}
        basis = render(row["summary"]) if row["summary"] else None
        implication = render(row["implication"]) if row.get("implication") else None
        opportunity = render(row["opportunity"]) if row.get("opportunity") else None
        sources = list({ref["signal_id"]: ref for ref in [*(basis or {}).get("sources", []), *(implication or {}).get("sources", []), *(opportunity or {}).get("sources", [])]}.values())
        condition_rows.append({
            "number": number, "condition_id": row["condition_id"], "name": row["condition_name"], "group": ranking.get("domain") if ranking.get("kind") == "THEME" else None,
            "covered_by": ranking.get("coveredBy"), "trend": row["trend_label"], "confidence": (row["confidence"] or "").title() or "Not established",
            "status": row["status"], "basis": basis or {"runs": [{"text": "Withheld: the draft failed its checks. See the QA log."}], "plain": "Withheld: the draft failed its checks. See the QA log.", "sources": []},
            "development": text_only(basis["runs"]) if basis else "Withheld: the draft failed its checks. See the QA log.", "sources": sources,
            "priority": min((reader_priority[ref["signal_id"]] for ref in sources if ref["signal_id"] in reader_priority), default=None),
            "themes": ranking.get("steThemes") or [], "risk_level": ranking.get("riskLevel"), "priority_label": ranking.get("priorityLabel"),
            "tier": ranking.get("tier"),
            # Spec 36: a key risk, or any escalating theme, gets a full entry. Every other theme stays one table row. Every Group
            # condition is a row of the radar (spec 37).
            "full": group or (ranking.get("kind") == "THEME" and (ranking.get("tier") == "KEY" or row.get("movement") == "ESCALATING")),
            "opportunity": opportunity, "counter_indicator": row.get("counter_indicator"), "radar": group,
            "business_areas": areas.get(row["condition_id"], []),
            "implication": implication,
            "options": [
                {**{key: option.get(key) for key in ("kind", "owner", "builds_on", "trigger")},
                 "source_ids": [str(item) for item in option.get("source_ids") or []],
                 "text": render(option["option"] + (f" [{', '.join(option['source_ids'])}]" if option.get("source_ids") else ""))}
                for option in row.get("options") or []
            ] if "RESPONSE_OPTIONS" in sections else [],
        })

    from grit.core.overrides import BAND_ELEVATED, BAND_ESCALATING, reader_band_of

    shown = [row for row in routed if row["shown"]]
    max_findings = int(brief_config.get("maxFindings") or 8)
    # The package holds what the reader receives, so a section the profile leaves out adds no member.
    # Prefer reader bands Escalating/Elevated; fall back to legacy tier ≤ 2 when band is absent.
    priority_rows = [
        row for row in shown
        if reader_band_of(row) in {BAND_ESCALATING, BAND_ELEVATED} or (row.get("tier") or 9) <= 2
    ][:max_findings] if "PRIORITY_FINDINGS" in sections else []
    findings = []
    from grit.agents.weekly import reach_fields_of

    for row in priority_rows:
        card = (cards.get(row["signal_id"]) or {}).get("card")
        reach = reach_fields_of(row)
        findings.append({
            "signal_id": row["signal_id"], "title": clean_title(row["title"]) or row["title"], "outlet": row["publisher"], "date": fmt_date(row["published_at"]), "url": row["url"],
            "priority": row["route"]["priority"], "band": reader_band_of(row), "tier": row.get("tier"), "rung": row.get("rung"),
            "order_in_band": reach.get("order_in_band"), "reach_channel": reach.get("reach_channel"),
            "urs_reach_reason": reach.get("urs_reach_reason"),
            "why": row["route"]["matched"][:2] or [row.get("relevance_basis")],
            "risks": [f"{hit['level'].title()}: {hit['name']}" for hit in (row.get("risk_cascade") or [])[:3]],
            "corroboration": row.get("corroboration"), "red": row.get("red_status") == "CONFIRMED", "red_status": row.get("red_status"), "harm": _harm_line(row), "preference": row["preference"]["reasons"],
            "card": _card_summary(card) if card else None,
        })
    watch_rows = []
    for row in watchpoints:
        update = updates.get(row["watchpoint_id"])
        watch_rows.append({
            "watchpoint_id": row["watchpoint_id"], "title": row["title"], "detail": row["detail"], "status": row["status"], "cycles": row["cycles_without_update"],
            "update": render(update["note"]) if update else None,
        })

    red = red_items(routed)
    confirmed = [item for item in red if item["status"] == "CONFIRMED"]
    pending = [item for item in red if item["status"] == "CANDIDATE"]

    def source_ref(signal_id: str) -> dict[str, Any]:
        signal = signals[signal_id]
        assessed = pool.one(
            "SELECT source_band FROM assessments WHERE signal_id = ? AND run_id = ?",
            (signal_id, run_id),
        ) or {}
        return {
            "signal_id": signal_id,
            "outlet": signal["publisher"],
            "date": fmt_date(signal["published_at"]),
            "url": signal["url"],
            "title": signal["title"],
            "source_band": assessed.get("source_band") or "UNRATED",
        }

    qa_rows = []
    for row in qa:
        # A final Critic's objection to a report draft (REPORT:<profile>) concerns text a later draft replaced, often
        # another reader's. It stays in the run's QA log and weekly issues, not in this report.
        if str(row["item"]).startswith("REPORT:"):
            continue
        correction = render(row["correction"])
        if not correction["sources"]:
            correction["sources"] = [source_ref(signal_id) for signal_id in row.get("source_ids") or [] if signal_id in signals]
        qa_rows.append({"item": row["item"], "prior": row["prior"], "correction": correction, "origin": row["origin"],
                        "source_ids": list(row.get("source_ids") or [])})

    # Format v2 (spec 44): Wilson's tables, by rule, from the same rows.
    from grit.pipeline.reader_scan import graph_pack
    from grit.report import format_v2

    v2 = format_v2.build(pool, run, pack, routed, condition_rows, {"Supplier": suppliers, "Customer": customers, "Competitor": competitors},
                         [pack.source_register, graph_pack(pack).source_register])
    v2_ids = {signal_id for table in ("escalating", "changes", "priorities") for row in v2[table] for signal_id in row.get("signal_ids") or []}
    v2_ids |= {signal_id for row in v2["escalating"] for signal_id in [*((row.get("row") or {}).get("source_ids") or []), *(row.get("support_ids") or [])]}
    v2_ids |= {signal_id for row in v2.get("emerging_themes") or [] for signal_id in row.get("event_ids") or []}
    v2_ids |= {signal_id for row in v2["look_ahead"] for signal_id in row["signal_ids"]}
    v2_ids |= {signal_id for line in v2["coverage"] for cell in line["cells"].values() for signal_id in cell["signal_ids"]}
    v2_ids |= {signal_id for row in v2["jurisdictions"] for signal_id in row["signal_ids"]}
    signals.update(_signals(pool, v2_ids - set(signals)))
    for row in v2["escalating"]:
        kind = row.get("row_kind") or "event"
        if kind == "topic_parent":
            # Combined implication from children / STE path; status carries continuity.
            text = str(row.get("implications_text") or "")
            row["summary"] = {
                "plain": f"{row.get('status_vs_last_week') or ''} · {len(row.get('children') or [])} child event(s)".strip(" ·"),
                "runs": [{"text": f"{row.get('status_vs_last_week') or ''} · {len(row.get('children') or [])} child event(s)".strip(" ·")}],
            }
            row["implications"] = {"plain": text, "runs": [{"text": text}]} if text else None
            row["response"] = None
            cited = list(row.get("signal_ids") or [])[:6]
            cited += [signal_id for signal_id in row.get("support_ids") or [] if signal_id not in cited]
            row["sources"] = [source_ref(signal_id) for signal_id in cited if signal_id in signals]
            continue
        if kind == "topic_child":
            drafted = row.get("row")
            date_text = str(row.get("event_date") or "")
            conf = row.get("confidence")
            conf_text = f"confidence {conf:.2f}" if isinstance(conf, (int, float)) else ""
            summary_plain = " · ".join(part for part in (date_text, conf_text) if part)
            row["summary"] = {"plain": summary_plain, "runs": [{"text": summary_plain}]} if summary_plain else None
            row["implications"] = None
            row["response"] = (drafted or {}).get("response")
            cited = list((drafted or {}).get("source_ids") or row.get("signal_ids") or [])[:4]
            row["sources"] = [source_ref(signal_id) for signal_id in cited if signal_id in signals]
            continue
        drafted = row.get("row")
        row["summary"] = render(drafted["summary"]) if drafted else None
        row["implications"] = render(drafted["implications"]) if drafted else None
        size = row.get("financial_size") or {}
        if row["implications"] and isinstance(size, Mapping) and size.get("label") and size["label"] != "not established":
            note = f" Financial size: {size['label']} ({size.get('currency') or 'SGD'} {size.get('amount_millions')} million)."
            sized = (row["implications"].get("plain") or "") + note
            row["implications"] = {**row["implications"], "plain": sized,
                                   "runs": [*(row["implications"].get("runs") or []), {"text": note}]}
        elif row["implications"] and isinstance(size, Mapping):
            note = " Financial size: not established."
            sized = (row["implications"].get("plain") or "") + note
            row["implications"] = {**row["implications"], "plain": sized,
                                   "runs": [*(row["implications"].get("runs") or []), {"text": note}]}
        row["response"] = (drafted or {}).get("response")
        cited = list((drafted or {}).get("source_ids") or row["signal_ids"][:3])
        cited += [signal_id for signal_id in row.get("support_ids") or [] if signal_id not in cited]
        row["sources"] = [source_ref(signal_id) for signal_id in cited if signal_id in signals]
    for table in ("changes", "priorities", "look_ahead", "jurisdictions"):
        for row in v2[table]:
            row["sources"] = [source_ref(signal_id) for signal_id in row.get("signal_ids") or [] if signal_id in signals]
    for line in v2["coverage"]:
        for cell in line["cells"].values():
            cell["sources"] = [source_ref(signal_id) for signal_id in cell["signal_ids"] if signal_id in signals]

    bottom = ((run.get("config") or {}).get("bottom_line") or {})
    escalating = [row for row in condition_rows if row["trend"] == "Escalating"]
    label = "RED" if confirmed else "ELEVATED" if pending or escalating or v2["escalating"] or any(row["status"] != "CLOSED" for row in watch_rows) else "STABLE"
    bottom_text = bottom.get("bottom_line") if bottom.get("status") == "VALIDATED" else fallback_bottom_line(condition_rows, checks, watch_rows, red, pack.label)
    escalation = bottom.get("escalation") if bottom.get("status") == "VALIDATED" else red_escalation(red)

    scenarios = None
    sections = list(brief_config.get("sections") or [])
    # Every pack with a reviewed scenario register shows its outlook: the Group pack and, from 30 October 2026, each business area.
    if True:
        from grit.pipeline.scenarios import outlook

        scenarios = outlook(pool, run_id, pack)
        if scenarios:
            by_id = {row["condition_id"]: row for row in condition_rows}
            for item in scenarios.get("indicators") or []:
                item["themes"] = [{"id": theme, "number": by_id[theme]["number"], "name": by_id[theme]["name"], "trend": by_id[theme]["trend"]}
                                  for theme in item.get("themes") or [] if theme in by_id]
        if scenarios and "SCENARIOS" not in sections:
            sections.insert(sections.index("CONDITIONS") + 1 if "CONDITIONS" in sections else len(sections), "SCENARIOS")
    seen_ids = {signal_id for shift in (scenarios or {}).get("shifts") or [] for case in shift["cases"]
                for item in [*case["signposts_seen"], *case["counter_indicators_seen"]] for signal_id in item["signal_ids"]}
    membership = sorted({*ids, *v2_ids, *(row["signal_id"] for row in priority_rows), *seen_ids})
    counts = pool.one("SELECT COUNT(*) AS signals, SUM(decision = 'KEEP') AS kept FROM assessments WHERE run_id = ?", (run_id,)) or {}
    queries = pool.one("SELECT COUNT(DISTINCT query_id) AS queries FROM sightings WHERE run_id = ?", (run_id,)) or {}
    agents = pool.rows("SELECT actor, version, model, status, COUNT(*) AS calls FROM execution_log WHERE run_id = ? AND actor_type = 'AGENT' GROUP BY actor, version, model, status ORDER BY actor", (run_id,))
    model = {
        "meta": {
            "title": brief_config.get("title") or f"GRIT-Scan: {pack_name}", "subtitle": brief_config.get("subtitle") or "Weekly scan",
            "prepared_for": brief_config.get("preparedFor") or profile.role, "reader": profile.label, "profile_id": profile.profile_id, "aperture": profile.aperture,
            "run_id": run_id, "run_date": run["run_date"], "window": window_label(run_date, window), "prior_run_date": fmt_date(previous["run_date"]) if previous else None,
            "grounded_in": _grounded_in(pack), "status": STATUS, "show_review_status": bool(brief_config.get("showReviewStatus", True)), "sections": sections,
            "pack": pack_name, "pack_label": pack.label, "pack_short": str((pack.manifest or {}).get("shortLabel") or pack.label), "level": pack.level, "section_titles": dict(plan_config.get("sectionTitles") or {}),
            "standing_label": "risk theme" if any(row.get("group") for row in condition_rows) else "condition",
        },
        "bottom_line": {"label": label, "text": bottom_text, "escalation": escalation, "drafted_by": "Reporter (validated)" if bottom.get("status") == "VALIDATED" else "rule (the Reporter's draft was withheld or absent)"},
        "order_book": pack.order_book,
        "projects": groups, "suppliers": suppliers, "customers": customers, "hazards": hazards, "entities": entities, "competitors": competitors,
        "conditions": condition_rows, "scenarios": scenarios, "findings": findings, "qa": qa_rows, "watchpoints": watch_rows, "red": red, "red_triggers": red_trigger_labels(),
        "corrections": [ledger_view(row) for row in pool.corrections(pack_name)],
        "method": {
            "queries": queries.get("queries") or 0, "queries_label": "queries returned pages", "signals": counts.get("signals") or 0, "kept": counts.get("kept") or 0, "shown_to_reader": len(shown),
            "hidden_by_routing": sum(1 for row in routed if not row["route"]["include"]), "profile": profile.in_force,
            "moved_by_profile": sum(1 for row in shown if row["preference"]["affinity"]), "agents": agents,
        },
        "membership": membership,
        "v2": v2,
    }
    model["content_hash"] = canonical_hash({key: value for key, value in model.items() if key != "method"})
    return model


SECTION_TITLES = {
    "MANAGEMENT_FOCUS": "Management Focus Topics", "REGISTER_RISK": "Key, T2 & Emerging", "OTHER_THEME": "Other Risk Themes",
    "TREND": "Trends/Developments",
}


def _short_rendered_runs(rendered: Mapping[str, Any], *, sentences: int) -> tuple[list[dict[str, Any]], str]:
    runs: list[dict[str, Any]] = []
    text_parts: list[str] = []
    completed = 0
    stopped = False
    for source in rendered.get("runs") or []:
        if not isinstance(source, Mapping):
            continue
        if stopped:
            break
        item = dict(source)
        if "text" in item:
            text = str(item.get("text") or "")
            for part in split_sentences(text) or [text]:
                if part:
                    text_parts.append(part)
                    runs.append({**item, "text": part})
                completed += int(bool(re.search(r"[.!?]$", part)))
                if completed >= sentences:
                    stopped = True
                    break
            continue
        if "cite" in item:
            runs.append(item)
    return runs, " ".join(" ".join(text_parts).split())


def _rendered_signal_ids(rendered: Mapping[str, Any] | None) -> set[str]:
    found: set[str] = set()
    if not isinstance(rendered, Mapping):
        return found
    for item in rendered.get("runs") or []:
        if not isinstance(item, Mapping):
            continue
        for ref in item.get("cite") or []:
            if isinstance(ref, Mapping) and ref.get("signal_id"):
                found.add(str(ref["signal_id"]))
    return found


_CITE_MARK = re.compile(r"\ue000(\d+)\ue001")
_CONTENT_WORD = re.compile(r"[a-z][a-z'-]{2,}")
_CONTENT_STOP = frozenset({
    "and", "are", "could", "for", "from", "has", "have", "into", "its", "may",
    "not", "that", "the", "their", "these", "this", "was", "were", "will",
    "with", "would",
})
_PROPER_ANCHOR = re.compile(r"\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+\b")
_VIOLENT_ACTION = re.compile(r"\b(?:attack|missile|retaliat|strike|struck|target)\w*\b", re.I)


def _serialized_sentences(rendered: Mapping[str, Any]) -> tuple[list[str], dict[str, Mapping[str, Any]]]:
    """Serialize citation runs as markers so sentence filtering cannot lose source attachment."""
    parts: list[str] = []
    citations: dict[str, Mapping[str, Any]] = {}
    next_number = 0
    for run in rendered.get("runs") or []:
        if "text" in run:
            parts.append(str(run.get("text") or ""))
        elif run.get("cite"):
            marker = f"\ue000{next_number}\ue001"
            citations[marker] = run
            parts.append(marker)
            next_number += 1
    serialized = "".join(parts)

    return split_sentences(serialized), citations


def _sentence_runs(
    sentence: str,
    citations: Mapping[str, Mapping[str, Any]],
) -> list[dict[str, Any]]:
    runs: list[dict[str, Any]] = []
    last = 0
    for match in _CITE_MARK.finditer(sentence):
        marker = match.group(0)
        if match.start() > last:
            runs.append({"text": sentence[last:match.start()]})
        citation = citations.get(marker)
        if citation:
            runs.append({"cite": list(citation.get("cite") or [])})
        last = match.end()
    if last < len(sentence):
        runs.append({"text": sentence[last:]})
    return runs


def _sentence_words(sentence: str) -> set[str]:
    return {
        word
        for word in _CONTENT_WORD.findall(_CITE_MARK.sub(" ", sentence).casefold())
        if word not in _CONTENT_STOP
    }


def _cited_rendered(
    rendered: Mapping[str, Any] | None,
    *,
    fallback_sources: Sequence[Mapping[str, Any]] = (),
    dedupe: bool = False,
) -> dict[str, Any] | None:
    """Keep source-attached sentences; optionally merge near-duplicate impact statements."""
    if not isinstance(rendered, Mapping):
        return None
    sentences, citations = _serialized_sentences(rendered)
    kept_runs: list[dict[str, Any]] = []
    kept_words: list[set[str]] = []
    kept_sentences: list[str] = []
    for sentence in sentences:
        has_citation = bool(_CITE_MARK.search(sentence))
        if not has_citation and fallback_sources:
            citation = {"cite": list(fallback_sources)}
            marker = f"\ue000{len(citations)}\ue001"
            citations[marker] = citation
            match = re.search(r"[.!?]$", sentence)
            sentence = (
                f"{sentence[:match.start()]} {marker}{sentence[match.start():]}"
                if match else f"{sentence} {marker}"
            )
            has_citation = True
        if not has_citation:
            continue
        words = _sentence_words(sentence)
        overlap_duplicate = words and any(
            len(words & prior) >= 5
            and len(words & prior) >= 0.5 * min(len(words), len(prior))
            for prior in kept_words
        )
        anchors = set(_PROPER_ANCHOR.findall(_CITE_MARK.sub(" ", sentence)))
        anchor_duplicate = _VIOLENT_ACTION.search(sentence) and any(
            anchors & set(_PROPER_ANCHOR.findall(prior))
            and len(words & _sentence_words(prior)) >= 4
            and _VIOLENT_ACTION.search(prior)
            for prior in kept_sentences
        )
        if dedupe and (overlap_duplicate or anchor_duplicate):
            continue
        runs = _sentence_runs(sentence, citations)
        if kept_runs and runs and "text" in runs[0]:
            runs[0]["text"] = " " + str(runs[0]["text"]).lstrip()
        kept_runs.extend(runs)
        kept_words.append(words)
        kept_sentences.append(_CITE_MARK.sub(" ", sentence))
    if not kept_runs:
        return None
    return {"plain": plain(kept_runs), "runs": kept_runs}


def _merged_rendered(
    rows: Sequence[Mapping[str, Any]],
    field: str,
    *,
    limit: int = 3,
    sentences: int = 2,
) -> dict[str, Any] | None:
    values: list[str] = []
    runs: list[dict[str, Any]] = []
    seen: set[str] = set()
    for row in rows:
        rendered = row.get(field)
        if not isinstance(rendered, Mapping):
            continue
        plain = " ".join(str(rendered.get("plain") or "").split())
        if not plain or plain in seen:
            continue
        values.append(plain)
        seen.add(plain)
        short_runs, short_plain = _short_rendered_runs(rendered, sentences=sentences)
        if short_plain:
            values[-1] = short_plain
        runs.extend(short_runs)
        if len(values) >= limit:
            break
    if not values:
        return None
    return {"plain": " ".join(values), "runs": [dict(item) for item in runs]}


def _merged_topic_row(
    children: Sequence[Mapping[str, Any]],
    *,
    label: str,
    topic_key: str,
    risk: str,
    status: str,
    confidence: float | None,
) -> dict[str, Any]:
    children = sorted(
        list(children),
        key=lambda row: (*_row_source_rank(row), str(row.get("item") or "")),
    )
    responses = [row.get("response") for row in children if isinstance(row.get("response"), Mapping)]
    actions = list(dict.fromkeys(str(row.get("action") or "").strip() for row in responses if row.get("action")))[:3]
    owners = list(dict.fromkeys(
        owner.strip()
        for row in responses
        for owner in str(row.get("owner") or "").split(";")
        if owner.strip()
    ))[:4]
    sources: list[dict[str, Any]] = []
    source_seen: set[str] = set()
    cited_ids: set[str] = set()
    for row in children:
        for field in ("summary", "impact", "opportunity"):
            cited_ids |= _rendered_signal_ids(row.get(field))
    for row in children:
        for source in row.get("sources") or []:
            key = str(source.get("signal_id") or source.get("url") or source.get("title") or "")
            if source.get("signal_id") and str(source["signal_id"]) not in cited_ids:
                continue
            if key and key not in source_seen:
                source_seen.add(key)
                sources.append(source)
    risks = list(dict.fromkeys(
        part.strip()
        for row in children
        for part in str(row.get("risk") or "").split(";")
        if part.strip()
    ))
    return {
        "event_id": topic_key,
        "topic_key": topic_key,
        "row_kind": "topic_parent",
        "band": "▲" if any(row.get("band") == "▲" for row in children) else "=",
        "item": label,
        "risk": "; ".join(risks) or risk or "Topic",
        "summary": _merged_rendered(children, "summary") or {
            "plain": status,
            "runs": [{"text": status}],
            "sources": [],
        },
        "impact": _merged_rendered(children, "impact", limit=3, sentences=1),
        "opportunity": _merged_rendered(children, "opportunity", limit=2, sentences=1),
        "response": (
            {"action": actions[0], "owner": "; ".join(owners)}
            if actions or owners else None
        ),
        "signal_ids": list(dict.fromkeys(
            signal_id
            for row in children
            for signal_id in (row.get("signal_ids") or [])
        )),
        "sources": sources,
        "children": list(children),
        "status_vs_last_week": status,
        "confidence": confidence,
    }
    visible_citations = (
        _rendered_signal_ids(result["summary"])
        | _rendered_signal_ids(result.get("impact"))
        | _rendered_signal_ids(result.get("opportunity"))
    )
    if visible_citations:
        result["sources"] = [
            source
            for source in sources
            if str(source.get("signal_id") or "") in visible_citations
        ]
        result["signal_ids"] = [
            signal_id
            for signal_id in result["signal_ids"]
            if signal_id in visible_citations
        ]
    return result


_AGENTIC_CYBER = re.compile(
    r"\b(?:ARTEX|Artex|CyberStrikeAI|Cyber Strike AI|PentAGI|HexStrike|Cairn|agentic AI)\b",
    re.I,
)
_IRAN_ICS_CYBER = re.compile(r"\b(?:CyberAv3ngers|TGR-STA-1128|industrial control systems?|water and energy systems?)\b", re.I)
_SAUDI_SECURITY = re.compile(
    r"\b(?:Saudi Arabia|Saudi|Riyadh|Jeddah|Dammam)\b.*\b(?:Houthi|missile|drone|security|travel|flight|airport)\b"
    r"|\b(?:Houthi|missile|drone|security|travel|flight|airport)\b.*\b(?:Saudi Arabia|Saudi|Riyadh|Jeddah|Dammam)\b",
    re.I,
)
_STORY_FAMILY_CONFIG = {
    "AGENTIC_CYBER_TOOLS": {
        "section": "MANAGEMENT_FOCUS",
        "label": "Agentic AI tools accelerate cyber intrusions and official warnings",
    },
    "IRAN_ICS_CYBER": {
        "section": "TREND",
        "label": "Iran-linked campaign targets water and energy control systems",
    },
    "SAUDI_SECURITY": {
        "section": "REGISTER_RISK",
        "label": "Saudi attacks, security alerts and travel disruption",
    },
}


def _story_family(row: Mapping[str, Any]) -> str | None:
    text = " ".join(
        str(value or "")
        for value in (
            row.get("item"),
            (row.get("summary") or {}).get("plain") if isinstance(row.get("summary"), Mapping) else "",
            (row.get("impact") or {}).get("plain") if isinstance(row.get("impact"), Mapping) else "",
        )
    )
    if _IRAN_ICS_CYBER.search(text):
        return "IRAN_ICS_CYBER"
    if _AGENTIC_CYBER.search(text):
        return "AGENTIC_CYBER_TOOLS"
    if _SAUDI_SECURITY.search(text):
        return "SAUDI_SECURITY"
    return None


def _split_mixed_topic_rows(sections: dict[str, list[dict[str, Any]]]) -> None:
    """Keep a persisted topic that accidentally combines different governed story families from swallowing separate news."""
    for section, rows in list(sections.items()):
        rebuilt: list[dict[str, Any]] = []
        for row in rows:
            children = list(row.get("children") or [])
            if row.get("row_kind") != "topic_parent" or len(children) < 2:
                rebuilt.append(row)
                continue
            recognized = [family for child in children if (family := _story_family(child))]
            if len(set(recognized)) < 2 and len(recognized) != len(children):
                rebuilt.append(row)
                continue
            if len(set(recognized)) < 2:
                rebuilt.append(row)
                continue
            rebuilt.extend(children)
        sections[section] = rebuilt


def _merge_business_area_story_families(sections: dict[str, list[dict[str, Any]]]) -> None:
    """One row per named cyber tool or Saudi security development, across the four event tables."""
    locations: list[tuple[str, int, dict[str, Any], str]] = []
    for section, rows in sections.items():
        for index, row in enumerate(rows):
            family = _story_family(row)
            if family:
                locations.append((section, index, row, family))
    grouped: dict[str, list[tuple[str, int, dict[str, Any]]]] = defaultdict(list)
    for section, index, row, family in locations:
        grouped[family].append((section, index, row))
    for family, found in grouped.items():
        if len(found) < 2 or family not in _STORY_FAMILY_CONFIG:
            continue
        config = _STORY_FAMILY_CONFIG[family]
        target = str(config["section"])
        children = [row for _section, _index, row in found]
        parent = _merged_topic_row(
            children,
            label=str(config["label"]),
            topic_key="report-family-" + canonical_hash({
                "family": family,
                "event_ids": sorted(str(row.get("event_id") or "") for row in children),
            })[:20],
            risk=str(children[0].get("risk") or "Topic"),
            status=f"Combined from {len(children)} related rows",
            confidence=None,
        )
        if family == "SAUDI_SECURITY":
            supported = [
                row
                for row in children
                if any(
                    str(source.get("source_band") or source.get("tier") or "UNRATED") != "CONTESTED"
                    for source in row.get("sources") or []
                )
            ]
            preferred = [
                next(
                    (
                        row for row in supported
                        if re.search(r"\b(?:security alert|travel advisory)\b", str(row.get("item") or ""), re.I)
                    ),
                    None,
                ),
                next(
                    (
                        row for row in supported
                        if re.search(r"\b(?:Houthi|missile|drone)\b", str(row.get("item") or ""), re.I)
                    ),
                    None,
                ),
                next(
                    (
                        row for row in supported
                        if re.search(r"\b(?:flight|airport|Air India)\b", str(row.get("item") or ""), re.I)
                    ),
                    None,
                ),
            ]
            selected = list(dict.fromkeys(id(row) for row in preferred if row is not None))
            selected = [row for row in supported if id(row) in set(selected)]
            if selected:
                parent["summary"] = _merged_rendered(selected, "summary", limit=3, sentences=2) or parent["summary"]
                parent["impact"] = _merged_rendered(selected, "impact", limit=2, sentences=1) or parent.get("impact")
        selected = {id(row) for row in children}
        for section in sections:
            sections[section] = [row for row in sections[section] if id(row) not in selected]
        position = min(
            (index for section, index, _row in found if section == target),
            default=min(1, len(sections[target])),
        )
        sections[target].insert(position, parent)


def _currency_rate_explanation(summary: str | None) -> str | None:
    text = str(summary or "")
    if not re.search(r"\brepresentative rate\b", text, re.I):
        return summary
    if re.search(r"\bmarket (?:quote|rate)\b.*\bofficial representative rate\b", text, re.I):
        return summary
    if len(re.findall(r"\b(?:₪|NIS)?\s*\d+(?:\.\d+)?\b", text)) < 2:
        return summary
    return (
        f"{text.rstrip()} The first figure is the market quote; "
        "the NIS figure is the Bank of Israel's representative rate, so the two numbers are not conflicting observations."
    )


def _market_headline_mismatch(item: str, sources: Sequence[Mapping[str, Any]]) -> bool:
    operational = re.search(
        r"\b(?:rail|station|contract|commissioned|cyber|attack|safety|transport|robot|export control)\w*\b",
        item,
        re.I,
    )
    return bool(
        operational
        and sources
        and all(
            re.search(r"\b(?:stock|shares?|share price|pre-market|xetra|earnings)\b", str(source.get("title") or ""), re.I)
            for source in sources
        )
    )


def _drop_unsupported_section_rows(sections: dict[str, list[dict[str, Any]]]) -> None:
    for section, rows in sections.items():
        kept = []
        for row in rows:
            sources = list(row.get("sources") or [])
            bands = [
                str(source.get("source_band") or source.get("tier") or "UNRATED")
                for source in sources
            ]
            if sources and bands and all(band == "CONTESTED" for band in bands):
                continue
            kept.append(row)
        sections[section] = kept


def _fill_section_owners(sections: dict[str, list[dict[str, Any]]]) -> None:
    for rows in sections.values():
        for row in rows:
            response = row.get("response")
            if isinstance(response, Mapping) and response.get("action") and not response.get("owner"):
                row["response"] = {**response, "owner": "Business area head"}


def _collapse_repeated_section_topics(sections: dict[str, list[dict[str, Any]]]) -> None:
    """One BA row for report-level repeats that share a request/risk and specific subject."""
    from grit.core.identity import shared_non_place_terms

    for section, original in sections.items():
        if len(original) < 2:
            continue
        parent = list(range(len(original)))

        def root(index: int) -> int:
            while parent[index] != index:
                parent[index] = parent[parent[index]]
                index = parent[index]
            return index

        def join(left: int, right: int) -> None:
            one, two = sorted((root(left), root(right)))
            parent[two] = one

        for left in range(len(original)):
            left_risk = {
                part.strip()
                for part in str(original[left].get("risk") or "").split(";")
                if part.strip()
            }
            for right in range(left + 1, len(original)):
                right_risk = {
                    part.strip()
                    for part in str(original[right].get("risk") or "").split(";")
                    if part.strip()
                }
                if not left_risk & right_risk:
                    continue
                left_title = str(original[left].get("item") or "")
                right_title = str(original[right].get("item") or "")
                actor_match = all(
                    re.search(rf"\b{actor}\b", title, re.I)
                    for actor in ("Houthi",)
                    for title in (left_title, right_title)
                )
                if actor_match or len(shared_non_place_terms(left_title, right_title)) >= 2:
                    join(left, right)

        groups: dict[int, list[dict[str, Any]]] = defaultdict(list)
        for index, row in enumerate(original):
            groups[root(index)].append(row)
        seen: set[int] = set()
        rebuilt: list[dict[str, Any]] = []
        for index, row in enumerate(original):
            group_id = root(index)
            if group_id in seen:
                continue
            seen.add(group_id)
            children = groups[group_id]
            if len(children) == 1:
                rebuilt.append(row)
                continue
            first = children[0]
            topic_key = "report-topic-" + canonical_hash({
                "section": section,
                "event_ids": sorted(str(item.get("event_id") or "") for item in children),
            })[:20]
            rebuilt.append(_merged_topic_row(
                children,
                label=str(first.get("item") or "Combined topic"),
                topic_key=topic_key,
                risk=str(first.get("risk") or "Topic"),
                status=f"Combined from {len(children)} related rows",
                confidence=None,
            ))
        sections[section] = rebuilt


def _focus_terms(row: Mapping[str, Any]) -> set[str]:
    terms = row.get("merge_terms") or []
    return {
        str(term).casefold().strip()
        for term in terms
        if str(term).strip()
    }


def _merge_curated_focus_rows(sections: dict[str, list[dict[str, Any]]]) -> None:
    """Fold relevant sourced rows into a governed management-provided focus row."""
    curated = [
        row
        for row in sections.get("MANAGEMENT_FOCUS", [])
        if row.get("row_kind") == "manual_focus"
    ]
    for focus in curated:
        terms = _focus_terms(focus)
        if not terms:
            continue
        matched: list[tuple[str, dict[str, Any]]] = []
        for section, rows in sections.items():
            for row in rows:
                if row is focus:
                    continue
                summary = str(((row.get("summary") or {}).get("plain") or ""))
                item = str(row.get("item") or "")
                haystack = f"{item} {summary}".casefold()
                if any(term in haystack for term in terms):
                    matched.append((section, row))
        if not matched:
            continue
        for _section, row in matched:
            sources = list(row.get("sources") or [])
            if len(sources) != 1:
                continue
            for field in ("summary", "impact"):
                repaired = _cited_rendered(
                    row.get(field),
                    fallback_sources=sources,
                )
                if repaired:
                    row[field] = repaired
        merged = _merged_topic_row(
            [focus, *(row for _section, row in matched)],
            label=str(focus.get("item") or "Management focus"),
            topic_key=str(focus.get("event_id") or focus.get("item") or "management-focus"),
            risk=str(focus.get("risk") or "Management focus"),
            status="Management focus with current evidence",
            confidence=None,
        )
        merged = {
            **merged,
            "band": focus.get("band") or "NEW",
            "risk": focus.get("risk"),
            "item": focus.get("item"),
            "row_kind": "manual_focus",
            "source_label": focus.get("source_label") if not merged.get("sources") else None,
            "response": focus.get("response") or merged.get("response"),
        }
        for section, row in matched:
            sections[section] = [held for held in sections[section] if held is not row]
        sections["MANAGEMENT_FOCUS"] = [
            merged if row is focus else row
            for row in sections.get("MANAGEMENT_FOCUS", [])
        ]


def _prune_unreferenced_row_sources(sections: dict[str, list[dict[str, Any]]]) -> None:
    """A row's source column may list only evidence cited in its visible narrative or impact."""
    for rows in sections.values():
        for row in rows:
            cited = (
                _rendered_signal_ids(row.get("summary"))
                | _rendered_signal_ids(row.get("impact"))
                | _rendered_signal_ids(row.get("opportunity"))
            )
            if not cited:
                continue
            row["sources"] = [
                source
                for source in row.get("sources") or []
                if str(source.get("signal_id") or "") in cited
            ]


def _require_cited_section_sentences(sections: dict[str, list[dict[str, Any]]]) -> None:
    """Source-backed Summary and Impact cells may contain only cited sentences."""
    for rows in sections.values():
        for row in rows:
            sources = list(row.get("sources") or [])
            if not sources:
                continue
            summary = _cited_rendered(row.get("summary"), fallback_sources=sources, dedupe=True)
            impact = _cited_rendered(row.get("impact"), fallback_sources=sources, dedupe=True)
            if row.get("summary") is not None:
                row["summary"] = summary
            if row.get("impact") is not None:
                row["impact"] = impact


def _request_scoped_to_event(event: Mapping[str, Any], request: Mapping[str, Any]) -> bool:
    """A country-specific request must match the event headline's primary place, not an incidental company origin."""
    from grit.core.countries import named

    title = str((event.get("lead") or {}).get("title") or "")
    request_title = str(request.get("title") or "")
    wanted = named(request_title)
    found = named(title)
    if not wanted:
        return True
    overlap = wanted & found
    if re.search(r"\b(exchange rate|currency|dollar|shekel|riyal)\b", request_title, re.I) and len(wanted) >= 2:
        return len(overlap) >= 2
    return bool(overlap)


def _show_business_area_event(
    event: Mapping[str, Any],
    section: str,
    run_date: date,
    requests: Mapping[str, Mapping[str, Any]],
) -> bool:
    """Drop clear request mismatches and long-horizon/weakly linked trend filler."""
    title = str((event.get("lead") or {}).get("title") or "")
    if section == "MANAGEMENT_FOCUS" and _generic_explainer_title(title):
        direct = any(
            str(member.get("rung") or "").upper() in {"DIRECT", "PERIMETER"}
            for member in event.get("members") or []
        )
        if not direct:
            return False
    if section == "MANAGEMENT_FOCUS":
        members = list(event.get("members") or [])
        if members and all(
            str(member.get("rung") or "").upper() == "COMPETITOR"
            for member in members
        ):
            return False
        valid = [
            request
            for request_id in event.get("requests") or []
            if (request := requests.get(str(request_id))) and _request_scoped_to_event(event, request)
        ]
        if not valid:
            return any(
                str(member.get("rung") or "").upper() == "DIRECT"
                for member in event.get("members") or []
            )
    if section == "TREND":
        rung = str(
            event.get("rung")
            or next(
                (
                    member.get("rung")
                    for member in event.get("members") or []
                    if member.get("rung")
                ),
                "",
            )
        ).upper()
        risks = set(event.get("risks") or [])
        requests_on_event = bool(event.get("requests"))
        if not risks and not requests_on_event and rung not in {"DIRECT", "PERIMETER"}:
            return False
    lead = str((event.get("lead") or {}).get("title") or "")
    years = [int(value) for value in re.findall(r"\b(20\d{2})\b", lead)]
    if years and max(years) > run_date.year + 5 and not re.search(
        r"\b(signed|awarded|won|contract|tender|completion|opens?|launch(?:ed)?)\b",
        lead,
        re.I,
    ):
        return False
    return True


def _generic_explainer_title(title: str) -> bool:
    text = str(title or "")
    explainer = re.search(
        r"\b(what (?:will|does|is|are)|why|how to|guide to|explainer|overview|"
        r"conditions? .{0,30}must meet|rules?: \d+ conditions?|faces? challenges?)\b",
        text,
        re.I,
    )
    no_amount_budget = re.search(
        r"\b(?:reviews?|discusses?)\b.{0,40}\bdraft state budget\b",
        text,
        re.I,
    )
    event = re.search(
        r"\b(new|amend|change|tighten|relax|revise|introduced|announc|issued|approved|"
        r"published|ban|restriction|award|contract|launch|halt|strike|delay|loss|outage)\w*\b",
        text,
        re.I,
    )
    return bool((explainer or no_amount_budget) and not event)


def _has_valid_management_request(
    event: Mapping[str, Any],
    requests: Mapping[str, Mapping[str, Any]],
) -> bool:
    return any(
        (request := requests.get(str(request_id)))
        and _request_scoped_to_event(event, request)
        for request_id in event.get("requests") or []
    )


def _urs_link_note(event: Mapping[str, Any]) -> str | None:
    """One governed exposure line for a report row; no staff counts are rendered."""
    labels: list[str] = []
    for member in event.get("members") or []:
        for hit in member.get("exposure") or []:
            if (
                hit.get("strong")
                and hit.get("item_type") != "COMPETITOR"
                and hit.get("item_name")
            ):
                label = str(hit["item_name"])
                if label not in labels:
                    labels.append(label)
    if labels:
        return "URS link: " + ", ".join(labels[:3]) + "; exposure remains possible."
    return None


def _response_for_event(event: Mapping[str, Any], value: Mapping[str, Any] | None) -> Mapping[str, Any] | None:
    if not isinstance(value, Mapping):
        return None
    title = str((event.get("lead") or {}).get("title") or "")
    if re.search(r"\b(state budget|draft budget|budget review)\b", title, re.I):
        return {**value, "owner": "Head, Business Development"}
    direct = any(
        str(member.get("rung") or "").upper() == "DIRECT"
        for member in event.get("members") or []
    )
    if direct and re.search(r"\b(award(?:ed)?|win|wins|won|secured|contract win|signed)\b", title, re.I):
        return {
            **value,
            "action": (
                "Consider confirming whether URS bid for the package, which scope the winning consortium now controls, "
                "whether it becomes a systems-integrator competitor, and the consequence for the wider project pipeline."
            ),
        }
    return value


def _headline_names_item(item: Mapping[str, Any], signals: Mapping[str, Mapping[str, Any]]) -> bool:
    name = " ".join(str(item.get("item_name") or item.get("name") or "").split())
    folded = re.sub(r"\W+", " ", name.casefold()).strip()
    stop = {
        "company", "corporation", "corp", "limited", "ltd", "inc", "pte",
        "public", "private", "authority", "transport", "group",
    }
    tokens = [word for word in folded.split() if len(word) >= 4 and word not in stop]
    if not tokens:
        return False
    for signal_id in item.get("signal_ids") or []:
        title = re.sub(
            r"\W+",
            " ",
            str((signals.get(str(signal_id)) or {}).get("title") or "").casefold(),
        )
        matches = sum(
            bool(re.search(rf"(?<![\w]){re.escape(token)}(?![\w])", title))
            for token in tokens
        )
        if matches >= min(2, len(tokens)) or (len(tokens) == 1 and matches == 1):
            return True
    return False


def _contract_winner(item: Mapping[str, Any], signals: Mapping[str, Mapping[str, Any]]) -> tuple[str, str] | None:
    """The named winner of an award sentence, with the signal that states it."""
    patterns = (
        re.compile(
            r"\b(?:CMRL|owner|customer|agency)\s+and\s+"
            r"([^,;:]{4,120}?)\s+sign(?:ed)?\b",
            re.I,
        ),
        re.compile(r"\bawarded\b.{0,300}?\bcontract\b.{0,220}?\bto\s+([^,;:]{3,100}?)\s+for\b", re.I),
        re.compile(r"\bawarded\b.{0,300}?\bto\s+([^,;:]{3,100}?)\s+for\b", re.I),
        re.compile(r"\bcontract\b.{0,220}?\bwith\s+([^,;:]{3,100}?)\s+for\b", re.I),
    )
    found: list[tuple[str, str]] = []
    for signal_id in item.get("signal_ids") or []:
        signal = signals.get(str(signal_id)) or {}
        text = f"{signal.get('title') or ''}. {str(signal.get('text') or '')[:1800]}"
        for pattern in patterns:
            for match in pattern.finditer(text):
                winner = re.sub(r"\s+", " ", match.group(1)).strip(" -")
                winner = re.sub(r"\s*&\s*", " and ", winner)
                if 4 <= len(winner) <= 120 and winner.casefold() not in {"the contract", "a contract"}:
                    found.append((winner, str(signal_id)))
    return max(found, key=lambda pair: len(pair[0])) if found else None


def _strip_watch_trivia(summary: str) -> str:
    sentences = re.split(r"(?<=[.!?])\s+(?=[A-Z])", str(summary or "").strip())
    return " ".join(
        sentence
        for sentence in sentences
        if not (
            re.search(r"\b(?:anti[- ]terrorism\s+)?barrier\b", sentence, re.I)
            and re.search(r"\b(?:repair|collision)\b", sentence, re.I)
        )
    ).strip()


def _known_competitor(pack: Any, winner: str) -> bool:
    folded = re.sub(r"\W+", " ", winner.casefold()).strip()
    for row in (pack.competitors or {}).get("competitors") or []:
        name = re.sub(r"\W+", " ", str(row.get("competitor") or "").casefold()).strip()
        if name and (name == folded or name in folded or folded in name):
            return True
    return False


def _saved_section_row(
    pool: Pool,
    run_id: str,
    event_id: str,
    *,
    current_signal_ids: set[str],
) -> tuple[str, dict[str, Any]] | None:
    """Recover an unchanged rendered row from an earlier READY snapshot of the same run."""
    for saved in pool.rows(
        """SELECT brief_json FROM weekly_reports
           WHERE run_id = ? AND status IN ('READY', 'PENDING_REVIEW')
           ORDER BY report_id DESC""",
        (run_id,),
    ):
        try:
            brief_value = saved.get("brief") or saved.get("brief_json") or {}
            brief = (
                json.loads(str(brief_value))
                if isinstance(brief_value, str)
                else dict(brief_value)
            )
        except (TypeError, ValueError, json.JSONDecodeError):
            continue
        for section, rows in ((brief.get("v2") or {}).get("sections") or {}).items():
            for row in rows or []:
                if str(row.get("event_id") or "") != event_id:
                    continue
                previous_ids = {
                    str(signal_id)
                    for signal_id in (row.get("signal_ids") or [])
                    if signal_id
                }
                if previous_ids and previous_ids & current_signal_ids:
                    return str(section), dict(row)
    return None


def _curated_management_focus(pack: Any, run_date: date) -> list[dict[str, Any]]:
    """Active, governed management-supplied focus rows for all in-scope BA reports."""
    path = CONFIG_DIR / "curated-management-focus.json"
    if not path.is_file():
        return []
    payload = json.loads(path.read_text(encoding="utf-8"))
    found = []
    for item in payload.get("entries") or []:
        if str(item.get("status") or "").upper() != "ACTIVE":
            continue
        packs = {str(value) for value in (item.get("packs") or [])}
        if packs and str(getattr(pack, "pack", None) or "") not in packs:
            continue
        effective = str(item.get("effective_from") or "")
        expires = str(item.get("expires_on") or "")
        if effective and run_date < date.fromisoformat(effective):
            continue
        if expires and run_date > date.fromisoformat(expires):
            continue
        summary = str(item.get("summary") or "")
        impact = str(item.get("impact") or "")
        outlook = str(item.get("outlook") or "")
        if outlook:
            summary = f"{summary} Outlook: {outlook}".strip()
        source = str(item.get("source") or "")
        if source:
            summary = f"{summary} {source}".strip()
        found.append({
            "event_id": str(item.get("id") or canonical_hash(item)),
            "row_kind": "manual_focus",
            "band": str(item.get("band") or "NEW"),
            "item": str(item.get("item") or ""),
            "risk": str(item.get("risk") or "Management focus"),
            "summary": {"plain": summary, "runs": [{"text": summary}]} if summary else None,
            "impact": {"plain": impact, "runs": [{"text": impact}]} if impact else None,
            "opportunity": None,
            "response": (
                {"action": str(item.get("response") or ""), "owner": str(item.get("owner") or "")}
                if item.get("response") or item.get("owner") else None
            ),
            "signal_ids": [],
            "sources": [],
            "source_label": str(item.get("source_label") or ""),
            "merge_terms": list(item.get("mergeTerms") or []),
        })
    return found


def _promoted_topic_rows(
    pack: Any,
    run_date: date,
    events: Sequence[Mapping[str, Any]],
    render: Any,
    source_ref: Any,
    evidence: Sequence[Mapping[str, Any]] = (),
) -> list[tuple[str, dict[str, Any]]]:
    """Governed promoted topics supported by this run's underlying event evidence."""
    path = CONFIG_DIR / "curated-management-focus.json"
    if not path.is_file():
        return []
    payload = json.loads(path.read_text(encoding="utf-8"))
    found: list[tuple[str, dict[str, Any]]] = []
    pack_name = str(getattr(pack, "pack", None) or "")
    for config in payload.get("promotedTopics") or []:
        if str(config.get("status") or "").upper() != "ACTIVE":
            continue
        if config.get("packs") and pack_name not in {str(value) for value in config.get("packs") or []}:
            continue
        effective = str(config.get("effective_from") or "")
        if effective and run_date < date.fromisoformat(effective):
            continue
        terms = [
            str(term).casefold().strip()
            for term in config.get("matchTerms") or []
            if str(term).strip()
        ]
        matches = []
        for event in events:
            lead = event.get("lead") or {}
            text = f"{lead.get('title') or ''} {str(lead.get('text') or '')[:1200]}".casefold()
            if terms and all(term in text for term in terms) and event.get("members"):
                matches.append(event)
        matches.sort(
            key=lambda event: (
                not bool(event.get("elevated")),
                -int(event.get("tier") or 9) * -1,
                str((event.get("lead") or {}).get("published_at") or ""),
            )
        )
        candidates: list[dict[str, Any]] = []
        for event in matches:
            lead = event.get("lead") or {}
            candidates.append({
                "signal_id": str(lead.get("signal_id") or ""),
                "title": str(lead.get("title") or ""),
                "text": str(lead.get("text") or ""),
            })
        for row in evidence:
            text = f"{row.get('title') or ''} {str(row.get('text') or '')[:1800]}".casefold()
            if terms and all(term in text for term in terms):
                candidates.append({
                    "signal_id": str(row.get("signal_id") or ""),
                    "title": str(row.get("title") or ""),
                    "text": str(row.get("text") or ""),
                })
        unique_candidates: dict[str, dict[str, Any]] = {}
        for candidate in candidates:
            signal_id = str(candidate.get("signal_id") or "")
            if signal_id:
                unique_candidates[signal_id] = candidate
        candidates = list(unique_candidates.values())
        if not matches and not candidates:
            continue
        event = matches[0] if matches else {}
        lead = event.get("lead") or {}
        ranked_sentences: list[tuple[int, str, str]] = []
        for candidate in candidates:
            for sentence in split_sentences(str(candidate.get("text") or "")):
                folded = sentence.casefold()
                score = sum(
                    weight
                    for pattern, weight in (
                        (r"\b(?:december|dec)\.?\s+29\b", 8),
                        (r"\bexport (?:licen[cs]e|licen[cs]ing)\w*\b", 5),
                        (r"\blegged robots?\b", 4),
                        (r"\bintegrated joints?\b", 4),
                        (r"\bsoftware\b", 3),
                        (r"\btechnology\b", 2),
                        (r"\bannouncement no\.?\b", 2),
                    )
                    if re.search(pattern, folded)
                )
                if not score:
                    continue
                score -= 8 if re.search(r"\b(?:tesla|stock|share price)\b", sentence, re.I) else 0
                if score > 0:
                    ranked_sentences.append((score, str(candidate.get("signal_id") or ""), sentence.strip()))
        ranked_sentences.sort(key=lambda item: (-item[0], item[1], item[2]))
        selected: list[tuple[str, str]] = []
        seen_sentences: set[str] = set()
        for _score, signal_id, sentence in ranked_sentences:
            words = set(re.findall(r"[a-z0-9]+", sentence.casefold()))
            if any(len(words & prior) >= max(5, int(0.65 * min(len(words), len(prior)))) for prior in [
                {word for word in value.casefold().split()} for value in seen_sentences
            ]):
                continue
            selected.append((signal_id, sentence))
            seen_sentences.add(sentence)
            if len(selected) == 2:
                break
        if not selected:
            signal_id = str(lead.get("signal_id") or "")
            sentence = str(lead.get("text") or lead.get("title") or "").strip()
            sentence = (split_sentences(sentence) or [sentence])[0]
            if re.fullmatch(r"\([^)]*(?:19|20)\d{2}\)?", sentence) or len(re.findall(r"[A-Za-z0-9]+", sentence)) < 5:
                sentence = str(lead.get("title") or "").strip()
            if sentence:
                selected = [(signal_id, sentence)]
        summary = " ".join(
            f"{sentence.rstrip('.')}. [{signal_id}]"
            if signal_id else sentence.rstrip(".") + "."
            for signal_id, sentence in selected
        )
        source_ids = list(dict.fromkeys(signal_id for signal_id, _sentence in selected if signal_id))
        sources = [source_ref(signal_id) for signal_id in source_ids if signal_id]
        found.append((
            str(config.get("section") or "REGISTER_RISK"),
            {
                "event_id": str(config.get("id") or event.get("event_id") or ""),
                "row_kind": "promoted_topic",
                "band": "▲" if event.get("elevated") else "=",
                "item": str(config.get("item") or lead.get("title") or ""),
                "risk": str(config.get("risk") or event.get("risk_label") or "Key Risk"),
                "summary": render(summary),
                "impact": (
                    {"plain": str(config.get("impact") or ""), "runs": [{"text": str(config.get("impact") or "")}]}
                    if config.get("impact") else None
                ),
                "opportunity": None,
                "response": {
                    "action": str(config.get("response") or "Consider confirming the exposure."),
                    "owner": str(config.get("owner") or "Business area head"),
                },
                "signal_ids": source_ids,
                "sources": sources,
            },
        ))
    return found


def meta_for(run: Mapping[str, Any], pack: Any, profile: Profile, brief_config: Mapping[str, Any]) -> dict[str, Any]:
    from grit.pipeline.reader_scan import scan_window

    run_date = date.fromisoformat(run["run_date"])
    return {
        "title": brief_config.get("title") or f"GRIT-Scan: {pack.pack}", "subtitle": brief_config.get("subtitle") or "Weekly scan",
        "prepared_for": brief_config.get("preparedFor") or profile.role, "reader": profile.label, "profile_id": profile.profile_id, "aperture": profile.aperture,
        "run_id": run["run_id"], "run_date": run["run_date"], "window": window_label(run_date, scan_window(pack)),
        "grounded_in": _grounded_in(pack), "status": STATUS, "show_review_status": bool(brief_config.get("showReviewStatus", True)),
        "pack": pack.pack, "pack_label": pack.label, "pack_short": str((pack.manifest or {}).get("shortLabel") or pack.label), "level": pack.level,
    }


def business_area_brief(pool: Pool, run: Mapping[str, Any], pack: Any, profile: Profile, brief_config: Mapping[str, Any]) -> dict[str, Any]:
    """A business area's weekly brief (Wilson's layout of 19 November 2026): the summary, four event tables (management
    focus topics; key, tier-2 and emerging risks; other risk themes; trends and developments), then Appendix A (look-ahead,
    scenarios, jurisdictions, named watch) and Appendix B (the source register). The EventAssessor drafted each row and
    chose nothing: the section of an event follows the rule in grit.pipeline.events.section_of."""
    from grit.pipeline.events import (
        MANAGEMENT_FOCUS,
        MAX_SECTION_ROWS,
        OTHER_THEME,
        REGISTER_RISK,
        SECTIONS,
        event_register,
        label_merges,
        risk_names,
        same_relation_pairs,
    )
    from grit.pipeline.reader_scan import graph_pack
    from grit.pipeline.scenarios import outlook
    from grit.report.format_v2 import jurisdiction_rows, named_watch, source_tiers
    from grit.report.lookahead import look_ahead

    run_id, run_date = run["run_id"], date.fromisoformat(run["run_date"])
    config = run.get("config") or {}
    routed = routed_signals(pool, run_id, profile)
    source_bands = source_tiers(
        routed,
        [pack.source_register, graph_pack(pack).source_register],
    )
    shown = [row for row in routed if row["shown"]]
    names = risk_names(pack)
    drafted = config.get("event_rows") or {}
    merges = dict(config.get("event_merges") or {})
    same_pairs = same_relation_pairs(pool, run_id)
    events = event_register(pool, run_id, rows=shown, names=names, merges=merges)
    # Drafted rows of one story that the recorded merges missed, for example after a merge rule changed, join here too.
    extra = {key: value for key, value in label_merges([event for event in events if event["members"]], drafted, same_pairs=same_pairs).items() if key not in merges}
    if extra:
        events = event_register(pool, run_id, rows=shown, names=names, merges={**merges, **extra})
    withheld = set(config.get("event_rows_withheld") or [])
    # The QA log withholds these events, so their reports feed no table and no look-ahead.
    hidden = {signal_id for event in events if event["event_id"] in withheld for signal_id in event["signal_ids"]}
    visible = [row for row in shown if row["signal_id"] not in hidden]
    titles = {row["request_id"]: row["title"] for row in pool.management_requests()}
    requests = {row["request_id"]: row for row in pool.management_requests()}

    checks = pool.exposure_checks(run_id)
    qa = pool.qa_log(run_id)
    ids = {signal_id for row in drafted.values() for signal_id in row.get("source_ids") or []}
    ids |= {str(row.get("signal_id") or "") for row in visible if row.get("signal_id")}
    ids |= {
        str((event.get("lead") or {}).get("signal_id") or "")
        for event in events
        if (event.get("lead") or {}).get("signal_id")
    }
    ids |= _cited_ids(*(row.get("summary") for row in checks)) | {signal_id for row in checks for signal_id in row.get("signal_ids") or []}
    ids |= {signal_id for row in qa for signal_id in row.get("source_ids") or []}
    signals = _signals(pool, ids)

    def render(text: str | None) -> dict[str, Any] | None:
        if not text:
            return None
        runs, cited = citations(text, signals)
        return {"runs": runs, "plain": plain(runs), "sources": cited}

    def source_ref(signal_id: str) -> dict[str, Any]:
        signal = signals[signal_id]
        return {
            "signal_id": signal_id,
            "outlet": signal["publisher"],
            "date": fmt_date(signal["published_at"]),
            "url": signal["url"],
            "title": signal["title"],
            **({"source_band": source_bands[signal_id]} if signal_id in source_bands else {}),
        }

    sections: dict[str, list[dict[str, Any]]] = {key: [] for key in SECTIONS}
    displayed_events: set[str] = set()
    for event in events:
        row = drafted.get(event["event_id"])
        section = (row or {}).get("section")
        if not row or section not in sections or event["event_id"] in withheld or not _show_business_area_event(event, section, run_date, requests):
            continue
        if section == MANAGEMENT_FOCUS and not _has_valid_management_request(event, requests):
            section = REGISTER_RISK
        if len(sections[section]) >= MAX_SECTION_ROWS:
            continue
        if section == MANAGEMENT_FOCUS:
            risk = "; ".join(f"MF: {titles.get(item, item)}" for item in event["requests"][:2] if item in titles)
        elif section == OTHER_THEME:
            risk = "; ".join(f"Group: {name}" for name in event["group_risks"][:2])
        else:
            risk = event["risk_label"] or (
                "Key Risk 1"
                if section == REGISTER_RISK
                else "Trend"
            )
        source_refs = [source_ref(signal_id) for signal_id in row.get("source_ids") or [] if signal_id in signals]
        if _market_headline_mismatch(str(row["item"] or ""), source_refs):
            continue
        summary = _currency_rate_explanation(row["summary"])
        impact = str(row.get("implications") or "")
        exposure_note = _urs_link_note(event)
        if exposure_note:
            impact = f"{impact} {exposure_note}".strip()
        sections[section].append({
            "event_id": event["event_id"], "band": event["band"], "item": row["item"], "risk": risk, "summary": render(summary),
            "impact": render(impact), "opportunity": render(row.get("opportunity")),
            "response": _response_for_event(event, row.get("response")),
            "signal_ids": list(row.get("source_ids") or []),
            "sources": source_refs,
        })
        displayed_events.add(str(event["event_id"]))
    current_signal_ids = {
        str(row.get("signal_id") or "")
        for row in visible
        if row.get("signal_id")
    }
    for event in events:
        event_id = str(event.get("event_id") or "")
        if event_id in displayed_events or event_id in withheld or not event.get("members"):
            continue
        if not any(
            str(member.get("rung") or "").upper() == "DIRECT"
            for member in event.get("members") or []
        ):
            continue
        recovered = _saved_section_row(
            pool,
            run_id,
            event_id,
            current_signal_ids=current_signal_ids,
        )
        if recovered is None:
            continue
        _old_section, saved = recovered
        target = REGISTER_RISK
        if not _show_business_area_event(event, target, run_date, requests):
            continue
        saved["section"] = target
        saved["risk"] = str(
            event.get("risk_label")
            or ("Key Risk 1" if target == REGISTER_RISK else saved.get("risk") or "Trend")
        )
        compacted_summary = _merged_rendered([saved], "summary", limit=1, sentences=2)
        compacted_impact = _merged_rendered([saved], "impact", limit=1, sentences=1)
        if compacted_summary:
            saved["summary"] = compacted_summary
        if compacted_impact:
            saved["impact"] = compacted_impact
        saved["response"] = _response_for_event(event, saved.get("response"))
        cited = (
            _rendered_signal_ids(saved.get("summary"))
            | _rendered_signal_ids(saved.get("impact"))
        )
        if cited:
            saved["sources"] = [
                source
                for source in saved.get("sources") or []
                if str(source.get("signal_id") or "") in cited
            ]
        sections[target].append(saved)
        displayed_events.add(event_id)
    for section, promoted in _promoted_topic_rows(
        pack,
        run_date,
        events,
        render,
        source_ref,
        visible,
    ):
        if section not in sections:
            continue
        source_ids = set(promoted.get("signal_ids") or [])
        if any(
            source_ids & set(row.get("signal_ids") or [])
            for rows in sections.values()
            for row in rows
        ):
            continue
        sections[section].append(promoted)
    curated = _curated_management_focus(pack, run_date)
    if curated:
        existing = {
            str(row.get("item") or "").casefold()
            for row in sections[MANAGEMENT_FOCUS]
        }
        additions = [row for row in curated if str(row.get("item") or "").casefold() not in existing]
        sections[MANAGEMENT_FOCUS] = [*additions, *sections[MANAGEMENT_FOCUS]][:MAX_SECTION_ROWS]
    for rows in sections.values():
        for row in rows:
            for source in row.get("sources") or []:
                signal_id = str(source.get("signal_id") or "")
                if signal_id in source_bands and not source.get("source_band"):
                    source["source_band"] = source_bands[signal_id]
    _collapse_business_area_topics(pool, run, sections)
    _split_mixed_topic_rows(sections)
    _merge_business_area_story_families(sections)
    _merge_curated_focus_rows(sections)
    _collapse_repeated_section_topics(sections)
    _drop_unsupported_section_rows(sections)
    _fill_section_owners(sections)
    _require_cited_section_sentences(sections)
    _prune_unreferenced_row_sources(sections)

    # Appendix A: look-ahead from sources linked to the business area only, scenarios, jurisdictions and the named watch.
    event_of = {signal_id: event["event_id"] for event in events for signal_id in event["signal_ids"]}
    linked = [row for row in visible if row.get("rung") or row.get("condition_ids") or (row.get("route") or {}).get("request_id")]
    look = look_ahead(linked, run_date, event_of=event_of,
                      relevance=lambda row: risk_labels_for(row, names))
    body_ids = {
        str(signal_id)
        for rows in sections.values()
        for row in rows
        for signal_id in (row.get("signal_ids") or [])
        if signal_id
    }
    report_ids = body_ids | {
        str(signal_id)
        for row in look
        for signal_id in row.get("signal_ids") or []
        if signal_id
    }
    report_rows: dict[str, dict[str, Any]] = {}
    for section_rows in sections.values():
        for row in section_rows:
            for signal_id in row.get("signal_ids") or []:
                if str(signal_id) not in report_rows:
                    report_rows[str(signal_id)] = {
                        "title": row.get("item") or "",
                        "text": " ".join(filter(None, [
                            str(((row.get("summary") or {}).get("plain") or "")),
                            str(((row.get("impact") or {}).get("plain") or "")),
                        ])),
                        "report_priority": 0,
                        "report_signal_ids": list(dict.fromkeys(
                            str(source.get("signal_id") or "")
                            for source in row.get("sources") or []
                            if source.get("signal_id")
                        )),
                    }
    body_visible = []
    for row in visible:
        signal_id = str(row.get("signal_id") or "")
        if signal_id not in report_ids:
            continue
        context = report_rows.get(signal_id) or {}
        body_visible.append({
            **row,
            "title": str(context.get("title") or row.get("title") or ""),
            "text": " ".join(filter(None, [
                str(context.get("text") or ""),
                str(row.get("text") or ""),
            ])),
            "report_priority": context.get("report_priority", 1),
            "report_signal_ids": list(context.get("report_signal_ids") or []),
        })
    jurisdictions = jurisdiction_rows(
        pack,
        body_visible,
        events,
        pool.answered_searches(run_id),
    )
    named: dict[str, list[dict[str, Any]]] = {"Supplier": [], "Customer": [], "Competitor": []}
    kinds = {"SUPPLIER": "Supplier", "CUSTOMER": "Customer", "COMPETITOR": "Competitor"}
    competitor_awards: list[dict[str, Any]] = []
    for row in checks:
        if row["item_type"] in kinds:
            if row.get("status") == "FOUND" and not _headline_names_item(row, signals):
                continue
            summary = str(row.get("summary") or "")
            summary = _strip_watch_trivia(summary)
            winner = _contract_winner(row, signals)
            if winner:
                winner_name, winner_signal = winner
                if _known_competitor(pack, winner_name):
                    competitor_awards.append({
                        "event_id": f"award-{row['item_id']}-{winner_signal}",
                        "row_kind": "competitor_award",
                        "band": "▲",
                        "item": f"{winner_name} wins contract from {row['item_name']}",
                        "risk": "Competitor / Contract award",
                        "summary": render(
                            f"The cited source states that {winner_name} won the contract from "
                            f"{row['item_name']}. [{winner_signal}]"
                        ),
                        "impact": render(
                            f"URS may face a new competitor or systems integrator in the named customer account. "
                            f"[{winner_signal}]"
                        ),
                        "opportunity": None,
                        "response": {
                            "action": (
                                "Consider confirming whether URS bid, the package scope, and the implications for "
                                "the wider customer pipeline."
                            ),
                            "owner": "Head, Business Development",
                        },
                        "signal_ids": [winner_signal],
                        "sources": [source_ref(winner_signal)],
                    })
                    continue
                if re.search(r"\b(?:won|award(?:ed)?|contractor)\b", summary, re.I) and winner_name.casefold() not in summary.casefold():
                    summary = (
                        f"{summary.rstrip()} The cited source names {winner_name} as the contract winner. "
                        f"[{winner_signal}]"
                    )
            named[kinds[row["item_type"]]].append({
                "item_id": row["item_id"],
                "name": row["item_name"],
                "status": row["status"],
                "text": render(summary),
                "lesson": row.get("lesson"),
            })
    if competitor_awards:
        sections[REGISTER_RISK] = [*competitor_awards, *sections[REGISTER_RISK]][:MAX_SECTION_ROWS]
    watch, _passing = named_watch(named)
    scenarios = outlook(pool, run_id, pack)
    if scenarios:
        scenarios.pop("risk_links", None)  # the Group radar's register cascade; a business-area brief does not show it
    more = {signal_id for row in look for signal_id in row["signal_ids"]} | {signal_id for row in jurisdictions for signal_id in row["signal_ids"]}
    signals.update(_signals(pool, more - set(signals)))
    look_rows = [{**item, "date": item["date"].isoformat(),
                  "sources": [source_ref(signal_id) for signal_id in item["signal_ids"] if signal_id in signals]} for item in look]
    for row in jurisdictions:
        row["sources"] = [source_ref(signal_id) for signal_id in row["signal_ids"] if signal_id in signals]

    red = red_items(routed)
    rows = [row for table in sections.values() for row in table]
    status = "RED" if any(item["status"] == "CONFIRMED" for item in red) else "ELEVATED" if any(row["band"] == "\u25b2" for row in rows) else "STABLE"
    bottom = config.get("bottom_line") or {}
    validated = bottom.get("status") == "VALIDATED"
    seen_ids = {signal_id for shift in (scenarios or {}).get("shifts") or [] for case in shift["cases"]
                for item in [*case["signposts_seen"], *case["counter_indicators_seen"]] for signal_id in item["signal_ids"]}
    watch_ids = {ref["signal_id"] for item in watch for ref in (item["text"] or {}).get("sources") or []}
    exposure_ask = exposure_ask_record(exposure_ask_block(run, routed))
    threat_ids = {str(item["signal_id"]) for item in exposure_ask["tier1_physical_threats"] if item.get("signal_id")}
    membership = sorted({
        *(signal_id for row in rows for signal_id in row["signal_ids"]),
        *more, *watch_ids, *seen_ids, *threat_ids,
    })
    counts = pool.one("SELECT COUNT(*) AS signals, SUM(decision = 'KEEP') AS kept FROM assessments WHERE run_id = ?", (run_id,)) or {}
    model = {
        "meta": {**meta_for(run, pack, profile, brief_config), "layout": "BA", "section_titles": dict(SECTION_TITLES)},
        "bottom_line": {
            "label": status,
            "text": ba_headline_summary(sections, status=status),
            "drafted_by": "rule summary; Reporting may refine it under the source and candidate checks",
        },
        "v2": {"status": status, "sections": sections, "look_ahead": look_rows, "jurisdictions": jurisdictions, "watch": watch,
               "tiers": source_bands,
               "short": str((pack.manifest or {}).get("shortLabel") or pack.label),
               "exposure_ask": exposure_ask},
        "scenarios": scenarios, "red": red,
        # Not shown to the reader: the QA log lets the release check find a withheld date that reappears.
        "qa": [{"item": row["item"], "prior": row["prior"], "correction": row["correction"], "origin": row["origin"],
                "source_ids": list(row.get("source_ids") or [])} for row in qa if not str(row["item"]).startswith("REPORT:")],
        "method": {"signals": counts.get("signals") or 0, "kept": counts.get("kept") or 0, "shown_to_reader": len(shown), "profile": profile.in_force,
                   "hidden_by_routing": sum(1 for row in routed if not row["route"]["include"]),
                   "moved_by_profile": sum(1 for row in shown if row["preference"]["affinity"])},
        "membership": membership,
    }
    model["content_hash"] = canonical_hash({key: value for key, value in model.items() if key != "method"})
    return model


def _collapse_business_area_topics(
    pool: Pool,
    run: Mapping[str, Any],
    sections: dict[str, list[dict[str, Any]]],
) -> None:
    """Replace standing topic children with a parent and indented child rows in Wilson BA sections."""
    from grit.core.topics import enabled

    if not enabled(run.get("config")):
        return

    original = {
        section: list(rows)
        for section, rows in sections.items()
    }
    locations: dict[str, tuple[str, int, dict[str, Any]]] = {}
    for section, rows in original.items():
        for index, row in enumerate(rows):
            event_id = str(row.get("event_id") or "")
            if event_id:
                locations[event_id] = (section, index, row)

    assigned: set[str] = set()
    blocks: dict[str, list[tuple[str, list[dict[str, Any]]]]] = {
        section: [] for section in sections
    }
    for topic in pool.standing_topic_resolutions_for_run(str(run.get("run_id") or "")):
        topic_key = str(topic.get("topic_key") or "")
        children: list[tuple[str, int, dict[str, Any]]] = []
        for event_id in topic.get("event_ids") or []:
            event_id = str(event_id)
            if event_id in assigned or event_id not in locations:
                continue
            section, index, row = locations[event_id]
            children.append((section, index, row))
        if not children:
            continue

        section_counts = {
            section: sum(child_section == section for child_section, _index, _row in children)
            for section in sections
        }
        target = max(
            sections,
            key=lambda section: (section_counts[section], -list(sections).index(section)),
        )
        ordered_children = sorted(
            children,
            key=lambda item: (list(sections).index(item[0]), item[1]),
        )
        child_rows = [row for _section, _index, row in ordered_children]
        for _section, _index, row in ordered_children:
            assigned.add(str(row.get("event_id") or ""))

        risks = list(dict.fromkeys(str(row.get("risk") or "") for _section, _index, row in ordered_children if row.get("risk")))
        sources: list[dict[str, Any]] = []
        seen_sources: set[str] = set()
        for _section, _index, row in ordered_children:
            for source in row.get("sources") or []:
                key = str(source.get("signal_id") or source.get("url") or source.get("title") or "")
                if key and key not in seen_sources:
                    seen_sources.add(key)
                    sources.append(source)
        status = str(topic.get("status_vs_last_week") or "NEW")
        summary_text = f"{status.title()} · {len(child_rows)} child event(s)"
        implication_text = str(
            topic.get("common_ste_path")
            or topic.get("differences")
            or topic.get("basis")
            or ""
        )
        parent = _merged_topic_row(
            child_rows,
            label=str(topic.get("label") or topic_key),
            topic_key=topic_key,
            risk="; ".join(risks) or "Topic",
            status=summary_text,
            confidence=float(topic.get("confidence") or 0),
        )
        if not parent.get("impact") and implication_text:
            parent["impact"] = {
                "plain": implication_text,
                "runs": [{"text": implication_text}],
                "sources": [],
            }
        if not parent.get("sources"):
            parent["sources"] = sources[:1]
        target_children = [row for child_section, _index, row in ordered_children if child_section == target]
        anchor = str(target_children[0].get("event_id") or "")
        blocks[target].append((anchor, [parent]))

    if not assigned:
        return

    for section in sections:
        blocks_by_anchor = {
            anchor: rows
            for anchor, rows in blocks[section]
        }
        rebuilt: list[dict[str, Any]] = []
        emitted: set[str] = set()
        for row in original[section]:
            event_id = str(row.get("event_id") or "")
            if event_id in assigned:
                for anchor, block_rows in blocks_by_anchor.items():
                    if anchor == event_id and anchor not in emitted:
                        rebuilt.extend(block_rows)
                        emitted.add(anchor)
                continue
            rebuilt.append(row)
        for anchor, block_rows in blocks_by_anchor.items():
            if anchor not in emitted:
                rebuilt.extend(block_rows)
        sections[section] = rebuilt


def risk_labels_for(row: Mapping[str, Any], names: Mapping[str, str]) -> str:
    from grit.pipeline.events import risk_labels

    return risk_labels([str(item) for item in row.get("condition_ids") or []], names) or str(row.get("rung") or "").title()


def ba_fallback_summary(sections: Mapping[str, Sequence[Mapping[str, Any]]], watch: Sequence[Mapping[str, Any]], red: Sequence[Any], label: str) -> str:
    """A rule-written summary, used when the Reporter's draft is withheld."""
    counts = [f"{len(rows)} {SECTION_TITLES[key].lower()}" for key, rows in sections.items() if rows]
    parts = [f"This week's {label} items: {', '.join(counts)}." if counts else f"No {label} item passed its checks this week."]
    rising = [row["item"] for rows in sections.values() for row in rows if row["band"] == "\u25b2"]
    if rising:
        parts.append(f"New or rising: {'; '.join(rising[:3])}.")
    if watch:
        parts.append(f"Named watch: {', '.join(item['name'] for item in watch[:4])}.")
    parts += [line for line in [red_summary(red)] if line]
    return " ".join(parts)


def _row_source_rank(row: Mapping[str, Any]) -> tuple[int, int, int]:
    ranks = {"T1": 0, "T2": 1, "T3": 2, "T4": 3, "UNRATED": 4, "CONTESTED": 5}
    sources = list(row.get("sources") or [])
    quality = min((ranks.get(str(source.get("source_band") or source.get("tier") or "UNRATED"), 4) for source in sources), default=4)
    subject = f"{row.get('item') or ''} {((row.get('summary') or {}).get('plain') or '')}"
    material = (
        0 if re.search(r"\b(houthi|missile|drone|attack|strike|cyberattack)\w*\b", subject, re.I)
        else 1 if re.search(r"\b(award|contract|won|win|shekel|currency|outage)\w*\b", subject, re.I)
        else 2
    )
    reach = 0 if str(row.get("risk") or "").startswith(("Emerging Risk", "Key Risk", "Tier-2 Risk")) else 1
    return quality, material, reach


def _summary_lead_sentence(row: Mapping[str, Any]) -> str:
    plain = " ".join(str((row.get("summary") or {}).get("plain") or "").split())
    sentences = re.split(r"(?<=[.!?])\s+", plain)
    if not sentences:
        return ""
    ranked = sorted(
        enumerate(sentences),
        key=lambda pair: (
            0 if re.search(r"\b(houthi|missile|drone|attack|strike)\w*\b", pair[1], re.I)
            else 1 if re.search(r"\b(award|contract|won|win|procure|controls?)\w*\b", pair[1], re.I)
            else 2,
            pair[0],
        ),
    )
    return ranked[0][1].strip()


def ba_headline_summary(
    sections: Mapping[str, Sequence[Mapping[str, Any]]],
    *,
    status: str,
) -> str:
    """A two-lead BA summary using material table rows, never named-watch items."""
    candidates = [
        row
        for section in ("REGISTER_RISK", "MANAGEMENT_FOCUS")
        for row in sections.get(section) or []
        if row.get("signal_ids") and (row.get("summary") or {}).get("plain")
    ]
    candidates.sort(key=lambda row: (_row_source_rank(row), str(row.get("item") or "")))
    if not candidates:
        return f"The report status is {status} based on the reviewed findings. No internal operational impact is confirmed."
    sentences: list[str] = []
    for row in candidates[:2]:
        sentence = _summary_lead_sentence(row)
        sentence = re.sub(r"\s+([.,;:])", r"\1", sentence)
        if sentence and sentence not in sentences:
            sentences.append(sentence)
    return " ".join([
        f"The report status is {status} based on the reviewed findings.",
        *sentences,
        "No internal operational impact is confirmed.",
    ])


def clean_title(title: Any) -> str:
    from grit.report.format_v2 import clean_title as clean

    return clean(title)


def _harm_line(row: Mapping[str, Any]) -> str:
    """The harm verdict for the reader. A scorer that did not run says nothing: its reason is pipeline state, logged elsewhere."""
    harm = row.get("harm") or {}
    if harm.get("status") != "SCORED":
        return ""
    severity = (harm.get("severity") or {}).get("max_band")
    transmission = (harm.get("transmission") or {}).get("rung")
    verdict = (harm.get("verdict") or {}).get("verdict")
    severity_text = "not established" if severity in {None, "NOT_ASSESSED"} else severity
    return f"Harm scorer: verdict {verdict}; transmission {transmission}; severity {severity_text} (no structured observation or value-at-risk yet)."


def _card_summary(card: Mapping[str, Any]) -> dict[str, Any]:
    q1 = card.get("what_happened") or {}
    return {
        "what_happened": q1.get("text") if isinstance(q1, Mapping) else q1,
        "hypothesis": (card.get("hypothesis") or {}).get("text") if isinstance(card.get("hypothesis"), Mapping) else card.get("hypothesis"),
        "confidence": (card.get("q6") or {}).get("level"),
        "confidence_reasons": (card.get("q6") or {}).get("reasons") or [],
        "status": card.get("status"),
    }


def _grounded_in(pack: Any) -> list[str]:
    if pack.level == "BA":
        names = [(pack.exposure or {}).get("workbook"), (pack.themes or {}).get("registerId"), (pack.management_focus or {}).get("registerId"), (pack.scan_plan or {}).get("registerId")]
        return [name for name in names if name]
    names = [pack.baseline.get("baselineId"), (pack.exposure or {}).get("registerVersion"), (pack.scan_plan or {}).get("registerId")]
    if pack.order_book:
        names.append(pack.order_book.get("source"))
    return [name for name in names if name]


def fallback_bottom_line(conditions: Sequence[Mapping[str, Any]], checks: Sequence[Mapping[str, Any]], watchpoints: Sequence[Mapping[str, Any]], red: Sequence[Any], label: str = "the reader pack") -> str:
    """A rule-written bottom line, used when the Reporter's draft is withheld."""
    found = [row["item_name"] for row in checks if row["status"] == "FOUND" and row["item_type"] not in {"HAZARD", "COMPETITOR"}]
    moved = [f"{row['name']} ({row['trend'].lower()})" for row in conditions if row["trend"] in {"Escalating", "Easing"}]
    parts = [
        f"Items this week name {', '.join(found[:4])}." if found else f"No item this week names a {label} entity, project, supplier or customer.",
        f"Standing items that moved: {'; '.join(moved)}." if moved else "No standing item moved on the evidence found.",
    ]
    open_items = [row["title"] for row in watchpoints if row["status"] != "CLOSED"]
    if open_items:
        parts.append(f"Watchpoints carried: {'; '.join(open_items)}.")
    parts += [line for line in [red_summary(red)] if line]
    return " ".join(parts)


def red_trigger_labels() -> dict[str, str]:
    """The RED triggers R&A confirms against (URS methodology, section 14), id -> label."""
    from grit.core.red_events import red_triggers

    return red_triggers()


def red_items(routed: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """The report's RED list. A candidate the reviewed selection excluded is not listed. The status basis still counts it
    (spec 45)."""
    return [{"signal_id": row["signal_id"], "title": row["title"], "url": row["url"], "rule": row.get("red_rule") or {},
             "status": row["red_status"], "decision": row.get("red_decision")} for row in routed
            if row.get("red") and (row.get("editorial") or {}).get("decision") != "EXCLUDE"]


def red_summary(red: Sequence[Mapping[str, Any]]) -> str:
    """RED status follows the R&A decision, never the rule alone."""
    confirmed = sum(1 for item in red if item.get("status") == "CONFIRMED")
    pending = sum(1 for item in red if item.get("status", "CANDIDATE") == "CANDIDATE")
    parts = []
    if confirmed:
        parts.append(f"R&A confirmed the RED impact of {confirmed} item(s).")
    if pending:
        parts.append(f"{pending} RED candidate(s) await R&A impact confirmation.")
    return " ".join(parts)


def red_escalation(red: Sequence[Mapping[str, Any]]) -> str:
    return red_summary(red) or "Nothing new this week independently warrants escalation before the next weekly cycle."
