"""The nightly index job (spec 42). Each step is deterministic and safe to repeat.

| Step | What it does |
|---|---|
| Full text | Adds new signals to the FTS5 index. |
| Events | Joins each newly kept identity-eligible signal to an event when it matches the event **anchor** (lead + ≤2 medoids): same title, or cosine 0.90 or more with an anchor member within 8 days. Internal / approved evidence never joins. Otherwise it starts an event. Lead changes are logged. |
| Relations | Cheap nightly Event Relation resolve (auto-SAME + input_hash reuse); weekly with `--event-relations` reuses these rows. |
| Topics | Attach signature matches to canonical `topic_key`s. A feature-gated pilot may create provisional daily candidates. |
| Digests | Per pack and day, from the runs dated that day: newly kept tier 1 and 2 events, RED patterns and drafts, moved standing items, and watchpoint updates. |
| Retention | After 90 days, a page that no run kept keeps its title and the first 500 characters of its text. Kept pages and all vectors stay whole. |
"""

from __future__ import annotations

import json
import re
from datetime import date, timedelta
from typing import Any, Mapping, Sequence

from grit.copilot.search import SAME_STORY, SAME_STORY_DAYS, ensure_fts
from grit.pool import Pool, utc_now

RETENTION_DAYS = 90
RETAINED_CHARS = 500
DIGEST_EVENTS = 25


def fresh_daily_events(
    events: Sequence[Mapping[str, Any]],
    new_signal_ids: set[str],
) -> list[dict[str, Any]]:
    """Compact event views to pages first kept in this day's daily run."""
    found: list[dict[str, Any]] = []
    for event in events:
        if not event.get("members") or not event.get("event_id"):
            continue
        fresh_members = [
            dict(member)
            for member in event.get("members") or []
            if isinstance(member, Mapping) and str(member.get("signal_id") or "") in new_signal_ids
        ]
        if not fresh_members:
            continue
        fresh_reports = [
            dict(report)
            for report in event.get("reports") or []
            if isinstance(report, Mapping) and str(report.get("signal_id") or "") in new_signal_ids
        ] or list(fresh_members)
        view = dict(event)
        view["members"] = fresh_members
        view["reports"] = fresh_reports
        view["signal_ids"] = [
            str(member.get("signal_id") or "")
            for member in fresh_members
            if member.get("signal_id")
        ]
        lead = dict(event.get("lead") or {}) if isinstance(event.get("lead"), Mapping) else {}
        if str(lead.get("signal_id") or "") not in new_signal_ids:
            lead = dict(fresh_reports[0])
        view["lead"] = lead
        found.append(view)
    return found


def _day(text: Any) -> date | None:
    try:
        return date.fromisoformat(str(text)[:10])
    except ValueError:
        return None


def _title_key(title: str | None) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (title or "").casefold()).strip()


def _near_misses(row: Mapping[str, Any], nearby: Sequence[Mapping[str, Any]],
                 vectors: Mapping[str, Any], high: float = SAME_STORY) -> list[dict[str, Any]]:
    """Candidate soft near-misses for instrumentation: cosine in [0.82, high) with ≥1 shared distinctive term or
    identifier. Not applied — cluster_events still only joins at high or by title."""
    from grit.core.headlines import distinctive_terms, identifiers, is_near_miss

    signal_id = row["signal_id"]
    if signal_id not in vectors:
        return []
    mine = vectors[signal_id]
    own_terms = distinctive_terms(str(row.get("title") or ""))
    own_ids = identifiers(str(row.get("title") or ""))
    found: list[dict[str, Any]] = []
    for member in nearby:
        other_id = member["signal_id"]
        if other_id not in vectors or other_id == signal_id:
            continue
        cosine = float(mine @ vectors[other_id])
        shared_terms = len(own_terms & distinctive_terms(str(member.get("title") or "")))
        shared_ids = len(own_ids & identifiers(str(member.get("title") or "")))
        if is_near_miss(cosine, shared_terms=shared_terms, shared_identifiers=shared_ids, high=high):
            found.append({
                "left_signal_id": signal_id, "right_signal_id": other_id, "event_id": member.get("event_id"),
                "cosine": round(cosine, 4), "shared_terms": shared_terms, "shared_identifiers": shared_ids,
            })
    found.sort(key=lambda item: (-item["cosine"], item["right_signal_id"]))
    return found


