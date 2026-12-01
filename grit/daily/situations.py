"""Build the append-only daily risk-theme situation ledger."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Mapping, Sequence

from grit.agents.daily_situation import VERSION, draft_daily_situation
from grit.core.canonical import canonical_hash
from grit.core.corrections import retired_in
from grit.ontology.pack import manifests
from grit.pipeline.resolve_topics import ensure_topic_index_run
from grit.pool import Pool

LOOKBACK_DAYS = 14


def compact_situation_view(row: Mapping[str, Any]) -> dict[str, Any]:
    """Compact a quiet-day snapshot without changing the append-only stored record."""
    value = dict(row)
    if value.get("status") != "NO_MATERIAL_CHANGE":
        return value
    prior_id = value.get("prior_snapshot_id")
    reference = f"snapshot {prior_id}" if prior_id else "the prior snapshot"
    return {
        **value,
        "current_situation": f"Unchanged from {reference}.",
        "exposure": f"Unchanged from {reference}.",
        "uncertainties": [],
        "indicators": [],
        "event_ids": [],
        "signal_ids": [],
    }


def _event_evidence(
    pool: Pool,
    pack: str,
    day: date,
    event_ids: Sequence[str],
    signal_ids: Sequence[str] | None = None,
) -> tuple[list[dict[str, Any]], set[str]]:
    ids = list(dict.fromkeys(str(item) for item in event_ids if item))
    if not ids:
        return [], set()
    marks = ",".join("?" for _ in ids)
    allowed_signals = list(dict.fromkeys(str(item) for item in signal_ids if item)) if signal_ids is not None else []
    if signal_ids is not None and not allowed_signals:
        return [], set()
    signal_clause = ""
    params: list[Any] = [*ids, pack, day.isoformat()]
    if signal_ids is not None:
        signal_marks = ",".join("?" for _ in allowed_signals)
        signal_clause = f" AND s.signal_id IN ({signal_marks})"
        params.extend(allowed_signals)
    rows = pool.rows(
        f"""SELECT m.event_id, s.signal_id, s.title, s.text, s.publisher,
                   COALESCE(s.published_at, s.first_seen_at) AS published_at,
                   a.rung, a.relevance_basis, a.condition_ids_json, a.themes_json, a.exposure_json
            FROM event_members m
            JOIN signals s ON s.signal_id = m.signal_id
            JOIN assessments a ON a.signal_id = s.signal_id
            JOIN runs r ON r.run_id = a.run_id
            WHERE m.event_id IN ({marks})
              AND a.pack = ?
              AND a.decision = 'KEEP'
              AND r.kind = 'DAILY'
              AND r.run_date = ?{signal_clause}
            ORDER BY r.run_date, r.run_id, s.signal_id""",
        params,
    )
    sources: list[dict[str, Any]] = []
    themes: set[str] = set()
    seen_signals: set[tuple[str, str]] = set()
    for row in rows:
        event_id = str(row.get("event_id") or "")
        signal_id = str(row.get("signal_id") or "")
        themes.update(str(item) for item in (row.get("condition_ids") or []) if item)
        themes.update(
            str(item.get("theme_id"))
            for item in (row.get("themes") or [])
            if isinstance(item, Mapping) and item.get("strong") and item.get("theme_id")
        )
        marker = (event_id, signal_id)
        if marker in seen_signals:
            continue
        seen_signals.add(marker)
        sources.append(dict(row))
    return sources, themes


def _latest_prior_subjects(pool: Pool, pack: str, day: date) -> dict[tuple[str | None, str, str | None], dict[str, Any]]:
    since = (day - timedelta(days=LOOKBACK_DAYS)).isoformat()
    found: dict[tuple[str | None, str, str | None], dict[str, Any]] = {}
    rows = pool.daily_situation_snapshots(
        pack,
        since,
        day.isoformat(),
        standing_only=True,
    )
    for row in rows:
        if (
            row.get("day") == day.isoformat()
            or row.get("status") not in {"CHANGED", "NO_MATERIAL_CHANGE"}
        ):
            continue
        key = (
            str(row.get("entity_id")) if row.get("entity_id") else None,
            str(row.get("risk_theme_id") or ""),
            str(row.get("topic_key")) if row.get("topic_key") else None,
        )
        found[key] = row
    return found


def _entity_id(pack: str) -> tuple[str | None, str]:
    manifest = manifests().get(pack) or {}
    label = str(manifest.get("label") or pack)
    level = str(manifest.get("level") or "")
    return (pack if level in {"ENTITY", "BA", "FUNCTION"} else None), label


def _matched_entities(evidence: Sequence[Mapping[str, Any]]) -> dict[str, str]:
    found: dict[str, str] = {}
    for row in evidence:
        for hit in row.get("exposure") or []:
            if (
                not isinstance(hit, Mapping)
                or hit.get("item_type") != "ENTITY"
                or not hit.get("strong")
            ):
                continue
            entity_id = str(hit.get("item_id") or "")
            if entity_id:
                found[entity_id] = str(hit.get("item_name") or entity_id)
    return found


def _for_entity(
    evidence: Sequence[Mapping[str, Any]],
    entity_id: str | None,
    base_entity_id: str | None,
) -> list[dict[str, Any]]:
    if entity_id == base_entity_id:
        return list(evidence)
    return [
        row
        for row in evidence
        if any(
            isinstance(hit, Mapping)
            and hit.get("item_type") == "ENTITY"
            and hit.get("strong")
            and hit.get("item_id") == entity_id
            for hit in (row.get("exposure") or [])
        )
    ]


def resolve_daily_situations(
    pool: Pool,
    day: date,
    pack: str,
    *,
    client: Any | None,
    model: str | None,
) -> dict[str, Any]:
    """Write one theme snapshot and supported topic snapshots for a pilot pack."""
    summary = {
        "enabled": 1,
        "pack": pack,
        "changed": 0,
        "no_material_change": 0,
        "insufficient_evidence": 0,
        "withheld": 0,
        "reused": 0,
        "subjects": 0,
    }
    rows = pool.daily_topic_resolutions(pack, day.isoformat())
    prior_rows = pool.daily_topic_resolutions_recent(
        pack,
        (day - timedelta(days=LOOKBACK_DAYS)).isoformat(),
        day.isoformat(),
    )
    prior_signals_by_event: dict[str, set[str]] = {}
    for row in prior_rows:
        for event_id in row.get("event_ids") or []:
            prior_signals_by_event.setdefault(str(event_id), set()).update(
                str(signal_id)
                for signal_id in (row.get("signal_ids") or [])
                if signal_id
            )
    prior_subjects = _latest_prior_subjects(pool, pack, day)
    base_entity_id, entity_label = _entity_id(pack)
    run_id = ensure_topic_index_run(pool, day, pack)
    corrections = pool.corrections(pack)
    daily_runs = pool.rows(
        """SELECT run_id, status FROM runs
           WHERE pack = ? AND run_date = ? AND kind = 'DAILY'""",
        (pack, day.isoformat()),
    )
    scan_complete = any(str(row.get("status") or "") == "COMPLETE" for row in daily_runs)

    grouped: dict[tuple[str, str | None], list[dict[str, Any]]] = {}
    evidence_by_topic: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        topic_key = str(row.get("topic_key") or "")
        event_ids = list(row.get("event_ids") or [])
        current_signals = {
            str(signal_id)
            for signal_id in (row.get("signal_ids") or [])
            if signal_id
        }
        prior_signals = {
            signal_id
            for event_id in event_ids
            for signal_id in prior_signals_by_event.get(str(event_id), set())
        }
        fresh_signals = sorted(current_signals - prior_signals)
        evidence, themes = _event_evidence(
            pool,
            pack,
            day,
            event_ids,
            fresh_signals,
        )
        themes.update(str(item) for item in (row.get("risk_theme_ids") or []) if item)
        evidence_by_topic[topic_key] = evidence
        for theme_id in sorted(themes):
            grouped.setdefault((theme_id, None), []).append(row)
            if row.get("status") != "UNASSIGNED":
                grouped.setdefault((theme_id, topic_key), []).append(row)

    entity_labels: dict[str | None, str] = {base_entity_id: entity_label}
    additional_entities: dict[str, str] = {}
    for evidence in evidence_by_topic.values():
        additional_entities.update(_matched_entities(evidence))
    entity_labels.update(additional_entities)
    active_subjects = {
        (subject_entity_id, theme_id, topic_key)
        for theme_id, topic_key in grouped
        for subject_entity_id in [base_entity_id, *additional_entities]
    } | set(prior_subjects)
    summary["subjects"] = len(active_subjects)
    if not active_subjects:
        return summary

    for subject_entity, theme_id, topic_key in sorted(
        active_subjects,
        key=lambda item: (item[0] or "", item[1], item[2] or ""),
    ):
        prior = prior_subjects.get((subject_entity, theme_id, topic_key))
        subject_rows = grouped.get((theme_id, topic_key), [])
        if topic_key is None:
            subject_rows = grouped.get((theme_id, None), [])
            evidence = [
                item
                for row in subject_rows
                for item in evidence_by_topic.get(str(row.get("topic_key") or ""), [])
            ]
        else:
            evidence = list(evidence_by_topic.get(topic_key, []))
        evidence = list({
            (str(row.get("event_id") or ""), str(row.get("signal_id") or "")): row
            for row in evidence
        }.values())
        evidence = _for_entity(evidence, subject_entity, base_entity_id)
        event_ids = sorted({str(row["event_id"]) for row in evidence if row.get("event_id")})
        signal_ids = sorted({str(row["signal_id"]) for row in evidence if row.get("signal_id")})
        exposure_facts = list(dict.fromkeys(
            f"{row.get('rung')}: {row.get('relevance_basis')}"
            for row in evidence
            if row.get("rung") or row.get("relevance_basis")
        ))
        subject = {
            "pack": pack,
            "entity": entity_labels.get(subject_entity) or str(subject_entity or entity_label),
            "entity_id": subject_entity,
            "risk_theme_id": theme_id,
            "subject_kind": "TOPIC" if topic_key else "THEME",
            "topic_key": topic_key,
            "day": day.isoformat(),
        }
        input_hash = canonical_hash({
            "contract": VERSION,
            "subject": subject,
            "prior_snapshot_id": prior.get("snapshot_id") if prior else None,
            "event_ids": event_ids,
            "signal_ids": signal_ids,
            "sources": [
                {
                    "signal_id": str(row.get("signal_id") or ""),
                    "title": str(row.get("title") or ""),
                    "text": str(row.get("text") or "")[:1500],
                    "relevance_basis": str(row.get("relevance_basis") or ""),
                }
                for row in evidence
            ],
            "exposure_facts": exposure_facts,
            "corrections": corrections,
        })
        cached = pool.daily_situation_snapshot_by_hash(input_hash)
        if cached:
            summary["reused"] += 1
            continue

        if not evidence:
            if not prior:
                continue
            prior_text = " ".join(
                str(prior.get(field) or "")
                for field in ("current_situation", "change_from_prior", "exposure")
            )
            if retired_in(prior_text, corrections):
                pool.add_daily_situation_snapshot(
                    run_id=run_id,
                    pack=pack,
                    day=day.isoformat(),
                    entity_id=subject_entity,
                    risk_theme_id=theme_id,
                    topic_key=topic_key,
                    subject_kind="TOPIC" if topic_key else "THEME",
                    status="INSUFFICIENT_EVIDENCE",
                    current_situation="The prior wording needs a correction before the situation can carry forward.",
                    change_from_prior="The day is inconclusive.",
                    exposure="No new exposure conclusion was admitted.",
                    prior_snapshot_id=prior.get("snapshot_id"),
                    input_hash=input_hash,
                    model="deterministic",
                    prompt_version=VERSION,
                    problems=["PRIOR_SNAPSHOT_USES_RETIRED_PHRASE"],
                )
                summary["insufficient_evidence"] += 1
                continue
            if not scan_complete:
                pool.add_daily_situation_snapshot(
                    run_id=run_id,
                    pack=pack,
                    day=day.isoformat(),
                    entity_id=subject_entity,
                    risk_theme_id=theme_id,
                    topic_key=topic_key,
                    subject_kind="TOPIC" if topic_key else "THEME",
                    status="INSUFFICIENT_EVIDENCE",
                    current_situation="The situation is inconclusive because the daily scan did not complete.",
                    change_from_prior="No validated daily change could be established.",
                    exposure="No new exposure conclusion was admitted.",
                    prior_snapshot_id=prior.get("snapshot_id"),
                    input_hash=input_hash,
                    model="deterministic",
                    prompt_version=VERSION,
                    problems=["DAILY_SCAN_NOT_COMPLETE"],
                )
                summary["insufficient_evidence"] += 1
                continue
            pool.add_daily_situation_snapshot(
                run_id=run_id,
                pack=pack,
                day=day.isoformat(),
                entity_id=subject_entity,
                risk_theme_id=theme_id,
                topic_key=topic_key,
                subject_kind="TOPIC" if topic_key else "THEME",
                status="NO_MATERIAL_CHANGE",
                current_situation=f"Unchanged from snapshot {prior.get('snapshot_id')}.",
                change_from_prior="No material change was found in today's completed scan.",
                exposure=f"Unchanged from snapshot {prior.get('snapshot_id')}.",
                prior_snapshot_id=prior.get("snapshot_id"),
                input_hash=input_hash,
                output_hash=canonical_hash({
                    "status": "NO_MATERIAL_CHANGE",
                    "prior_snapshot_id": prior.get("snapshot_id"),
                }),
                model="deterministic",
                prompt_version=VERSION,
            )
            summary["no_material_change"] += 1
            continue

        if client is None or not model:
            pool.add_daily_situation_snapshot(
                run_id=run_id,
                pack=pack,
                day=day.isoformat(),
                entity_id=subject_entity,
                risk_theme_id=theme_id,
                topic_key=topic_key,
                subject_kind="TOPIC" if topic_key else "THEME",
                status="INSUFFICIENT_EVIDENCE",
                current_situation="The situation could not be written because the daily model was unavailable.",
                change_from_prior="The day is inconclusive.",
                exposure="No new exposure conclusion was admitted.",
                event_ids=event_ids,
                signal_ids=signal_ids,
                prior_snapshot_id=prior.get("snapshot_id") if prior else None,
                input_hash=input_hash,
                model=model,
                prompt_version=VERSION,
                problems=["DAILY_MODEL_UNAVAILABLE"],
            )
            summary["insufficient_evidence"] += 1
            continue

        draft, call = draft_daily_situation(
            client,
            model,
            subject=subject,
            prior=prior,
            sources=evidence,
            exposure_facts=exposure_facts,
            corrections=corrections,
        )
        pool.log(actor_type="AGENT", run_id=run_id, **call.as_record())
        if draft.get("status") == "WITHHELD":
            pool.add_daily_situation_snapshot(
                run_id=run_id,
                pack=pack,
                day=day.isoformat(),
                entity_id=subject_entity,
                risk_theme_id=theme_id,
                topic_key=topic_key,
                subject_kind="TOPIC" if topic_key else "THEME",
                status="WITHHELD",
                current_situation="",
                change_from_prior="The daily situation draft did not pass its evidence checks.",
                exposure="",
                event_ids=event_ids,
                signal_ids=signal_ids,
                prior_snapshot_id=prior.get("snapshot_id") if prior else None,
                input_hash=input_hash,
                model=model,
                prompt_version=VERSION,
                problems=list(draft.get("violations") or []),
            )
            summary["withheld"] += 1
            continue

        quiet = draft["status"] == "NO_MATERIAL_CHANGE" and prior is not None
        stored = pool.add_daily_situation_snapshot(
            run_id=run_id,
            pack=pack,
            day=day.isoformat(),
            entity_id=subject_entity,
            risk_theme_id=theme_id,
            topic_key=topic_key,
            subject_kind="TOPIC" if topic_key else "THEME",
            status=str(draft["status"]),
            current_situation=(
                f"Unchanged from snapshot {prior.get('snapshot_id')}."
                if quiet else str(draft["current_situation"])
            ),
            change_from_prior=str(draft["change_from_prior"]),
            exposure=(
                f"Unchanged from snapshot {prior.get('snapshot_id')}."
                if quiet else str(draft["exposure"])
            ),
            uncertainties=[] if quiet else list(draft.get("uncertainties") or []),
            indicators=[] if quiet else list(draft.get("indicators") or []),
            event_ids=event_ids,
            signal_ids=signal_ids,
            prior_snapshot_id=prior.get("snapshot_id") if prior else None,
            input_hash=input_hash,
            output_hash=canonical_hash(draft),
            model=model,
            prompt_version=VERSION,
        )
        summary["changed" if stored["status"] == "CHANGED" else "no_material_change"] += 1

    pool.log(actor_type="FUNCTION", actor="DailySituationMemory", run_id=run_id, status="SUCCEEDED", detail=summary)
    return summary
