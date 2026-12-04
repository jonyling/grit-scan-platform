"""Group IT SharePoint XLSX export for combined STE and URS daily signals."""

from __future__ import annotations

import json
import os
from collections.abc import Mapping, Sequence
from datetime import date, datetime
from pathlib import Path
from typing import Any

from openpyxl import Workbook, load_workbook

from grit.agents.checks import normalise, text_problems
from grit.agents.loop.llm import LoopError, call_json
from grit.core.canonical import canonical_hash
from grit.core.confidence import evidence_confidence
from grit.core.priority import outlet_groups
from grit.core.sharepoint_scoring import GroupItScores, scores
from grit.core.verify_text import has_number, numbers_in
from grit.pool import Pool, utc_now
from grit.report.office import cell_text
from grit.settings import OUTPUT_DIR

SHEET_NAME = "Lens A Risk Intelligence"
PROMPT_VERSION = "group-it-sharepoint-2"
SCORING_VERSION = "group-it-scoring-2026-12-04"
PACKS = ("ste", "urs", "urs-tw")
PACK_PRECEDENCE = {"urs": 0, "urs-tw": 1, "ste": 2}
CHILD_PACKS = ("urs-tw",)
TEXT_MAX = 4000
MIN_RELEVANCY_SCORE = 0.5
EXPORT_RUNGS = frozenset({"DIRECT", "COUNTERPARTY", "COMPETITOR", "PERIMETER", "FOOTPRINT"})

HEADERS = (
    "Risk Title",
    "GRIT Scan date",
    "Mgmt Focus – Risks",
    "Mgmt Focus – Opportunities",
    "Adverse Reputational Risk",
    "Review Status",
    "Continue Monitoring",
    "Priority Recommendation",
    "Risk Score (A)",
    "Relevancy Score (B)",
    "Confidence % (C)",
    "Likelihood (D)",
    "Impact (E)",
    "Signal ID",
    "Published Date",
    "Source Data",
    "Source name",
    "News URL",
    "Risk summary",
    "Affected entity",
    "Affected Customer",
    "Affected Supplier",
    "Affected Competitor",
    "Mapped URS country",
    "Risk location",
    "Nearest URS entity",
    "Nearest URS entity address",
    "Distance to nearest URS entity (km)",
    "Mapped industry/product",
    "Risk category",
    "Proximity risk type",
    "Risk priority",
    "Business impact rationale",
    "Exposure path",
    "Business consequence",
    "Management-care rationale",
    "Existing business link",
    "Intelligence value",
    "Why management should care",
    "Recommended action",
    "Thought leadership tag",
    "Review status",
)

STRING_FIELDS = (
    "risk_summary",
    "risk_location",
    "business_impact_rationale",
    "exposure_path",
    "business_consequence",
    "management_care_rationale",
    "existing_business_link",
    "intelligence_value",
    "why_management_should_care",
    "recommended_action",
)
JUSTIFICATION_FIELDS = ("likelihood_justification", "impact_justification")
LIST_FIELDS = ("thought_leadership_tags", "management_focus_risks", "management_focus_opportunities")
REQUIRED_TEXT_FIELDS = tuple(name for name in STRING_FIELDS if name not in {"risk_location", "existing_business_link"})
PASS_FIELDS = ("business_impact_pass", "management_care_pass")