def cluster_events(pool: Pool) -> dict[str, int]:
    """Assign every kept signal that has no event yet. Internal / approved evidence never enters event_members."""
    import numpy as np

    from grit.core.identity import anchor_members, is_identity_eligible, matches_anchor
    from grit.retrieval.embedder import DEFAULT_DIMENSIONS, DEFAULT_MODEL

    todo = pool.rows(
        """SELECT s.signal_id, s.title, s.url, s.lane, COALESCE(s.published_at, s.first_seen_at) AS day, MIN(COALESCE(a.tier, 9)) AS tier
           FROM signals s JOIN assessments a ON a.signal_id = s.signal_id AND a.decision = 'KEEP'
           WHERE s.signal_id NOT IN (SELECT signal_id FROM event_members)
           GROUP BY s.signal_id ORDER BY day, s.signal_id"""
    )
    todo = [row for row in todo if is_identity_eligible(row)]
    if not todo:
        return {"joined": 0, "new": 0, "near_misses": 0}
    members = pool.rows(
        """SELECT m.signal_id, m.event_id, s.title, COALESCE(s.published_at, s.first_seen_at) AS day FROM event_members m JOIN signals s ON s.signal_id = m.signal_id"""
    )
    events = {row["event_id"]: row for row in pool.rows("SELECT * FROM events")}
    lead_tier = {row["signal_id"]: row["tier"] for row in pool.rows(
        "SELECT a.signal_id, MIN(COALESCE(a.tier, 9)) AS tier FROM assessments a WHERE a.signal_id IN (SELECT lead_signal_id FROM events) GROUP BY a.signal_id")}
    ids = [row["signal_id"] for row in todo] + [row["signal_id"] for row in members]
    vectors = {key: np.asarray(value, dtype=np.float32) for key, value in pool.vectors(ids, model=DEFAULT_MODEL, task="RETRIEVAL_DOCUMENT", dimensions=DEFAULT_DIMENSIONS).items()}
    by_event_members: dict[str, list[dict[str, Any]]] = {}
    by_day: dict[int, list[dict[str, Any]]] = {}
    by_title: dict[str, list[dict[str, Any]]] = {}

    def remember(member: dict[str, Any]) -> None:
        when = _day(member["day"])
        by_day.setdefault(when.toordinal() if when else -1, []).append(member)
        by_title.setdefault(_title_key(member["title"]), []).append(member)
        by_event_members.setdefault(member["event_id"], []).append(member)

    def event_view(event_id: str) -> dict[str, Any]:
        event = events[event_id]
        group = list(by_event_members.get(event_id) or [])
        lead_id = event.get("lead_signal_id")
        lead = next((row for row in group if row["signal_id"] == lead_id), group[0] if group else {"signal_id": lead_id, "title": ""})
        return {"event_id": event_id, "lead": lead, "members": group}

    def anchor_ok(candidate: Mapping[str, Any], event_id: str) -> bool:
        view = event_view(event_id)
        if not view["members"]:
            return True
        return matches_anchor(candidate, view, vectors=vectors, min_terms=2)

    for member in members:
        remember(dict(member))
    joined = new = 0
    near_misses: list[dict[str, Any]] = []
    lead_changes: list[dict[str, Any]] = []
    now = utc_now()
    with pool.transaction() as conn:
        for row in todo:
            day = _day(row["day"])
            key = _title_key(row["title"])
            target = None
            for member in reversed(by_title.get(key, []) if key else []):
                other = _day(member["day"])
                if day is None or other is None or abs((day - other).days) <= SAME_STORY_DAYS:
                    # Exact title match still requires an anchor hit (anti-chaining).
                    if anchor_ok(row, member["event_id"]):
                        target = member["event_id"]
                        break
            nearby: list[dict[str, Any]] = []
            if day is not None and row["signal_id"] in vectors:
                nearby = [member for offset in range(-SAME_STORY_DAYS, SAME_STORY_DAYS + 1)
                          for member in by_day.get(day.toordinal() + offset, [])]
            if target is None and nearby:
                # P0.3: cosine join only against anchor members of each candidate event.
                best = (0.0, None)
                for member in nearby:
                    if member["signal_id"] not in vectors:
                        continue
                    view = event_view(member["event_id"])
                    anchor_ids = {item["signal_id"] for item in anchor_members(view, vectors=vectors)}
                    if member["signal_id"] not in anchor_ids:
                        continue
                    score = float(vectors[row["signal_id"]] @ vectors[member["signal_id"]])
                    if score > best[0]:
                        best = (score, member["event_id"])
                if best[0] >= SAME_STORY and best[1] is not None:
                    target = best[1]
            if target is None and nearby:
                near_misses.extend(_near_misses(row, nearby, vectors))
            text_day = day.isoformat() if day else None
            if target is None:
                target = f"EVT-{row['signal_id'][4:]}"
                conn.execute("INSERT INTO events (event_id, lead_signal_id, first_date, last_date, members, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)",
                             (target, row["signal_id"], text_day, text_day, now, now))
                events[target] = {"event_id": target, "lead_signal_id": row["signal_id"], "first_date": text_day, "last_date": text_day, "members": 1}
                lead_tier[row["signal_id"]] = row["tier"]
                new += 1
            else:
                event = events[target]
                first = min(filter(None, [event.get("first_date"), text_day]), default=None)
                last = max(filter(None, [event.get("last_date"), text_day]), default=None)
                lead = event["lead_signal_id"]
                prior_lead = lead
                if row["tier"] < lead_tier.get(lead, 9):
                    lead = row["signal_id"]
                    lead_tier[lead] = row["tier"]
                conn.execute("UPDATE events SET lead_signal_id = ?, first_date = ?, last_date = ?, members = members + 1, updated_at = ? WHERE event_id = ?",
                             (lead, first, last, now, target))
                event.update({"lead_signal_id": lead, "first_date": first, "last_date": last, "members": int(event.get("members") or 1) + 1})
                if lead != prior_lead:
                    lead_changes.append({"event_id": target, "from": prior_lead, "to": lead})
                joined += 1
            conn.execute("INSERT INTO event_members (signal_id, event_id, joined_at) VALUES (?, ?, ?)", (row["signal_id"], target, now))
            remember({"signal_id": row["signal_id"], "event_id": target, "title": row["title"], "day": row["day"]})
    if near_misses:
        pool.log(actor_type="FUNCTION", actor="EventNearMiss", status="SUCCEEDED",
                 detail={"count": len(near_misses), "candidates": near_misses[:50]})
    if lead_changes:
        pool.log(actor_type="FUNCTION", actor="EventLeadChange", status="SUCCEEDED",
                 detail={"count": len(lead_changes), "changes": lead_changes[:50]})
    return {"joined": joined, "new": new, "near_misses": len(near_misses)}


