"""Group IT SharePoint import contract for URS daily signals."""

from __future__ import annotations

import json
from datetime import date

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
    "likelihood": 0.8,
    "impact": 0.7,
    "risk_score": 0.56,
    "relevancy_score": 0.9,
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
    }


def _seed(pool: Pool, *, corroboration: int = 2) -> dict:
    record = _record()
    run_id = record["run_id"]
    pool.start_run(run_id, run_date=DAY.isoformat(), pack="urs", kind="DAILY")
    pool.finish_run(run_id)
    child_run_id = f"{DAY.isoformat()}-urs-tw-daily"
    pool.start_run(child_run_id, run_date=DAY.isoformat(), pack="urs-tw", kind="DAILY")
    pool.finish_run(child_run_id)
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
            "run_id": run_id,
            "pack": "urs",
            "decision": "KEEP",
            "tier": record["tier"],
            "red": record["red"],
            "risk_level": record["risk_level"],
            "trend": record["trend"],
            "corroboration": corroboration,
            "rung": record["rung"],
            "relevance_basis": record["relevance_basis"],
            "link_json": record["link"],
            "risk_cascade_json": record["risk_cascade"],
            "condition_ids_json": [],
            "exposure_json": [],
        }
    )
    return record | {"signal_id": signal_id}


def test_headers_match_the_supplied_group_it_workbook() -> None:
    workbook = load_workbook("docs/GIT_GRIT_Pending_Summary_20261130.xlsx", read_only=True, data_only=True)
    try:
        assert workbook.sheetnames == [sharepoint.SHEET_NAME]
        assert tuple(cell.value for cell in workbook[sharepoint.SHEET_NAME][1]) == sharepoint.HEADERS
    finally:
        workbook.close()


@pytest.mark.parametrize(("count", "expected"), [(0, 0.0), (1, 0.5), (2, 1.0), (8, 1.0)])
def test_confidence_uses_independent_source_count(count: int, expected: float) -> None:
    assert sharepoint.confidence_from_sources(count) == expected


def test_priority_is_the_rounded_three_part_average() -> None:
    assert sharepoint.priority_recommendation(0.8, 0.7, 1.0) == 0.83


def test_handoff_withholds_unlinked_low_relevance_but_keeps_a_valid_request() -> None:
    weak = _record() | {"rung": None, "tier": 4, "link": {"involves": [], "reader_hits": []}}
    assert not sharepoint.handoff_candidate(weak)
    assert not sharepoint.handoff_admitted(weak, GOOD)

    requested = weak | {
        "link": {
            "involves": [],
            "reader_hits": [{"item_type": "REQUEST", "strong": True, "item_id": "MR-CYBER"}],
        }
    }
    marginal = GOOD | {
        "relevancy_score": 0.5,
        "business_impact_pass": "No",
        "management_care_pass": "No",
    }
    assert sharepoint.handoff_candidate(requested)
    assert sharepoint.handoff_admitted(requested, marginal)
    assert not sharepoint.handoff_admitted(requested, marginal | {"relevancy_score": 0.49})


def test_target_row_maps_governed_facts_and_leaves_proximity_blank() -> None:
    row = sharepoint.target_row(_record(), GOOD, adverse=True)
    assert row["Signal ID"] is None
    assert row["Priority Recommendation"] == 0.82
    assert row["Affected entity"] == "URS Mobility Pte. Ltd."
    assert row["Affected Customer"] == "Land Transport Authority"
    assert row["Affected Supplier"] == "Acme Signals"
    assert row["Affected Competitor"] == "Competitor Rail"
    assert row["Mapped URS country"] == "Singapore"
    assert row["Mapped industry/product"] == "Mobility Rail"
    assert row["Risk category"] == "Escalating project costs"
    assert row["Risk priority"] == "Key Risk"
    assert row["Nearest URS entity"] is None
    assert row["Nearest URS entity address"] is None
    assert row["Distance to nearest URS entity (km)"] is None
    assert row["Adverse News"] == "Yes"
    assert row["Review status"] == "Escalation"
    assert row["Continue Monitoring"] is False
    assert row["Published on"] == "2026-11-30T06:00:00Z"