LIKELIHOOD_GUIDE = (
    "Rate 1-5 using the URS annual likelihood bands: 1 Remote (once or less in 50 years), "
    "2 Unlikely (once in 20 years), 3 Possible (once in 5 years), 4 Likely (once in 2 years), "
    "and 5 Almost Certain (once or more in a year)."
)
SEVERITY_GUIDE = (
    "Rate 1-5 by the strongest supported URS severity dimension: financial value at risk, "
    "health and safety, regulatory compliance or reputation. Use 1 Insignificant, 2 Minor, "
    "3 Moderate, 4 Major and 5 Severe. Do not infer an unsupported financial amount."
)
SYSTEM = """You prepare one kept daily signal for ST Engineering Group IT's SharePoint import.
Use the supplied likelihood and severity guides to propose raw Likelihood and Impact ratings
from 1 to 5. Explain why each rating is not lower and not higher. The ratings are handover
judgements, not formal workflow decisions.

Risk Score, Relevancy Score, Confidence and Priority Recommendation are calculated by code
and must not appear in your response.

Use only the page text and supplied deterministic GRIT assessment/register facts. Do not invent
an internal project, site, address, distance, source, number, incident or business impact. Write
consequences and proposed actions conditionally. Choose management-focus values only from the
supplied allowed lists.

Return one JSON object:
{
  "likelihood_raw": 1,
  "likelihood_justification": "...",
  "impact_raw": 1,
  "impact_justification": "...",
  "risk_summary": "...",
  "risk_location": "source-stated place, or null",
  "business_impact_pass": "Yes|No",
  "business_impact_rationale": "...",
  "exposure_path": "...",
  "business_consequence": "...",
  "management_care_pass": "Yes|No",
  "management_care_rationale": "...",
  "existing_business_link": "... or null",
  "intelligence_value": "...",
  "why_management_should_care": "...",
  "recommended_action": "...",
  "thought_leadership_tags": ["..."],
  "management_focus_risks": ["allowed value"],
  "management_focus_opportunities": ["allowed value"],
  "supporting_quotes": ["verbatim sentence from the page"]
}
The ratings must be integers. Do not put their digits into the justifications. Use at most five
tags and at least one verbatim supporting quote."""


class SharePointExportError(RuntimeError):
    pass


def _date_text(value: Any) -> str:
    text = str(value or "")
    if not text:
        return ""
    try:
        return datetime.fromisoformat(text).strftime("%d-%m-%Y")
    except ValueError:
        return ""


def _yes_no(value: Any) -> str:
    return "Yes" if bool(value) else "No"


def _names(row: Mapping[str, Any], classes: set[str]) -> str:
    link = row.get("link") or {}
    values = []
    for item in link.get("involves") or []:
        if item.get("strong") and item.get("cls") in classes and item.get("name"):
            values.append(str(item["name"]))
    return "; ".join(dict.fromkeys(values))


def _countries(row: Mapping[str, Any]) -> str:
    if str(row.get("pack") or "").lower() == "ste":
        return ""
    return _names(row, {"Place"})


def _first_risk(row: Mapping[str, Any]) -> Mapping[str, Any]:
    risks = [item for item in row.get("risk_cascade") or [] if item.get("name")]
    rank = {"KEY": 0, "TIER_2": 1, "EMERGING": 2}
    return min(risks, key=lambda item: rank.get(str(item.get("tier") or item.get("level") or "").upper(), 9)) if risks else {}


def _risk_priority(risk: Mapping[str, Any]) -> str:
    return {
        "KEY": "Key Risk",
        "TIER_2": "Tier 2 Risk",
        "EMERGING": "Emerging Risk",
    }.get(str(risk.get("tier") or risk.get("level") or "").upper(), "")


def _focus_choices() -> tuple[list[str], list[str]]:
    from grit.settings import CONFIG_DIR

    path = CONFIG_DIR / "urs" / "URS-Management-Focus.json"
    try:
        register = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return [], []
    risks: list[str] = []
    opportunities: list[str] = []
    for request in register.get("requests") or []:
        for topic in request.get("topics") or []:
            target = risks if topic.get("name") == "Key Risks" else opportunities if topic.get("name") == "Opportunities" else None
            if target is not None:
                target.extend(str(item) for item in topic.get("items") or [] if str(item))
    return list(dict.fromkeys(risks)), list(dict.fromkeys(opportunities))


def enrichment_input(record: Mapping[str, Any]) -> dict[str, Any]:
    link = record.get("link") or {}
    allowed_risks, allowed_opportunities = _focus_choices()
    return {
        "prompt_version": PROMPT_VERSION,
        "scoring_version": SCORING_VERSION,
        "guides": {
            "likelihood": LIKELIHOOD_GUIDE,
            "impact": SEVERITY_GUIDE,
        },
        "signal": {
            "title": record.get("title"),
            "url": record.get("url"),
            "publisher": record.get("publisher"),
            "published_at": record.get("published_at"),
            "page_text": str(record.get("text") or "")[:6000],
            "source_lane": record.get("lane"),
        },
        "assessment": {
            "pack": record.get("pack"),
            "tier": record.get("tier"),
            "red": bool(record.get("red")),
            "rung": record.get("rung"),
            "risk_level": record.get("risk_level"),
            "harm_verdict": record.get("harm_verdict"),
            "trend": record.get("trend"),
            "evidence_confidence": record.get("evidence_confidence"),
            "relevance_basis": record.get("relevance_basis"),
            "corroboration": record.get("corroboration"),
            "condition_ids": record.get("condition_ids") or [],
            "themes": record.get("risk_cascade") or [],
            "exposure": record.get("exposure") or [],
            "canonical_lob": link.get("canonical_lob"),
            "involvements": link.get("involves") or [],
            "reasons": link.get("reasons") or [],
        },
        "management_focus": {
            "allowed_risks": allowed_risks,
            "allowed_opportunities": allowed_opportunities,
        },
    }