def build_digest(pool: Pool, pack: str, day: date) -> dict[str, Any]:
    """What was new for a pack on a day: pages kept by that day's runs (the daily run, and any weekly or monthly run dated
    that day) that no earlier run of the pack kept, and the standing items and watchpoints those runs moved."""
    text_day = day.isoformat()
    runs = pool.rows("SELECT run_id, kind FROM runs WHERE pack = ? AND run_date = ? AND status = 'COMPLETE'", (pack, text_day))
    run_ids = [row["run_id"] for row in runs]
    rows: list[dict[str, Any]] = []
    if run_ids:
        marks = ", ".join("?" for _ in run_ids)
        rows = pool.rows(
            f"""SELECT a.signal_id, MIN(COALESCE(a.tier, 9)) AS tier, a.rung, MAX(a.red) AS red, a.condition_ids_json, s.title, s.text, s.publisher, s.published_at, m.event_id
                FROM assessments a JOIN signals s ON s.signal_id = a.signal_id LEFT JOIN event_members m ON m.signal_id = a.signal_id
                WHERE a.run_id IN ({marks}) AND a.decision = 'KEEP'
                AND NOT EXISTS (SELECT 1 FROM assessments b JOIN runs q ON q.run_id = b.run_id
                                WHERE b.signal_id = a.signal_id AND b.pack = ? AND b.decision = 'KEEP' AND q.run_date < ?)
                GROUP BY a.signal_id ORDER BY tier, red DESC, s.published_at DESC""",
            (*run_ids, pack, text_day),
        )
    from grit.core.routing import match_request

    requests = pool.management_requests(active_only=True, as_of=day)
    events: dict[str, dict[str, Any]] = {}
    for row in rows:
        key = row.get("event_id") or row["signal_id"]
        request = match_request({**row, "pack": pack}, requests, [pack])
        held = events.get(key)
        if held is None:
            events[key] = {"signal_id": row["signal_id"], "title": row["title"], "outlet": row["publisher"], "published": (row["published_at"] or "")[:10] or None,
                           "tier": row["tier"], "rung": row["rung"], "red": bool(row["red"]), "standing_items": row.get("condition_ids") or [], "outlets": {row["publisher"]},
                           "request": request[0] if request else None}
        else:
            held["outlets"].add(row["publisher"])
            held["red"] = held["red"] or bool(row["red"])
            held["request"] = held["request"] or (request[0] if request else None)
    # A management request makes its matches P1 for its readers, so they are new whatever their tier.
    chosen = [item for item in events.values() if (item["tier"] or 9) <= 2 or item["request"] or item["red"]]
    chosen.sort(key=lambda item: (not item["red"], not item["request"], item["tier"] or 9))
    top = [dict(item, outlets=len({outlet for outlet in item["outlets"] if outlet})) for item in chosen][:DIGEST_EVENTS]
    moved, watch = [], []
    for run in [row for row in runs if row["kind"] != "DAILY"]:
        moved += [{"run_id": run["run_id"], "condition_id": row["condition_id"], "name": row["condition_name"], "trend": row["trend_label"]}
                  for row in pool.conditions(run["run_id"]) if row.get("movement") in {"ESCALATING", "EASING"} and row["status"] == "VALIDATED"]
        watch += [{"run_id": run["run_id"], "watchpoint_id": row["watchpoint_id"], "note": row["note"]} for row in pool.watchpoint_updates(run["run_id"])]
    red = [dict(row) for run_id in run_ids for row in pool.rows("SELECT alert_id, signal_id, status FROM alerts WHERE run_id = ?", (run_id,))]
    return {
        "pack": pack, "day": text_day, "runs": run_ids, "kept_new": len(rows), "events_new": len(events), "tier_1_2_events": top,
        "request_events": sum(1 for item in top if item["request"]),
        "red_patterns": sum(1 for item in events.values() if item["red"]), "red_drafts": red, "moved": moved, "watchpoint_updates": watch,
    }