def test_validation_rejects_inconsistent_risk_and_non_source_numbers() -> None:
    invalid = dict(
        GOOD,
        risk_score=0.9,
        relevancy_score=1.2,
        recommended_action="Consider monitoring 99 affected depots.",
    )
    _cleaned, problems = sharepoint.validate_enrichment(invalid, _record())
    assert any(problem.startswith("BAD_SCORE:") for problem in problems)
    assert any(problem.startswith("BAD_RISK_SCORE:") for problem in problems)
    assert any(problem.startswith("UNGROUNDED_NUMBER:") for problem in problems)


def test_validation_rejects_unverbatim_supporting_quote() -> None:
    invalid = dict(GOOD, supporting_quotes=["The operator said 999 buses were moved."])
    _cleaned, problems = sharepoint.validate_enrichment(invalid, _record())
    assert "QUOTE_NOT_VERBATIM:" in " ".join(problems)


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
        assert sheet.max_column == 44 and sheet.max_row == 2
        assert sheet.cell(2, 4).value == 0.82
        assert sheet.cell(2, 5).value == 0.56
        assert sheet.cell(2, 7).value == 1
        assert sheet.cell(2, 42).value is False
    finally:
        workbook.close()


def test_export_failure_does_not_write_a_final_workbook(tmp_path, monkeypatch) -> None:
    pool = Pool(tmp_path / "grit.sqlite")
    _seed(pool)
    monkeypatch.setattr(sharepoint, "_adverse_context", lambda _pool, _day: (None, set(), set()))
    bad = dict(GOOD, risk_score=0.99)
    client = FakeGemini([bad, bad])
    with pytest.raises(sharepoint.SharePointExportError, match="could not be validated"):
        sharepoint.export_day(pool, DAY, client=client, model="test-model", folder=tmp_path / "out")
    assert not (tmp_path / "out" / "2026-11-30-urs-sharepoint.xlsx").exists()


def test_export_writes_a_header_only_workbook_when_no_signal_is_admissible(tmp_path, monkeypatch) -> None:
    pool = Pool(tmp_path / "grit.sqlite")
    pool.start_run("2026-11-30-urs-daily", run_date=DAY.isoformat(), pack="urs", kind="DAILY")
    pool.finish_run("2026-11-30-urs-daily")
    pool.start_run("2026-11-30-urs-tw-daily", run_date=DAY.isoformat(), pack="urs-tw", kind="DAILY")
    pool.finish_run("2026-11-30-urs-tw-daily")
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
        assert sheet.max_column == 44 and sheet.max_row == 1
    finally:
        workbook.close()


def test_selected_records_merge_urs_taiwan_and_prefer_the_urs_assessment(tmp_path) -> None:
    pool = Pool(tmp_path / "grit.sqlite")
    for pack in ("urs", "urs-tw"):
        run_id = f"{DAY.isoformat()}-{pack}-daily"
        pool.start_run(run_id, run_date=DAY.isoformat(), pack=pack, kind="DAILY")
        pool.finish_run(run_id)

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
        publisher="example.com",
        published_at="2026-11-30T02:00:00Z",
        lane="BRAVE",
        content_hash="child",
    )
    common = {
        "decision": "KEEP",
        "tier": 3,
        "rung": None,
        "link_json": {"involves": [], "reader_hits": []},
        "condition_ids_json": ["TW-GLOBAL-03"],
        "exposure_json": [],
    }
    pool.save_assessment({
        **common,
        "signal_id": shared,
        "run_id": f"{DAY.isoformat()}-urs-tw-daily",
        "pack": "urs-tw",
    })
    pool.save_assessment({
        **common,
        "signal_id": child_only,
        "run_id": f"{DAY.isoformat()}-urs-tw-daily",
        "pack": "urs-tw",
    })
    pool.save_assessment({
        **common,
        "signal_id": shared,
        "run_id": f"{DAY.isoformat()}-urs-daily",
        "pack": "urs",
        "rung": "DIRECT",
    })

    selected = sharepoint.selected_records(pool, DAY)
    assert {row["signal_id"] for row in selected} == {shared, child_only}
    merged = next(row for row in selected if row["signal_id"] == shared)
    assert merged["pack"] == "urs" and merged["rung"] == "DIRECT"
    child = next(row for row in selected if row["signal_id"] == child_only)
    assert sharepoint.handoff_candidate(child)