def _justification_problems(text: Any, page: str, where: str) -> list[str]:
    if not isinstance(text, str) or len(text.strip()) < 40:
        return [f"MISSING: {where} needs at least 40 characters."]
    if len(text) > TEXT_MAX:
        return [f"TOO_LONG: {where} exceeds {TEXT_MAX} characters."]
    problems: list[str] = []
    if "http" in text.lower() or "www." in text.lower():
        problems.append(f"URL_IN_TEXT: {where}: do not write a URL.")
    for number in numbers_in(text):
        if not has_number(number, page):
            problems.append(f"UNGROUNDED_NUMBER: {where}: {number} is not in the source.")
    return problems


def validate_enrichment(
    raw: Mapping[str, Any],
    record: Mapping[str, Any],
    *,
    allowed_risks: Sequence[str] | None = None,
    allowed_opportunities: Sequence[str] | None = None,
) -> tuple[dict[str, Any], list[str]]:
    problems: list[str] = []
    if not isinstance(raw, Mapping):
        return {}, ["BAD_SHAPE: enrichment must be one JSON object."]
    result = dict(raw)
    try:
        scoring = scores(
            record,
            likelihood_raw=raw.get("likelihood_raw"),
            impact_raw=raw.get("impact_raw"),
        )
        result["scores"] = scoring.as_record()
    except ValueError as exc:
        problems.append(f"BAD_SCORE: {exc}")
    for name in PASS_FIELDS:
        if raw.get(name) not in {"Yes", "No"}:
            problems.append(f"BAD_CHOICE: {name} must be Yes or No.")
    for name in (*STRING_FIELDS, *JUSTIFICATION_FIELDS):
        value = raw.get(name)
        if value is None:
            if name not in {"risk_location", "existing_business_link"}:
                problems.append(f"MISSING: {name} must be text.")
            continue
        if not isinstance(value, str):
            problems.append(f"BAD_SHAPE: {name} must be text or null.")
            continue
        cleaned = value.strip()
        if len(cleaned) > TEXT_MAX:
            problems.append(f"TOO_LONG: {name} exceeds {TEXT_MAX} characters.")
        result[name] = cleaned or None
    for name in LIST_FIELDS:
        value = raw.get(name)
        if not isinstance(value, list) or not all(isinstance(item, str) and item.strip() for item in value):
            problems.append(f"BAD_SHAPE: {name} must be a list of strings.")
            continue
        result[name] = list(dict.fromkeys(item.strip() for item in value))
        if name == "thought_leadership_tags" and len(result[name]) > 5:
            problems.append("TOO_MANY: thought_leadership_tags has more than five values.")
    for name in REQUIRED_TEXT_FIELDS:
        if not str(result.get(name) or "").strip():
            problems.append(f"MISSING: {name} is empty.")
    risks, opportunities = allowed_risks if allowed_risks is not None else _focus_choices()[0], allowed_opportunities if allowed_opportunities is not None else _focus_choices()[1]
    allowed_risk = set(risks)
    allowed_opportunity = set(opportunities)
    for value in result.get("management_focus_risks") or []:
        if value not in allowed_risk:
            problems.append(f"UNKNOWN_CHOICE: management_focus_risks contains '{value}'.")
    for value in result.get("management_focus_opportunities") or []:
        if value not in allowed_opportunity:
            problems.append(f"UNKNOWN_CHOICE: management_focus_opportunities contains '{value}'.")
    page = f"{record.get('title') or ''}\n{record.get('text') or ''}"
    for name in STRING_FIELDS:
        if isinstance(result.get(name), str):
            problems.extend(text_problems(result[name], page, name))
    for name in JUSTIFICATION_FIELDS:
        problems.extend(_justification_problems(result.get(name), page, name))
    if result.get("risk_location") and normalise(result["risk_location"]) not in normalise(page):
        result["risk_location"] = None
        result.setdefault("sanitizations", []).append("UNSUPPORTED_LOCATION_REMOVED")
    quotes = raw.get("supporting_quotes")
    if not isinstance(quotes, list) or not quotes:
        problems.append("MISSING: supporting_quotes needs at least one verbatim page sentence.")
    elif not all(isinstance(item, str) and len(item.strip()) >= 20 and normalise(item) in normalise(page) for item in quotes):
        problems.append("QUOTE_NOT_VERBATIM: every supporting quote must be copied from the page.")
    else:
        result["supporting_quotes"] = [item.strip() for item in quotes[:3]]
    return result, problems