def write_digests(pool: Pool, day: date, packs: list[str] | None = None) -> dict[str, int]:
    from grit.copilot.scope import pack_labels

    out = {}
    for pack in packs or sorted(pack_labels()):
        digest = build_digest(pool, pack, day)
        pool.upsert("digests", {"pack": pack, "day": day.isoformat(), "digest_json": digest, "created_at": utc_now()}, ["pack", "day"])
        out[pack] = len(digest["tier_1_2_events"])
    return out


def retain(pool: Pool, day: date, *, days: int = RETENTION_DAYS) -> int:
    """Cut the stored text of pages that no run kept and that are older than the retention period."""
    cutoff = (day - timedelta(days=days)).isoformat()
    rows = pool.rows(
        """SELECT signal_id, title, text FROM signals s WHERE substr(s.first_seen_at, 1, 10) < ? AND length(s.text) > ?
           AND NOT EXISTS (SELECT 1 FROM assessments a WHERE a.signal_id = s.signal_id AND a.decision = 'KEEP')""",
        (cutoff, RETAINED_CHARS),
    )
    if not rows:
        return 0
    ensure_fts(pool)
    with pool.transaction() as conn:
        for row in rows:
            short = row["text"][:RETAINED_CHARS]
            conn.execute("UPDATE signals SET text = ? WHERE signal_id = ?", (short, row["signal_id"]))
            conn.execute("DELETE FROM signal_fts WHERE signal_id = ?", (row["signal_id"],))
            conn.execute("INSERT INTO signal_fts (signal_id, title, text) VALUES (?, ?, ?)", (row["signal_id"], row["title"], short))
    return len(rows)


DIGEST_DAYS = 3  # a weekly or monthly run that finishes after the night's index still reaches its day's digest the next night
# How far back nightly relation resolve looks for kept signals (matches SAME_STORY window).
RELATION_LOOKBACK_DAYS = SAME_STORY_DAYS


