"""Daily provisional topics and append-only situation memory."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any

import pytest

from grit.pool import Pool


def _signature(action: str = "attack", object_name: str = "industrial control system") -> dict[str, Any]:
    return {
        "actor": ["Conti"],
        "action_class": action,
        "action_text": action,
        "location": ["Singapore"],
        "date_window": ["2026-12-01", "2026-12-01"],
        "consequence_class": "operational_disruption",
        "object": [object_name],
        "signature_source": "test",
    }


def _event(event_id: str, title: str) -> dict[str, Any]:
    signal_id = f"SIG-{event_id[-16:]}"
    return {
        "event_id": event_id,
        "elevated": True,
        "lead": {"signal_id": signal_id, "title": title},
        "members": [{"signal_id": signal_id, "title": title, "text": title, "publisher": "reuters.com"}],
        "reports": [{"signal_id": signal_id, "title": title, "text": title, "publisher": "reuters.com"}],
        "signal_ids": [signal_id],
        "signature": _signature(),
        "risks": ["URS-KEY-01"],
        "score": 9,
        "band": "▲",
        "tier": 1,
    }


def test_daily_ledgers_are_append_only(tmp_path: Path) -> None:
    pool = Pool(tmp_path / "memory.sqlite")
    pool.start_run("I", run_date="2026-12-01", pack="urs-tw", kind="INDEX", config={})
    topic = pool.add_daily_topic_resolution(
        run_id="I",
        pack="urs-tw",
        day="2026-12-01",
        topic_key="candidate-cyber-2026-12-01",
        label="Industrial cyber campaigns",
        event_ids=["EVT-a"],
        status="PROVISIONAL",
        confidence=0.9,
        input_hash="topic-hash",
    )
    situation = pool.add_daily_situation_snapshot(
        run_id="I",
        pack="urs-tw",
        entity_id="urs-tw",
        day="2026-12-01",
        risk_theme_id="URS-KEY-01",
        topic_key="candidate-cyber-2026-12-01",
        subject_kind="TOPIC",
        status="CHANGED",
        current_situation="Industrial cyber campaigns remain active.",
        change_from_prior="A new campaign was observed.",
        exposure="The governed records state possible exposure.",
        event_ids=["EVT-a"],
        input_hash="situation-hash",
        prompt_version="test",
    )

    with pytest.raises(Exception, match="append-only"):
        with pool.transaction() as conn:
            conn.execute(
                "UPDATE daily_topic_resolutions SET label = 'changed' WHERE daily_topic_id = ?",
                (topic["daily_topic_id"],),
            )
    with pytest.raises(Exception, match="append-only"):
        with pool.transaction() as conn:
            conn.execute(
                "UPDATE daily_situation_snapshots SET status = 'WITHHELD' WHERE snapshot_id = ?",
                (situation["snapshot_id"],),
            )


def test_daily_topic_resolver_creates_provisional_group(tmp_path: Path) -> None:
    from grit.pipeline.resolve_topics import prior_topics_for_pack, resolve_daily_topic_candidates

    pool = Pool(tmp_path / "topics.sqlite")
    day = date(2026, 12, 1)
    calls: list[str] = []

    def invoke(role: str, task: str, payload: dict[str, Any], validate: Any):
        calls.append(role)
        raw = {
            "topics": [{
                "topic_key": "NEW",
                "label": "Industrial cyber campaigns",
                "event_ids": ["EVT-aaaaaaaaaaaaaaaa", "EVT-bbbbbbbbbbbbbbbb"],
                "basis": "Shared Conti attack mechanism against industrial control systems",
                "common_ste_path": "Possible industrial operations exposure",
                "differences": "Two related campaigns",
                "status_vs_last_week": "NEW",
                "confidence": 0.91,
            }],
            "unassigned": [],
            "theme_candidates": [],
        }
        return validate(raw), 1

    events = [
        _event("EVT-aaaaaaaaaaaaaaaa", "Conti attacks industrial control systems"),
        _event("EVT-bbbbbbbbbbbbbbbb", "Conti probes industrial control systems"),
    ]
    summary = resolve_daily_topic_candidates(
        pool,
        day,
        "urs-tw",
        events,
        invoke=invoke,
        model="test",
    )

    assert calls == ["DailyTopicResolver"]
    assert summary["provisional"] == 1
    assert summary["unassigned"] == 0
    rows = pool.daily_topic_resolutions("urs-tw", day.isoformat())
    assert len(rows) == 1
    assert rows[0]["status"] == "PROVISIONAL"
    assert set(rows[0]["event_ids"]) == {"EVT-aaaaaaaaaaaaaaaa", "EVT-bbbbbbbbbbbbbbbb"}
    retry = resolve_daily_topic_candidates(
        pool,
        day,
        "urs-tw",
        events,
        invoke=invoke,
        model="test",
    )
    assert retry["provisional"] == 1
    assert len(pool.daily_topic_resolutions("urs-tw", day.isoformat())) == 1
    prior = prior_topics_for_pack(pool, pack="urs-tw", before_date="2026-12-02")
    assert prior == [{
        "topic_key": rows[0]["topic_key"],
        "label": "Industrial cyber campaigns",
        "last_event_ids": ["EVT-aaaaaaaaaaaaaaaa", "EVT-bbbbbbbbbbbbbbbb"],
        "last_implication": "Two related campaigns",
        "status_vs_last_week": "CONTINUING",
    }]


def test_daily_topic_invoker_repairs_unassigned_object_shape(tmp_path: Path) -> None:
    from grit.agents.topics import check_daily_topics
    from grit.daily.commands import _daily_topic_invoker

    class _Response:
        def __init__(self, value: dict[str, Any]) -> None:
            self.text = json.dumps(value)

    class _Models:
        def __init__(self) -> None:
            self.calls: list[dict[str, Any]] = []

        def generate_content(self, **kwargs: Any) -> _Response:
            self.calls.append(json.loads(kwargs["contents"]))
            if len(self.calls) == 1:
                return _Response({
                    "topics": [],
                    "unassigned": [{"event_id": "EVT-a"}],
                    "theme_candidates": [],
                })
            return _Response({
                "topics": [],
                "unassigned": ["EVT-a"],
                "theme_candidates": [],
            })

    class _Client:
        def __init__(self) -> None:
            self.models = _Models()

    pool = Pool(tmp_path / "repair.sqlite")
    client = _Client()
    invoke = _daily_topic_invoker(
        pool,
        date(2026, 12, 1),
        "urs",
        client,
        "test",
    )
    checked, call_id = invoke(
        "DailyTopicResolver",
        "resolve-daily-topics",
        {"events": [{"event_id": "EVT-a"}]},
        lambda raw: check_daily_topics(
            raw,
            allowed_ids={"EVT-a"},
            prior_keys=set(),
        ),
    )

    assert checked["unassigned"] == ["EVT-a"]
    assert call_id is None
    assert len(client.models.calls) == 2
    assert "unassigned must be a list of event_id strings" in client.models.calls[1]["violations"][0]
    log = pool.rows(
        "SELECT * FROM execution_log WHERE actor = 'DailyTopicResolver' ORDER BY log_id DESC"
    )[0]
    assert log["status"] == "VALIDATED"
    assert log["detail"]["attempts"] == 2


def test_daily_memory_filters_repeated_lookback_evidence() -> None:
    from grit.daily.index import fresh_daily_events

    event = {
        "event_id": "EVT-gwangju",
        "lead": {"signal_id": "SIG-old", "title": "Gwangju facilities"},
        "members": [
            {"signal_id": "SIG-old", "title": "Gwangju facilities"},
            {"signal_id": "SIG-new", "title": "Gwangju contracts advance"},
        ],
        "reports": [
            {"signal_id": "SIG-old", "title": "Gwangju facilities"},
            {"signal_id": "SIG-new", "title": "Gwangju contracts advance"},
        ],
        "signal_ids": ["SIG-old", "SIG-new"],
    }

    assert fresh_daily_events([event], {"SIG-new"})[0]["signal_ids"] == ["SIG-new"]
    assert fresh_daily_events([event], {"SIG-other"}) == []


def test_situation_contract_rejects_unknown_evidence() -> None:
    from grit.agents.daily_situation import check_daily_situation
    from grit.agents.weekly import ContractError

    with pytest.raises(ContractError, match="UNKNOWN_EVENT"):
        check_daily_situation(
            {
                "status": "CHANGED",
                "current_situation": "Industrial cyber activity remains active.",
                "change_from_prior": "A new campaign was observed.",
                "exposure": "No governed exposure is stated.",
                "uncertainties": ["Will the activity continue?"],
                "indicators": ["New malware reports"],
                "event_ids": ["EVT-other"],
                "signal_ids": [],
            },
            allowed_event_ids={"EVT-known"},
            allowed_signal_ids=set(),
            source_text="Industrial cyber activity remains active.",
            prior=None,
        )


def test_daily_situations_write_changed_then_quiet_day(tmp_path: Path) -> None:
    from grit.daily.situations import resolve_daily_situations
    from grit.pipeline.resolve_topics import ensure_topic_index_run
    from grit.pipeline.weekly import daily_situation_context

    class _Response:
        def __init__(self, text: str) -> None:
            self.text = text

    class _Models:
        def generate_content(self, **_kwargs: Any) -> _Response:
            payload = json.loads(_kwargs["contents"])
            return _Response(json.dumps({
                "status": "CHANGED",
                "current_situation": "Industrial cyber campaigns remain active.",
                "change_from_prior": "A new campaign targeted industrial control systems.",
                "exposure": "No confirmed Artex impact is stated.",
                "uncertainties": ["Whether the campaign continues"],
                "indicators": ["New malware reports"],
                "event_ids": ["EVT-cyber"],
                "signal_ids": [payload["sources"][0]["signal_id"]],
            }))

    class _Client:
        models = _Models()

    pool = Pool(tmp_path / "situations.sqlite")
    day = date(2026, 12, 1)
    daily_run = "D"
    pool.start_run(daily_run, run_date=day.isoformat(), pack="urs-tw", kind="DAILY", config={})
    signal_id = pool.add_signal(
        url="https://example.com/cyber",
        title="New campaign targets industrial control systems",
        text="A cyber campaign targeted industrial control systems.",
        publisher="reuters.com",
        published_at=f"{day.isoformat()}T01:00:00Z",
        lane="TEST",
        content_hash="cyber",
    )
    pool.save_assessment({
        "signal_id": signal_id,
        "run_id": daily_run,
        "pack": "urs-tw",
        "decision": "KEEP",
        "tier": 1,
        "rung": "THEME",
        "condition_ids_json": ["URS-KEY-01"],
        "exposure_json": [{
            "item_type": "ENTITY",
            "item_id": "ENTITY-artex",
            "item_name": "Artex",
            "matched": "Artex",
            "where": "BODY",
            "count": 1,
            "strong": True,
        }],
        "relevance_basis": "Governed cyber theme",
    })
    pool.finish_run(daily_run)
    with pool.transaction() as conn:
        conn.execute(
            "INSERT INTO events (event_id, lead_signal_id, first_date, last_date, members, created_at, updated_at) "
            "VALUES ('EVT-cyber', ?, '2026-12-01', '2026-12-01', 1, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')",
            (signal_id,),
        )
        conn.execute(
            "INSERT INTO event_members (event_id, signal_id, joined_at) VALUES ('EVT-cyber', ?, '2026-12-01T00:00:00Z')",
            (signal_id,),
        )
    ensure_topic_index_run(pool, day, "urs-tw")
    pool.add_daily_topic_resolution(
        run_id=f"{day.isoformat()}-topics-urs-tw",
        pack="urs-tw",
        day=day.isoformat(),
        topic_key="industrial-cyber-2026-12-01",
        label="Industrial cyber campaigns",
        event_ids=["EVT-cyber"],
        signal_ids=[signal_id],
        risk_theme_ids=["URS-KEY-01"],
        status="PROVISIONAL",
        confidence=0.9,
        input_hash="topic-hash",
    )

    changed = resolve_daily_situations(pool, day, "urs-tw", client=_Client(), model="test")
    snapshots = pool.daily_situation_snapshots("urs-tw", day.isoformat(), day.isoformat())
    assert changed["changed"] >= 1
    assert any(row["subject_kind"] == "THEME" for row in snapshots)
    assert any(row.get("entity_id") == "ENTITY-artex" for row in snapshots)
    assert all(row["status"] == "CHANGED" for row in snapshots)

    next_day = date(2026, 12, 2)
    pool.start_run("D2", run_date=next_day.isoformat(), pack="urs-tw", kind="DAILY", config={})
    pool.finish_run("D2")
    ensure_topic_index_run(pool, next_day, "urs-tw")
    pool.add_daily_topic_resolution(
        run_id=f"{next_day.isoformat()}-topics-urs-tw",
        pack="urs-tw",
        day=next_day.isoformat(),
        topic_key="industrial-cyber-2026-12-01",
        label="Industrial cyber campaigns",
        event_ids=["EVT-cyber"],
        signal_ids=[signal_id],
        risk_theme_ids=["URS-KEY-01"],
        status="PROVISIONAL",
        confidence=0.9,
        input_hash="legacy-repeat-topic",
    )
    quiet = resolve_daily_situations(pool, next_day, "urs-tw", client=None, model=None)
    next_rows = pool.daily_situation_snapshots(
        "urs-tw",
        next_day.isoformat(),
        next_day.isoformat(),
    )
    assert quiet["no_material_change"] >= 1
    assert next_rows
    assert all(row["status"] == "NO_MATERIAL_CHANGE" for row in next_rows)
    assert all(row["signal_ids"] == [] for row in next_rows)
    assert all("Industrial cyber campaigns" not in row["current_situation"] for row in next_rows)
    assert all(row["current_situation"].startswith("Unchanged from snapshot ") for row in next_rows)
    assert all(row["uncertainties"] == [] and row["indicators"] == [] for row in next_rows)

    pool.start_run(
        "W",
        run_date=next_day.isoformat(),
        pack="urs-tw",
        kind="READER_SCAN",
        config={"window_days": 7},
    )
    context = daily_situation_context(pool, "W")
    assert {row["day"] for row in context} == {day.isoformat(), next_day.isoformat()}
    assert all(row["signal_ids"] for row in context if row["status"] == "CHANGED")

    incomplete_day = date(2026, 12, 3)
    incomplete = resolve_daily_situations(
        pool,
        incomplete_day,
        "urs-tw",
        client=None,
        model=None,
    )
    assert incomplete["insufficient_evidence"] >= 1
    assert all(
        row["status"] == "INSUFFICIENT_EVIDENCE"
        for row in pool.daily_situation_snapshots(
            "urs-tw",
            incomplete_day.isoformat(),
            incomplete_day.isoformat(),
        )
    )


def test_daily_snapshot_standing_view_hides_superseded_retries(tmp_path: Path) -> None:
    from grit.daily.situations import compact_situation_view

    pool = Pool(tmp_path / "standing.sqlite")
    pool.start_run("I", run_date="2026-12-01", pack="urs", kind="INDEX", config={})
    for status in ("CHANGED", "NO_MATERIAL_CHANGE"):
        pool.add_daily_situation_snapshot(
            run_id="I",
            pack="urs",
            day="2026-12-01",
            entity_id="urs",
            risk_theme_id="URS-KEY-02",
            subject_kind="THEME",
            status=status,
            current_situation="Gwangju agreements remain planned.",
            change_from_prior="No new evidence." if status == "NO_MATERIAL_CHANGE" else "Initial baseline.",
            exposure="No governed exposure is stated.",
            input_hash=f"hash-{status}",
            prompt_version="test",
        )
    history = pool.daily_situation_snapshots("urs", "2026-12-01", "2026-12-01")
    standing = pool.daily_situation_snapshots(
        "urs",
        "2026-12-01",
        "2026-12-01",
        standing_only=True,
    )
    assert len(history) == 2
    assert len(standing) == 1
    assert standing[0]["status"] == "NO_MATERIAL_CHANGE"
    compacted = compact_situation_view(standing[0])
    assert compacted["current_situation"].startswith("Unchanged from ")
    assert compacted["uncertainties"] == []
    assert compacted["indicators"] == []


def test_memory_view_hides_repeated_daily_topic_evidence() -> None:
    from grit.daily.commands import _new_daily_topic_rows

    rows = [
        {
            "daily_topic_id": 1,
            "day": "2026-11-30",
            "topic_key": "unassigned-EVT-gwangju",
            "event_ids": ["EVT-gwangju"],
            "signal_ids": ["SIG-gwangju"],
        },
        {
            "daily_topic_id": 2,
            "day": "2026-12-01",
            "topic_key": "unassigned-EVT-gwangju",
            "event_ids": ["EVT-gwangju"],
            "signal_ids": ["SIG-gwangju"],
        },
    ]
    visible = _new_daily_topic_rows(rows)
    assert len(visible) == 1
    assert visible[0]["day"] == "2026-11-30"