def _ask(client: Any, model: str, record: Mapping[str, Any], payload: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    working = payload
    last: list[str] = []
    for _attempt in range(2):
        try:
            raw = call_json(client, model=model, system=SYSTEM, payload=working, retries=0, pause=0, thinking="LOW")
        except LoopError as exc:
            return {}, [f"LLM_ERROR: {exc}"]
        result, problems = validate_enrichment(
            raw,
            record,
            allowed_risks=payload["management_focus"]["allowed_risks"],
            allowed_opportunities=payload["management_focus"]["allowed_opportunities"],
        )
        if not problems:
            return result, []
        last = problems
        working = {**payload, "violations": problems}
    return {}, last


def enrich_record(pool: Pool, client: Any, model: str, record: Mapping[str, Any]) -> tuple[dict[str, Any] | None, list[str], bool]:
    payload = enrichment_input(record)
    input_hash = canonical_hash({"model": model, **payload})
    cached = pool.one(
        "SELECT * FROM sharepoint_enrichments WHERE signal_id = ? AND run_id = ? AND input_hash = ?",
        (record["signal_id"], record["run_id"], input_hash),
    )
    if cached and cached["status"] == "VALIDATED":
        return dict(cached.get("enrichment") or {}), [], True
    result, problems = _ask(client, model, record, payload)
    status = "VALIDATED" if result else "FAILED" if problems and problems[0].startswith("LLM_ERROR") else "WITHHELD"
    output_hash = canonical_hash(result) if result else None
    pool.upsert(
        "sharepoint_enrichments",
        {
            "signal_id": record["signal_id"],
            "run_id": record["run_id"],
            "input_hash": input_hash,
            "prompt_version": PROMPT_VERSION,
            "model": model,
            "status": status,
            "enrichment_json": result,
            "problems_json": problems,
            "output_hash": output_hash,
            "created_at": utc_now(),
        },
        ["signal_id", "run_id", "input_hash"],
    )
    pool.log(
        actor_type="AGENT",
        actor="SharePointEnricher",
        version=PROMPT_VERSION,
        model=model,
        subject=record["signal_id"],
        run_id=record["run_id"],
        input_hash=input_hash,
        output_hash=output_hash,
        status="SUCCEEDED" if result else "FAILED",
        detail={"problems": problems},
    )
    return result or None, problems, False


def _score(enrichment: Mapping[str, Any]) -> GroupItScores:
    record = enrichment.get("scores") or {}
    return GroupItScores(**record)


def target_row(
    record: Mapping[str, Any],
    enrichment: Mapping[str, Any],
    *,
    adverse: bool = False,
) -> dict[str, Any]:
    risk = _first_risk(record)
    score = _score(enrichment)
    review_status = (
        "Additional Information"
        if score.additional_information
        else "Escalation"
        if record.get("red") or int(record.get("tier") or 9) <= 2
        else "Watchpoint"
    )
    lane = str(record.get("lane") or "").upper()
    values = {
        "Risk Title": record.get("title"),
        "GRIT Scan date": record.get("run_finished_at"),
        "Mgmt Focus – Risks": "\n".join(enrichment.get("management_focus_risks") or []),
        "Mgmt Focus – Opportunities": "\n".join(enrichment.get("management_focus_opportunities") or []),
        "Adverse Reputational Risk": _yes_no(adverse),
        "Review Status": "Pending",
        "Continue Monitoring": False,
        "Priority Recommendation": score.priority,
        "Risk Score (A)": score.risk,
        "Relevancy Score (B)": score.relevancy,
        "Confidence % (C)": score.confidence,
        "Likelihood (D)": score.likelihood,
        "Impact (E)": score.impact,
        "Signal ID": None,
        "Published Date": _date_text(record.get("published_at")),
        "Source Data": "Sphera" if lane == "SPHERA" else "External Web Crawling",
        "Source name": record.get("publisher"),
        "News URL": record.get("url"),
        "Risk summary": enrichment["risk_summary"],
        "Affected entity": _names(record, {"STE", "Site"}),
        "Affected Customer": _names(record, {"Customer"}),
        "Affected Supplier": _names(record, {"Supplier"}),
        "Affected Competitor": _names(record, {"Org"}),
        "Mapped URS country": _countries(record),
        "Risk location": enrichment.get("risk_location"),
        "Nearest URS entity": None,
        "Nearest URS entity address": None,
        "Distance to nearest URS entity (km)": None,
        "Mapped industry/product": (record.get("link") or {}).get("canonical_lob"),
        "Risk category": risk.get("name"),
        "Proximity risk type": None,
        "Risk priority": _risk_priority(risk),
        "Business impact rationale": enrichment["business_impact_rationale"],
        "Exposure path": enrichment["exposure_path"],
        "Business consequence": enrichment["business_consequence"],
        "Management-care rationale": enrichment["management_care_rationale"],
        "Existing business link": enrichment.get("existing_business_link"),
        "Intelligence value": enrichment["intelligence_value"],
        "Why management should care": enrichment["why_management_should_care"],
        "Recommended action": enrichment["recommended_action"],
        "Thought leadership tag": ", ".join(enrichment.get("thought_leadership_tags") or []),
        "Review status": review_status,
    }
    return {header: values.get(header) for header in HEADERS}


def _adverse_context(pool: Pool, day: date) -> tuple[Any, set[str], set[str]]:
    from grit.core.people import latest_adverse_included, load_people

    people = load_people(today=day)
    signal_ids, urls = latest_adverse_included(pool)
    return people, signal_ids, urls


def handoff_candidate(record: Mapping[str, Any]) -> bool:
    """A daily assessment must expose a register path, an active request or a RED signal."""
    link = record.get("link") or {}
    hits = link.get("reader_hits") or []
    return (
        record.get("rung") in EXPORT_RUNGS
        or bool(record.get("red"))
        or any(hit.get("strong") and hit.get("item_type") == "REQUEST" for hit in hits)
        or (
            record.get("pack") in CHILD_PACKS
            and bool(record.get("condition_ids"))
        )
        or any(hit.get("strong") and hit.get("item_type") in {"PROJECT", "SUPPLIER", "SITE", "ENTITY"} for hit in record.get("exposure") or [])
    )


def handoff_admitted(record: Mapping[str, Any], enrichment: Mapping[str, Any]) -> bool:
    """Admit path-backed rows only when their deterministic and qualitative gates pass."""
    if not handoff_candidate(record):
        return False
    score = _score(enrichment)
    if score.relevancy is not None and score.relevancy < MIN_RELEVANCY_SCORE:
        return False
    hits = (record.get("link") or {}).get("reader_hits") or []
    request = any(hit.get("strong") and hit.get("item_type") == "REQUEST" for hit in hits)
    return request or bool(record.get("red")) or (
        enrichment.get("business_impact_pass") == "Yes"
        and enrichment.get("management_care_pass") == "Yes"
    )


def build_rows(
    pool: Pool,
    records: Sequence[Mapping[str, Any]],
    enrichments: Mapping[str, Mapping[str, Any]],
    day: date,
) -> list[dict[str, Any]]:
    from grit.core.people import is_adverse_signal

    people, adverse_ids, adverse_urls = _adverse_context(pool, day)
    rows = []
    for record in records:
        enrichment = enrichments.get(record["signal_id"])
        if enrichment is None or not handoff_admitted(record, enrichment):
            continue
        adverse = is_adverse_signal(record, people=people, adverse_signal_ids=adverse_ids, adverse_urls=adverse_urls)
        rows.append(target_row(record, enrichment, adverse=adverse))

    def scan_stamp(row: Mapping[str, Any]) -> float:
        try:
            return datetime.fromisoformat(str(row.get("GRIT Scan date") or "")).timestamp()
        except ValueError:
            return 0.0

    return sorted(
        rows,
        key=lambda row: (
            -(row["Priority Recommendation"] or 0),
            row["Review status"] != "Escalation",
            -scan_stamp(row),
            str(row["News URL"] or ""),
        ),
    )


def _validate_workbook(path: Path, expected_rows: int) -> None:
    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        if workbook.sheetnames != [SHEET_NAME]:
            raise SharePointExportError(f"Workbook sheets are not the Group IT contract: {workbook.sheetnames}")
        sheet = workbook[SHEET_NAME]
        headers = tuple(sheet.cell(1, index).value for index in range(1, len(HEADERS) + 1))
        if headers != HEADERS:
            raise SharePointExportError("Workbook headers do not match the 42-column Group IT contract.")
        if sheet.max_row != expected_rows + 1:
            raise SharePointExportError(f"Workbook row count is {sheet.max_row - 1}, expected {expected_rows}.")
        if sheet.max_column != len(HEADERS):
            raise SharePointExportError(f"Workbook column count is {sheet.max_column}, expected {len(HEADERS)}.")
    finally:
        workbook.close()


def write_workbook(path: Path, rows: Sequence[Mapping[str, Any]]) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.stem}.tmp{path.suffix}")
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = SHEET_NAME
    sheet.append(list(HEADERS))
    for row in rows:
        sheet.append([cell_text(row.get(header)) for header in HEADERS])
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = f"A1:AP{max(1, sheet.max_row)}"
    try:
        workbook.save(str(temporary))
        _validate_workbook(temporary, len(rows))
        os.replace(temporary, path)
    finally:
        workbook.close()
        if temporary.exists():
            temporary.unlink()
    return path