def index_run_id(day: date) -> str:
    """Synthetic run id for nightly relation persistence (FK target for event_relations)."""
    return f"{day.isoformat()}-index"


def ensure_index_run(pool: Pool, day: date) -> str:
    """Create or reuse the day's INDEX run with event_relations enabled for ledger writes."""
    run_id = index_run_id(day)
    existing = pool.run(run_id)
    if existing is None:
        pool.start_run(
            run_id, run_date=day.isoformat(), pack="_index", kind="INDEX",
            config={"lane": "nightly-index", "event_relations": 1},
        )
        pool.finish_run(run_id)
    elif not ((existing.get("config") or {}).get("event_relations")):
        pool.update_run_config(run_id, event_relations=1)
    return run_id


def resolve_nightly_relations(pool: Pool, day: date) -> dict[str, int]:
    """P2: after cluster_events, candidate+resolve for recent kept signals (auto-SAME + input_hash reuse).

    No LLM by default (cheap nightly path). Weekly with --event-relations reuses these rows by hash.
    """
    from grit.pipeline.resolve_relations import resolve_and_persist

    run_id = ensure_index_run(pool, day)
    since = (day - timedelta(days=RELATION_LOOKBACK_DAYS)).isoformat()
    rows = pool.rows(
        """SELECT s.signal_id, s.title, s.text, s.publisher,
                  COALESCE(s.published_at, s.first_seen_at) AS published_at,
                  MIN(COALESCE(a.tier, 9)) AS tier, MAX(COALESCE(a.red, 0)) AS red
           FROM signals s
           JOIN assessments a ON a.signal_id = s.signal_id AND a.decision = 'KEEP'
           WHERE substr(COALESCE(s.published_at, s.first_seen_at), 1, 10) >= ?
           GROUP BY s.signal_id
           ORDER BY published_at, s.signal_id""",
        (since,),
    )
    if len(rows) < 2:
        summary = {
            "enabled": 1, "candidates": 0, "llm": 0, "auto_same": 0,
            "reused": 0, "validated": 0, "critic": 0, "rejected": 0, "signals": len(rows),
        }
        pool.log(actor_type="FUNCTION", actor="NightlyEventRelations", run_id=run_id, status="SUCCEEDED", detail=summary)
        return summary
    sources = {
        row["signal_id"]: {
            "signal_id": row["signal_id"], "title": row["title"], "text": row["text"],
            "publisher": row.get("publisher"), "published_at": row.get("published_at"),
            "tier": row["tier"], "red": bool(row["red"]),
        }
        for row in rows
    }
    ids = list(sources)
    marks = ",".join("?" for _ in ids)
    clusters = {
        row["signal_id"]: row["event_id"]
        for row in pool.rows(f"SELECT signal_id, event_id FROM event_members WHERE signal_id IN ({marks})", ids)
    }
    prior = pool.event_relations_for_signals(ids, validated_only=True, labels=("SAME", "UPDATE"))
    summary = resolve_and_persist(
        pool, run_id=run_id, sources=sources, clusters=clusters, prior_relations=prior, invoke=None, model="nightly-auto",
    )
    summary["signals"] = len(sources)
    pool.log(actor_type="FUNCTION", actor="NightlyEventRelations", run_id=run_id, status="SUCCEEDED", detail=summary)
    return summary


