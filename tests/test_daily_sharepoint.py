"""Combined Group IT SharePoint workbook contract."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import pytest
from openpyxl import load_workbook

from grit.daily import sharepoint
from grit.pool import Pool

DAY = date(2026, 11, 30)
PAGE = (
    "Floods closed the Singapore depot on Monday. The operator said 40 buses were moved "
    "to a second site while crews pumped water out."
)
GOOD = {
    "likelihood_raw": 4,
    "likelihood_justification": "The source describes an active closure and a repeated operational hazard in the region.",
    "impact_raw": 3,
    "impact_justification": "The source describes service interruption, asset recovery work and operational displacement.",
    "risk_summary": "Flooding closed the Singapore depot and required buses to move to a second site.",
    "risk_location": "Singapore",
    "business_impact_pass": "Yes",
    "business_impact_rationale": "The reported depot closure could affect service continuity.",
    "exposure_path": "Flooding could interrupt depot operations and public transport service.",
    "business_consequence": "The closure could delay service and require extra recovery work.",
    "management_care_pass": "Yes",
    "management_care_rationale": "Management may need to consider operational resilience and continuity.",
    "existing_business_link": "Urban Solutions operates mobility systems and services.",
    "intelligence_value": "The event provides an early warning for transport disruption risk.",
    "why_management_should_care": "The event could inform continuity planning for mobility operations.",
    "recommended_action": "Consider monitoring flood exposure and checking depot recovery plans.",
    "thought_leadership_tags": ["Flood resilience", "Mobility continuity"],
    "management_focus_risks": [],
    "management_focus_opportunities": [],
    "supporting_quotes": [
        "The operator said 40 buses were moved to a second site while crews pumped water out."
    ],
}


class FakeGemini:
    def __init__(self, replies):
        self.replies = list(replies)
        self.models = self
        self.calls = 0

    def generate_content(self, **_kwargs):
        self.calls += 1
        reply = self.replies.pop(0) if self.replies else GOOD
        return type("Response", (), {"text": json.dumps(reply)})()


def _record() -> dict:
    return {
        "signal_id": "SIG-test",
        "run_id": "2026-11-30-urs-daily",
        "pack": "urs",
        "decision": "KEEP",
        "title": "Floods close mobility depot",
        "text": PAGE,
        "publisher": "straitstimes.com",
        "published_at": "2026-11-30T04:30:00Z",
        "run_finished_at": "2026-11-30T06:00:00Z",
        "url": "https://example.com/flood",
        "lane": "FEED",
        "tier": 2,
        "red": 0,
        "risk_level": "HIGH",
        "trend": "NO_MATERIAL_CHANGE",
        "corroboration": 2,
        "evidence_confidence": "HIGH",
        "harm_verdict": "POTENTIAL_HIGH",
        "rung": "PERIMETER",
        "relevance_basis": "URS Smart Mobility link.",
        "link": {
            "canonical_lob": "Mobility Rail",
            "involves": [
                {"cls": "STE", "name": "URS Mobility Pte. Ltd.", "strong": True},
                {"cls": "Customer", "name": "Land Transport Authority", "strong": True},
                {"cls": "Supplier", "name": "Acme Signals", "strong": True},
                {"cls": "Org", "name": "Competitor Rail", "strong": True},
                {"cls": "Place", "name": "Singapore", "strong": True},
            ],
            "reasons": ["PERIMETER: matched mobility and Singapore."],
        },
        "risk_cascade": [
            {"level": "BA", "risk_id": "URS-KEY-03", "name": "Escalating project costs", "tier": "KEY"}
        ],
        "condition_ids": [],
        "exposure": [],
        "priority": {"big": True},
        "outlets": [],
    }


def _start_runs(pool: Pool) -> None:
    for pack in sharepoint.PACKS:
        run_id = f"{DAY.isoformat()}-{pack}-daily"
        pool.start_run(run_id, run_date=DAY.isoformat(), pack=pack, kind="DAILY")
        pool.finish_run(run_id)


def _seed(pool: Pool) -> dict:
    record = _record()
    _start_runs(pool)
    signal_id = pool.add_signal(
        url=record["url"],
        title=record["title"],
        text=record["text"],
        publisher=record["publisher"],
        published_at=record["published_at"],
        lane=record["lane"],
        content_hash="content-hash",
    )
    pool.save_assessment(
        {
            "signal_id": signal_id,
            "run_id": record["run_id"],
            "pack": "urs",
            "decision": "KEEP",
            "tier": record["tier"],
            "red": record["red"],
            "risk_level": record["risk_level"],
            "trend": record["trend"],
            "corroboration": record["corroboration"],
            "evidence_confidence": record["evidence_confidence"],
            "harm_verdict": record["harm_verdict"],
            "rung": record["rung"],
            "relevance_basis": record["relevance_basis"],
            "link_json": record["link"],
            "risk_cascade_json": record["risk_cascade"],
            "condition_ids_json": [],
            "exposure_json": [],
            "priority_json": record["priority"],
        }
    )
    return record | {"signal_id": signal_id}


def _enriched(record: dict | None = None) -> dict:
    result, problems = sharepoint.validate_enrichment(GOOD, record or _record())
    assert not problems
    return result


def test_headers_match_the_supplied_group_it_workbook_when_present() -> None:
    path = Path("docs/GIT_GRIT_Pending_Summary_20261204.xlsx")
    if not path.is_file():
        pytest.skip("The confidential Group IT workbook is not present in this checkout.")
    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        assert workbook.sheetnames == [sharepoint.SHEET_NAME]
        assert tuple(cell.value for cell in workbook[sharepoint.SHEET_NAME][1]) == sharepoint.HEADERS
    finally:
        workbook.close()


def test_target_row_uses_guide_scores_and_new_column_shape() -> None:
    row = sharepoint.target_row(_record(), _enriched(), adverse=True)
    assert len(sharepoint.HEADERS) == 42
    assert row["Risk Title"] == "Floods close mobility depot"
    assert row["Signal ID"] is None
    assert row["Likelihood (D)"] == 0.8
    assert row["Impact (E)"] == 0.6
    assert row["Risk Score (A)"] == 0.48
    assert row["Relevancy Score (B)"] == 1.0
    assert row["Confidence % (C)"] == 1.0
    assert row["Priority Recommendation"] == 0.83
    assert row["Affected entity"] == "URS Mobility Pte. Ltd."
    assert row["Mapped URS country"] == "Singapore"
    assert row["Nearest URS entity"] is None
    assert row["Adverse Reputational Risk"] == "Yes"
    assert row["Continue Monitoring"] is False
    assert "Risk/event title" not in row
    assert "Business impact pass" not in row


def test_handoff_withholds_unlinked_low_relevance_but_keeps_a_valid_request() -> None:
    weak = _record() | {
        "rung": None,
        "tier": 4,
        "harm_verdict": "NOT_HIGH",
        "link": {"involves": [], "reader_hits": [], "canonical_lob": None},
    }
    enriched = _enriched(weak)
    assert not sharepoint.handoff_candidate(weak)
    assert not sharepoint.handoff_admitted(weak, enriched)

    requested = weak | {
        "link": {
            "involves": [],
            "canonical_lob": "Mobility Rail",
            "reader_hits": [{"item_type": "REQUEST", "strong": True, "item_id": "MR-CYBER"}],
        }
    }
    enriched = _enriched(requested)
    assert sharepoint.handoff_candidate(requested)
    assert sharepoint.handoff_admitted(requested, enriched)


def test_validation_rejects_raw_rating_out_of_range_and_non_source_numbers() -> None:
    invalid = dict(GOOD, impact_raw=6, recommended_action="Consider monitoring 99 affected depots.")
    _cleaned, problems = sharepoint.validate_enrichment(invalid, _record())
    assert any(problem.startswith("BAD_SCORE:") for problem in problems)
    assert any(problem.startswith("UNGROUNDED_NUMBER:") for problem in problems)


def test_validation_rejects_unverbatim_supporting_quote() -> None:
    invalid = dict(GOOD, supporting_quotes=["The operator said 999 buses were moved."])
    _cleaned, problems = sharepoint.validate_enrichment(invalid, _record())
    assert "QUOTE_NOT_VERBATIM:" in " ".join(problems)


def test_validation_blanks_an_unsupported_location() -> None:
    cleaned, problems = sharepoint.validate_enrichment(
        dict(GOOD, risk_location="Atlantis"),
        _record(),
    )
    assert cleaned["risk_location"] is None
    assert "UNSUPPORTED_LOCATION_REMOVED" in cleaned["sanitizations"]
    assert "UNSUPPORTED_LOCATION:" not in " ".join(problems)


def test_export_writes_contract_and_reuses_cache_and_file(tmp_path, monkeypatch) -> None:
    pool = Pool(tmp_path / "grit.sqlite")
    _seed(pool)
    monkeypatch.setattr(sharepoint, "_adverse_context", lambda _pool, _day: (None, set(), set()))
    client = FakeGemini([GOOD])
    first = sharepoint.export_day(pool, DAY, client=client, model="test-model", folder=tmp_path / "out")
    second = sharepoint.export_day(pool, DAY, client=client, model="test-model", folder=tmp_path / "out")
    assert first["rows"] == 1 and first["enrichments_reused"] == 0 and first["file_reused"] is False
    assert second["enrichments_reused"] == 1 and second["file_reused"] is True
    assert client.calls == 1
    workbook = load_workbook(first["path"], read_only=True, data_only=True)
    try:
        sheet = workbook[sharepoint.SHEET_NAME]
        assert tuple(cell.value for cell in sheet[1]) == sharepoint.HEADERS
        assert sheet.max_column == 42 and sheet.max_row == 2
        assert sheet.cell(2, 8).value == 0.83
        assert sheet.cell(2, 9).value == 0.48
        assert sheet.cell(2, 12).value == 0.8
        assert sheet.cell(2, 13).value == 0.6
        assert sheet.cell(2, 7).value is False
    finally:
        workbook.close()


def test_export_failure_does_not_write_a_final_workbook(tmp_path, monkeypatch) -> None:
    pool = Pool(tmp_path / "grit.sqlite")
    _seed(pool)
    monkeypatch.setattr(sharepoint, "_adverse_context", lambda _pool, _day: (None, set(), set()))
    bad = dict(GOOD, likelihood_raw=0)
    with pytest.raises(sharepoint.SharePointExportError, match="could not be validated"):
        sharepoint.export_day(
            pool,
            DAY,
            client=FakeGemini([bad, bad]),
            model="test-model",
            folder=tmp_path / "out",
        )
    assert not (tmp_path / "out" / "GIT_GRIT_Pending_Summary_20261130.xlsx").exists()


def test_export_writes_a_header_only_workbook_when_no_signal_is_admissible(tmp_path, monkeypatch) -> None:
    pool = Pool(tmp_path / "grit.sqlite")
    _start_runs(pool)
    monkeypatch.setattr(sharepoint, "_adverse_context", lambda _pool, _day: (None, set(), set()))
    result = sharepoint.export_day(
        pool,
        DAY,
        client=FakeGemini([]),
        model="test-model",
        folder=tmp_path / "out",
    )
    assert result["rows"] == 0
    workbook = load_workbook(result["path"], read_only=True, data_only=True)
    try:
        sheet = workbook[sharepoint.SHEET_NAME]
        assert tuple(cell.value for cell in sheet[1]) == sharepoint.HEADERS
        assert sheet.max_column == 42 and sheet.max_row == 1
    finally:
        workbook.close()


def test_selected_records_merge_all_packs_and_deduplicate_one_event(tmp_path) -> None:
    pool = Pool(tmp_path / "grit.sqlite")
    _start_runs(pool)
    shared = pool.add_signal(
        url="https://example.com/shared",
        title="Shared Taiwan event",
        text=PAGE,
        publisher="example.com",
        published_at="2026-11-30T03:00:00Z",
        lane="BRAVE",
        content_hash="shared",
    )
    child_only = pool.add_signal(
        url="https://example.com/taiwan",
        title="Taiwan entity condition event",
        text=PAGE,
        publisher="news.example",
        published_at="2026-11-30T02:00:00Z",
        lane="BRAVE",
        content_hash="child",
    )
    group_member = pool.add_signal(
        url="https://example.com/shared-group",
        title="Same story from a Group source",
        text=PAGE,
        publisher="other.example",
        published_at="2026-11-30T03:30:00Z",
        lane="CURRENTS",
        content_hash="group",
    )
    common = {
        "decision": "KEEP",
        "tier": 3,
        "rung": None,
        "evidence_confidence": "MEDIUM",
        "link_json": {"involves": [], "reader_hits": [], "canonical_lob": None},
        "condition_ids_json": ["TW-GLOBAL-03"],
        "exposure_json": [],
    }
    for signal_id, pack, overrides in (
        (shared, "urs-tw", {}),
        (child_only, "urs-tw", {}),
        (shared, "urs", {"rung": "DIRECT"}),
        (group_member, "ste", {}),
    ):
        pool.save_assessment({
            **common,
            **overrides,
            "signal_id": signal_id,
            "run_id": f"{DAY.isoformat()}-{pack}-daily",
            "pack": pack,
        })
    pool.conn.execute(
        "INSERT INTO events (event_id, lead_signal_id, first_date, last_date, members, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
        ("EVT-shared", shared, DAY.isoformat(), DAY.isoformat(), 2, "now", "now"),
    )
    pool.conn.execute(
        "INSERT INTO event_members (signal_id, event_id, joined_at) VALUES (?,?,?)",
        (shared, "EVT-shared", "now"),
    )
    pool.conn.execute(
        "INSERT INTO event_members (signal_id, event_id, joined_at) VALUES (?,?,?)",
        (group_member, "EVT-shared", "now"),
    )
    pool.conn.commit()

    selected = sharepoint.selected_records(pool, DAY)
    assert len(selected) == 2
    merged = next(row for row in selected if row["event_id"] == "EVT-shared")
    assert merged["pack"] == "urs" and merged["rung"] == "DIRECT"
    assert set(merged["member_signal_ids"]) == {shared, group_member}
    child = next(row for row in selected if row["signal_id"] == child_only)
    assert sharepoint.handoff_candidate(child)