def _merged_evidence(records: Sequence[Mapping[str, Any]]) -> tuple[int, str]:
    outlets: list[dict[str, Any]] = []
    publishers: list[str | None] = []
    for record in records:
        publishers.append(record.get("publisher"))
        for item in record.get("outlets") or []:
            if not isinstance(item, Mapping):
                continue
            band = str(item.get("band") or "").upper()
            outlets.append({
                "outlet": item.get("outlet") or item.get("url"),
                "url": item.get("url"),
                "credibilityRating": "HIGH" if band in {"T1", "T2"} else "MEDIUM" if band == "T3" else "LOW",
            })
            publishers.append(item.get("outlet") or item.get("url"))
    count = len(outlet_groups(publishers))
    if outlets:
        level, _reason = evidence_confidence(outlets)
        if level:
            return count, level
    labels = {str(record.get("evidence_confidence") or "").upper() for record in records}
    for label in ("HIGH", "MEDIUM", "LOW"):
        if label in labels:
            return count, label
    return count, ""


def selected_records(pool: Pool, day: date) -> list[dict[str, Any]]:
    grouped: dict[str, list[dict[str, Any]]] = {}
    for pack in PACKS:
        run_id = f"{day.isoformat()}-{pack}-daily"
        run = pool.run(run_id)
        if run is None:
            raise SharePointExportError(f"No {pack} daily run exists for {day.isoformat()}: {run_id}.")
        if run["pack"] != pack or run["kind"] != "DAILY":
            raise SharePointExportError(f"{run_id} is not a {pack} daily run.")
        if run["status"] != "COMPLETE":
            raise SharePointExportError(f"{run_id} is not complete (status: {run['status']}).")
        for record in pool.assessments(run_id, kept_only=True):
            grouped.setdefault(str(record["signal_id"]), []).append({**record, "run_finished_at": run.get("finished_at")})
    ids = list(grouped)
    event_by_signal = {}
    if ids:
        marks = ",".join("?" for _ in ids)
        event_by_signal = {
            row["signal_id"]: row["event_id"]
            for row in pool.rows(
                f"SELECT signal_id, event_id FROM event_members WHERE signal_id IN ({marks})",
                ids,
            )
        }
    by_event: dict[str, list[dict[str, Any]]] = {}
    for signal_id, records in grouped.items():
        key = event_by_signal.get(signal_id) or signal_id
        by_event.setdefault(key, []).extend(records)
    selected: list[dict[str, Any]] = []
    for event_id, records in by_event.items():
        records.sort(key=lambda item: PACK_PRECEDENCE.get(str(item.get("pack")), 9))
        chosen = dict(records[0])
        corroboration, confidence = _merged_evidence(records)
        chosen["event_id"] = event_id
        chosen["member_signal_ids"] = sorted({str(item["signal_id"]) for item in records})
        chosen["corroboration"] = corroboration or int(chosen.get("corroboration") or 0)
        if confidence:
            chosen["evidence_confidence"] = confidence
        chosen["red"] = int(any(bool(item.get("red")) for item in records))
        chosen["tier"] = min(int(item.get("tier") or 9) for item in records)
        harm = {str(item.get("harm_verdict") or "").upper() for item in records}
        if "HIGH_NEGATIVE_IMPACT" in harm:
            chosen["harm_verdict"] = "HIGH_NEGATIVE_IMPACT"
        elif "POTENTIAL_HIGH" in harm:
            chosen["harm_verdict"] = "POTENTIAL_HIGH"
        selected.append(chosen)
    return selected