def resolve_nightly_topics(
    pool: Pool,
    day: date,
    *,
    memory_packs: Sequence[str] = (),
    invoke: Any | None = None,
    model: str | None = None,
) -> dict[str, Any]:
    """Reuse canonical topics for all packs and resolve provisional daily topics for the pilot."""
    from grit.pipeline.events import event_register
    from grit.pipeline.resolve_topics import resolve_daily_topic_candidates, resolve_nightly_topic_reuse

    summary = resolve_nightly_topic_reuse(pool, day)
    details: list[dict[str, Any]] = []
    for pack in dict.fromkeys(str(item) for item in memory_packs if item):
        new_signal_ids = {
            str(row["signal_id"])
            for row in pool.rows(
                """SELECT DISTINCT a.signal_id
                   FROM assessments a
                   JOIN runs r ON r.run_id = a.run_id
                   WHERE a.pack = ? AND a.decision = 'KEEP'
                     AND r.kind = 'DAILY' AND r.run_date = ?
                     AND NOT EXISTS (
                         SELECT 1
                         FROM assessments earlier
                         JOIN runs prior ON prior.run_id = earlier.run_id
                         WHERE earlier.signal_id = a.signal_id
                           AND earlier.pack = ?
                           AND earlier.decision = 'KEEP'
                         AND prior.kind = 'DAILY'
                           AND prior.run_date < ?
                     )""",
                (pack, day.isoformat(), pack, day.isoformat()),
            )
        }
        events_by_id: dict[str, dict[str, Any]] = {}
        runs = pool.rows(
            """SELECT run_id FROM runs
               WHERE pack = ? AND run_date = ? AND kind = 'DAILY' AND status = 'COMPLETE'
               ORDER BY run_id""",
            (pack, day.isoformat()),
        )
        for run in runs:
            for event_view in fresh_daily_events(
                event_register(pool, str(run["run_id"])),
                new_signal_ids,
            ):
                event_id = str(event_view["event_id"])
                existing = events_by_id.get(event_id)
                if existing:
                    event_view["members"] = list({
                        str(row.get("signal_id") or ""): row
                        for row in [*(existing.get("members") or []), *(event_view.get("members") or [])]
                    }.values())
                    event_view["reports"] = list({
                        str(row.get("signal_id") or ""): row
                        for row in [*(existing.get("reports") or []), *(event_view.get("reports") or [])]
                    }.values())
                    event_view["signal_ids"] = list(dict.fromkeys([
                        *(existing.get("signal_ids") or []),
                        *(event_view.get("signal_ids") or []),
                    ]))
                events_by_id[event_id] = event_view
        detail = resolve_daily_topic_candidates(
            pool,
            day,
            pack,
            list(events_by_id.values()),
            invoke=invoke,
            model=model,
        )
        details.append(detail)
    if details:
        summary = {
            **summary,
            "daily_candidates": sum(int(row.get("provisional") or 0) for row in details),
            "daily_unassigned": sum(int(row.get("unassigned") or 0) for row in details),
            "daily_critic": sum(int(row.get("critic") or 0) for row in details),
            "daily_details": details,
        }
    return summary


def nightly(
    pool: Pool,
    day: date,
    *,
    packs: list[str] | None = None,
    memory_packs: Sequence[str] = (),
    client: Any | None = None,
    model: str | None = None,
    topic_invoke: Any | None = None,
) -> dict[str, Any]:
    events = cluster_events(pool)
    relations = resolve_nightly_relations(pool, day)
    topics = resolve_nightly_topics(
        pool,
        day,
        memory_packs=memory_packs,
        invoke=topic_invoke,
        model=model,
    )
    for back in range(DIGEST_DAYS - 1, 0, -1):
        write_digests(pool, day - timedelta(days=back), packs)
    situations: dict[str, Any] | None = None
    if memory_packs:
        from grit.daily.situations import resolve_daily_situations

        situations = {
            pack: resolve_daily_situations(pool, day, pack, client=client, model=model)
            for pack in dict.fromkeys(str(item) for item in memory_packs if item)
        }
    result: dict[str, Any] = {
        "fts_added": ensure_fts(pool), "events": events, "relations": relations, "topics": topics,
        "digests": write_digests(pool, day, packs), "retained": retain(pool, day),
    }
    if situations is not None:
        result["situations"] = situations
    pool.log(actor_type="FUNCTION", actor="NightlyIndex", status="SUCCEEDED", detail={"day": day.isoformat(), **result})
    return result


def digests(pool: Pool, packs: list[str], since: date, until: date | None = None) -> list[dict[str, Any]]:
    marks = ", ".join("?" for _ in packs)
    params: list[Any] = [*packs, since.isoformat()]
    where = ""
    if until:
        where = " AND day <= ?"
        params.append(until.isoformat())
    return [json.loads(row["digest_json"]) if isinstance(row.get("digest_json"), str) else row["digest"]
            for row in pool.rows(f"SELECT * FROM digests WHERE pack IN ({marks}) AND day >= ?{where} ORDER BY day DESC, pack", params)]