def _manifest(path: Path, result: Mapping[str, Any], rows: Sequence[Mapping[str, Any]]) -> Path:
    manifest = path.with_suffix(".json")
    content = {
        **dict(result),
        "headers": list(HEADERS),
        "rows": len(rows),
        "prompt_version": PROMPT_VERSION,
        "scoring_version": SCORING_VERSION,
        "upload_path": path.name,
    }
    temporary = manifest.with_name(f".{manifest.stem}.tmp{manifest.suffix}")
    temporary.write_text(json.dumps(content, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(temporary, manifest)
    return manifest


def export_day(
    pool: Pool,
    day: date,
    *,
    client: Any,
    model: str,
    folder: Path | None = None,
) -> dict[str, Any]:
    selected = selected_records(pool, day)
    records = [record for record in selected if handoff_candidate(record)]
    enrichments: dict[str, dict[str, Any]] = {}
    errors: dict[str, list[str]] = {}
    reused = 0
    for record in records:
        enrichment, problems, cached = enrich_record(pool, client, model, record)
        reused += int(cached)
        if enrichment is None:
            errors[record["signal_id"]] = problems
        else:
            enrichments[record["signal_id"]] = enrichment
    if errors:
        count = len(errors)
        detail = "; ".join(f"{signal_id}: {problems[0]}" for signal_id, problems in list(errors.items())[:3])
        raise SharePointExportError(f"{count} signal(s) could not be validated for SharePoint. {detail}")
    rows = build_rows(pool, records, enrichments, day)
    content_hash = canonical_hash({"headers": list(HEADERS), "rows": rows})
    export_id = f"{day.isoformat()}-group-it-sharepoint"
    folder = folder or OUTPUT_DIR / "group-it-sharepoint" / day.isoformat()
    path = folder / f"GIT_GRIT_Pending_Summary_{day.strftime('%Y%m%d')}.xlsx"
    earlier = pool.one("SELECT * FROM sharepoint_exports WHERE export_id = ?", (export_id,))
    reused_file = bool(earlier and earlier["content_hash"] == content_hash and Path(earlier["path"]).is_file())
    if not reused_file:
        write_workbook(path, rows)
    admitted_urls = {str(row.get("News URL") or "") for row in rows}
    signal_ids = [
        member
        for record in records
        if record.get("url") in admitted_urls
        for member in record.get("member_signal_ids") or [record["signal_id"]]
    ]
    run_ids = [f"{day.isoformat()}-{pack}-daily" for pack in PACKS]
    outcome = {
        "status": "DONE",
        "export_id": export_id,
        "packs": list(PACKS),
        "date": day.isoformat(),
        "rows": len(rows),
        "selected": len(selected),
        "candidates": len(records),
        "withheld": len(records) - len(rows),
        "enrichments_reused": reused,
        "file_reused": reused_file,
        "content_hash": content_hash,
        "path": str(path),
        "run_ids": run_ids,
        "signal_ids": signal_ids,
    }
    manifest_path = _manifest(path, outcome, rows)
    outcome["manifest_path"] = str(manifest_path)
    pool.upsert(
        "sharepoint_exports",
        {
            "export_id": export_id,
            "run_id": run_ids[0],
            "pack": "+".join(PACKS),
            "export_date": day.isoformat(),
            "signal_ids_json": signal_ids,
            "path": str(path),
            "content_hash": content_hash,
            "created_at": utc_now(),
        },
        ["export_id"],
    )
    pool.log(
        actor_type="FUNCTION",
        actor="SharePointExport",
        version=f"{PROMPT_VERSION}:{SCORING_VERSION}",
        model=model,
        subject="+".join(PACKS),
        run_id=run_ids[0],
        input_hash=canonical_hash({"runs": run_ids, "signals": signal_ids}),
        output_hash=content_hash,
        status="SUCCEEDED",
        detail=outcome,
    )
    return outcome
