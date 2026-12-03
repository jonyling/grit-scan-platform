"""Phase P3: topic render + continuity (format_v2, emerging themes, nightly reuse-only)."""

from __future__ import annotations

from datetime import date
from pathlib import Path
from types import SimpleNamespace

from grit.pool import Pool


def test_status_label_and_week_number():
    from grit.core.topics import format_status_vs_last_week, topic_week_number, worst_reader_band

    assert format_status_vs_last_week("ESCALATING", week=3) == "Week 3, escalating"
    assert format_status_vs_last_week("NEW", week=1) == "Week 1, new"
    assert topic_week_number(topic_key="me-security-2026-11-04", run_date="2026-11-25") == 4
    assert topic_week_number(topic_key="x", prior_run_dates=["2026-11-11", "2026-11-18"]) == 3
    assert worst_reader_band(["Watch", "Escalating", "Elevated"]) == "Escalating"


def test_business_area_sections_render_standing_topics(tmp_path: Path):
    from grit.report.brief import _collapse_business_area_topics

    pool = Pool(tmp_path / "grit.sqlite")
    pool.start_run(
        "2026-11-25-urs",
        run_date="2026-11-25",
        pack="urs",
        kind="READER_SCAN",
        config={"topic_collapse": 1},
    )
    pool.add_topic_resolution(
        topic_key="airport-security-2026-11-25",
        run_id="2026-11-25-urs",
        label="Airport security",
        event_ids=["EVT-a", "EVT-b", "EVT-hidden"],
        basis="Shared Houthi airport attack mechanism",
        common_ste_path="Travel and airport security exposure",
        differences="Two airport attacks",
        status_vs_last_week="NEW",
        confidence=0.91,
        status="VALIDATED",
        input_hash="h",
    )
    row = {
        "band": "▲",
        "risk": "Group: Security",
        "summary": {"plain": "Summary", "runs": [{"text": "Summary"}], "sources": []},
        "impact": None,
        "opportunity": None,
        "response": {"owner": "Ops", "action": "Review"},
        "signal_ids": [],
        "sources": [],
    }
    sections = {
        "MANAGEMENT_FOCUS": [{**row, "event_id": "EVT-a", "item": "Riyadh airport"}],
        "REGISTER_RISK": [
            {**row, "event_id": "EVT-b", "item": "Jeddah airport"},
            {**row, "event_id": "EVT-c", "item": "Unassigned event"},
        ],
    }

    run = pool.run("2026-11-25-urs") or {}
    _collapse_business_area_topics(pool, run, sections)

    all_rows = [item for rows in sections.values() for item in rows]
    parents = [item for item in all_rows if item.get("row_kind") == "topic_parent"]
    children = [item for item in all_rows if item.get("row_kind") == "topic_child"]
    assert len(parents) == 1
    assert children == []
    assert parents[0]["topic_key"] == "airport-security-2026-11-25"
    assert {item["event_id"] for item in parents[0]["children"]} == {"EVT-a", "EVT-b"}
    assert len(parents[0]["summary"]["plain"]) >= len("Summary")
    assert sum("EVT-c" == row.get("event_id") for row in all_rows) == 1


def test_business_area_repeated_subject_is_one_topic_row():
    from grit.report.brief import _collapse_repeated_section_topics

    row = {
        "band": "▲",
        "risk": "MF: Exchange rate risk: US dollar against the Israeli shekel",
        "summary": {"plain": "Summary", "runs": [{"text": "Summary"}]},
        "impact": {"plain": "Impact", "runs": [{"text": "Impact"}]},
        "opportunity": None,
        "response": {"owner": "Finance", "action": "Review hedging"},
        "signal_ids": [],
        "sources": [],
    }
    sections = {"MANAGEMENT_FOCUS": [
        {**row, "event_id": "EVT-a", "item": "US dollar rises against Israeli shekel amid political uncertainty"},
        {**row, "event_id": "EVT-b", "item": "US dollar surge against Israeli shekel to 14-month high"},
    ]}

    _collapse_repeated_section_topics(sections)

    rows = sections["MANAGEMENT_FOCUS"]
    assert len(rows) == 1
    assert rows[0]["row_kind"] == "topic_parent"
    assert len(rows[0]["children"]) == 2


def test_houthi_parent_and_unassigned_events_merge_to_one_row():
    from grit.report.brief import _collapse_repeated_section_topics

    base = {
        "band": "▲",
        "risk": "Emerging Risk 1",
        "summary": {"plain": "Event summary", "runs": [{"text": "Event summary"}]},
        "impact": {"plain": "Possible exposure", "runs": [{"text": "Possible exposure"}]},
        "opportunity": None,
        "response": {"owner": "Security", "action": "Consider reviewing controls."},
        "signal_ids": [],
        "sources": [],
    }
    sections = {"REGISTER_RISK": [
        {
            **base,
            "event_id": "TOPIC",
            "row_kind": "topic_parent",
            "item": "Houthi military escalation against Saudi assets",
            "children": [{**base, "event_id": "EVT-a", "item": "First Houthi attack"}],
        },
        {
            **base,
            "event_id": "EVT-b",
            "item": "Houthi threats against Saudi Red Sea ports",
        },
    ]}
    _collapse_repeated_section_topics(sections)
    assert len(sections["REGISTER_RISK"]) == 1
    assert len(sections["REGISTER_RISK"][0]["children"]) == 2


def test_curated_export_control_topic_is_common_to_business_area_packs():
    from grit.report.brief import _curated_management_focus

    for pack in ("urs", "urs-tw", "dsc", "ca", "marine"):
        rows = _curated_management_focus(SimpleNamespace(pack=pack), date(2026, 12, 1))
        assert len(rows) == 1
        assert "advanced semiconductors and remote computing" in rows[0]["item"]
        assert rows[0]["sources"] == []


def test_china_robot_export_control_is_a_promoted_topic():
    from grit.report.brief import _promoted_topic_rows

    def render(text):
        return {"plain": text, "runs": [{"text": text}]}

    def source_ref(signal_id):
        return {"signal_id": signal_id, "outlet": "Reuters", "date": "1 Dec 2026"}

    rows = _promoted_topic_rows(
        SimpleNamespace(pack="urs"),
        date(2026, 12, 1),
        [{
            "event_id": "EVT-robot",
            "elevated": True,
            "tier": 1,
            "lead": {
                "signal_id": "SIG-robot",
                "title": "China imposes export controls on robots and related technology",
                "text": "China introduced controls on certain robots.",
                "published_at": "2026-12-01",
            },
            "members": [{"signal_id": "SIG-robot"}],
        }],
        render,
        source_ref,
    )
    assert len(rows) == 1
    section, row = rows[0]
    assert section == "REGISTER_RISK"
    assert row["signal_ids"] == ["SIG-robot"]
    assert "Aethon" in row["impact"]["plain"]


def test_promoted_topic_replaces_citation_only_lead_with_title():
    from grit.report.brief import _promoted_topic_rows

    rows = _promoted_topic_rows(
        SimpleNamespace(pack="urs"),
        date(2026, 12, 1),
        [{
            "event_id": "EVT-robot",
            "elevated": True,
            "tier": 1,
            "lead": {
                "signal_id": "SIG-robot",
                "title": "China expands robot export controls on manufacturing technology",
                "text": "(arstechnica.com, 30 Nov 2026)",
                "published_at": "2026-11-30",
            },
            "members": [{"signal_id": "SIG-robot"}],
        }],
        lambda text: {"plain": text, "runs": [{"text": text}]},
        lambda signal_id: {"signal_id": signal_id, "outlet": "Ars Technica", "date": "30 Nov 2026"},
    )

    assert "China expands robot export controls" in rows[0][1]["summary"]["plain"]
    assert "[SIG-robot]" in rows[0][1]["summary"]["plain"]


def test_promoted_topic_prefers_effective_date_and_licensed_items():
    from grit.report.brief import _promoted_topic_rows

    rows = _promoted_topic_rows(
        SimpleNamespace(pack="urs"),
        date(2026, 12, 3),
        [{
            "event_id": "EVT-robot",
            "elevated": True,
            "tier": 1,
            "lead": {
                "signal_id": "SIG-thin",
                "title": "China robot export controls",
                "text": "US companies still depend on China's robotics supply chain.",
                "published_at": "2026-11-30",
            },
            "members": [{"signal_id": "SIG-thin"}],
        }],
        lambda text: {"plain": text, "runs": [{"text": text}]},
        lambda signal_id: {"signal_id": signal_id, "outlet": "Source", "date": "30 Nov 2026"},
        [{
            "signal_id": "SIG-detailed",
            "title": "China robot export controls",
            "text": (
                "China requires export licences for legged robots, integrated joints, "
                "software and technology from December 29."
            ),
        }],
    )

    summary = rows[0][1]["summary"]["plain"]
    assert "December 29" in summary
    assert "legged robots" in summary
    assert "integrated joints" in summary
    assert "software" in summary


def test_section_narrative_attaches_an_available_row_source():
    from grit.report.brief import _require_cited_section_sentences

    source = {"signal_id": "SIG-robot", "outlet": "Reuters"}
    sections = {
        "REGISTER_RISK": [{
            "summary": {"plain": "China introduced robot export controls.", "runs": [{"text": "China introduced robot export controls."}]},
            "impact": {"plain": "URS robotics programmes could be affected.", "runs": [{"text": "URS robotics programmes could be affected."}]},
            "sources": [source],
        }],
    }

    _require_cited_section_sentences(sections)

    row = sections["REGISTER_RISK"][0]
    assert any(run.get("cite") == [source] for run in row["summary"]["runs"])
    assert any(run.get("cite") == [source] for run in row["impact"]["runs"])


def test_story_families_split_iran_controls_and_merge_agentic_tools_across_sections():
    from grit.report.brief import _merge_business_area_story_families, _split_mixed_topic_rows

    source = {"signal_id": "SIG-1", "outlet": "Microsoft", "source_band": "T1"}
    cisa = {
        "event_id": "EVT-cisa",
        "item": "CISA warning on ARTEX and CyberStrikeAI",
        "row_kind": "event",
        "summary": {
            "plain": "CISA warned about ARTEX.",
            "runs": [{"text": "CISA warned about ARTEX "}, {"cite": [source]}, {"text": "."}],
        },
        "impact": None,
        "sources": [source],
        "signal_ids": ["SIG-1"],
        "band": "▲",
        "risk": "Key Risk 4",
        "response": {"action": "Consider validating controls.", "owner": "GISO"},
    }
    iran = {
        **cisa,
        "event_id": "EVT-iran",
        "item": "CyberAv3ngers attacks water and energy control systems",
        "summary": {
            "plain": "CyberAv3ngers attacked water and energy systems.",
            "runs": [
                {"text": "CyberAv3ngers attacked water and energy systems "},
                {"cite": [source]},
                {"text": "."},
            ],
        },
    }
    sap = {
        **cisa,
        "event_id": "EVT-sap",
        "item": "SAP incident amid agentic AI warnings",
    }
    sections = {
        "MANAGEMENT_FOCUS": [sap],
        "REGISTER_RISK": [],
        "OTHER_THEME": [],
        "TREND": [{
            **cisa,
            "event_id": "TOPIC",
            "row_kind": "topic_parent",
            "children": [cisa, iran],
        }],
    }

    _split_mixed_topic_rows(sections)
    _merge_business_area_story_families(sections)

    assert len(sections["MANAGEMENT_FOCUS"]) == 1
    assert "Agentic AI" in sections["MANAGEMENT_FOCUS"][0]["item"]
    assert [row["event_id"] for row in sections["TREND"]] == ["EVT-iran"]


def test_business_area_event_filter_drops_request_mismatch_and_filler():
    from grit.report.brief import _show_business_area_event
    from grit.pipeline.events import MANAGEMENT_FOCUS, TREND

    requests = {
        "R1": {
            "request_id": "R1",
            "title": "Exchange rate risk: US dollar against the Israeli shekel",
        },
        "R2": {
            "request_id": "R2",
            "title": "Rail system reliability and safety",
        },
    }
    nt = {
        "lead": {"title": "US dollar moves against New Taiwan dollar in Taipei"},
        "requests": ["R1"],
        "members": [{"rung": None}],
        "risks": ["URS-KEY-02"],
    }
    assert not _show_business_area_event(nt, MANAGEMENT_FOCUS, date(2026, 12, 1), requests)
    distant = {
        "lead": {"title": "New York City Subway CBTC plan for 2050"},
        "requests": ["R2"],
        "members": [{"rung": "COUNTERPARTY"}],
        "risks": [],
    }
    assert not _show_business_area_event(distant, MANAGEMENT_FOCUS, date(2026, 12, 1), requests)
    filler = {
        "lead": {"title": "FBI launches AI programme"},
        "requests": [],
        "members": [{"rung": "SECTOR"}],
        "risks": [],
    }
    assert not _show_business_area_event(filler, TREND, date(2026, 12, 1), requests)
    explainer = {
        "lead": {"title": "Qatar Work Permit Rules: 3 Conditions Foreign Workers Must Meet"},
        "requests": ["R1"],
        "members": [{"rung": None}],
        "risks": ["URS-KEY-02"],
    }
    assert not _show_business_area_event(explainer, MANAGEMENT_FOCUS, date(2026, 12, 1), requests)
    climate = {
        "lead": {"title": "What will it take to build climate resilience into India's airports?"},
        "requests": ["R1"],
        "members": [{"rung": None}],
        "risks": ["URS-KEY-02"],
    }
    assert not _show_business_area_event(climate, MANAGEMENT_FOCUS, date(2026, 12, 1), requests)


def test_named_watch_requires_a_headline_entity_hit():
    from grit.report.brief import _headline_names_item

    signals = {
        "SIG-mismatch": {"title": "Volunteer loses weight while on patrol"},
        "SIG-match": {"title": "SBS Transit receives SaferSG partner award"},
    }
    assert not _headline_names_item(
        {"item_name": "SBS TRANSIT LTD", "signal_ids": ["SIG-mismatch"]},
        signals,
    )
    assert _headline_names_item(
        {"item_name": "SBS TRANSIT LTD", "signal_ids": ["SIG-match"]},
        signals,
    )


def test_contract_winner_is_extracted_from_the_source():
    from grit.report.brief import _contract_winner

    winner = _contract_winner(
        {"signal_ids": ["SIG-award"]},
        {
            "SIG-award": {
                "title": "Electrical works awarded for Chennai Metro",
                "text": (
                    "CMRL has awarded a Rs 278.49-crore contract to "
                    "Universal MEP Projects and Engineering Services Limited for works "
                    "at 19 underground stations."
                ),
            }
        },
    )
    assert winner == (
        "Universal MEP Projects and Engineering Services Limited",
        "SIG-award",
    )
    source_with_short_alias = {
        "SIG-award-short": {
            "title": "Chennai Metro Awards Huge E&M Deal",
            "text": (
                "CMRL signs a contract with Universal MEP for 19 stations. "
                "CMRL and Universal MEP Projects & Engineering Services sign the "
                "₹278.49 crore E&M contract for the project."
            ),
        }
    }
    assert _contract_winner(
        {"signal_ids": ["SIG-award-short"]},
        source_with_short_alias,
    ) == (
        "Universal MEP Projects and Engineering Services",
        "SIG-award-short",
    )


def test_competitor_hit_does_not_become_a_urs_exposure_line():
    from grit.report.brief import _urs_link_note

    event = {
        "members": [{
            "exposure": [{
                "strong": True,
                "item_type": "COMPETITOR",
                "item_name": "SP Group",
            }],
            "editorial": {},
        }]
    }
    assert _urs_link_note(event) is None


def test_competitor_only_and_budget_review_rows_are_not_management_focus():
    from grit.report.brief import _show_business_area_event
    from grit.pipeline.events import MANAGEMENT_FOCUS

    requests = {"R1": {"title": "EV charging reliability"}}
    assert not _show_business_area_event(
        {
            "lead": {"title": "SP Group restores EV charging after outage"},
            "requests": ["R1"],
            "members": [{"rung": "COMPETITOR"}],
            "risks": [],
        },
        MANAGEMENT_FOCUS,
        date(2026, 12, 1),
        requests,
    )
    assert not _show_business_area_event(
        {
            "lead": {"title": "Qatar Shura Council reviews 2027 draft state budget"},
            "requests": ["R1"],
            "members": [{"rung": None}],
            "risks": [],
        },
        MANAGEMENT_FOCUS,
        date(2026, 12, 1),
        requests,
    )


def test_merged_topic_rows_keep_sources_tied_to_visible_text():
    from grit.report.brief import _merged_topic_row

    children = [{
        "event_id": "EVT-a",
        "item": "First event",
        "band": "▲",
        "risk": "Key Risk 1",
        "signal_ids": ["SIG-a", "SIG-unused"],
        "summary": {
            "plain": "First event happened (Outlet, 1 Dec).",
            "runs": [
                {"text": "First event happened "},
                {"cite": [{"signal_id": "SIG-a", "outlet": "Outlet", "date": "1 Dec"}]},
                {"text": "."},
            ],
        },
        "impact": None,
        "response": {"action": "Consider one check.", "owner": "Owner"},
        "sources": [
            {"signal_id": "SIG-a", "outlet": "Outlet"},
            {"signal_id": "SIG-unused", "outlet": "Unused"},
        ],
    }]
    row = _merged_topic_row(
        children,
        label="Combined",
        topic_key="topic",
        risk="Key Risk 1",
        status="Combined from 1 row",
        confidence=0.9,
    )
    assert [source["signal_id"] for source in row["sources"]] == ["SIG-a"]
    assert row["response"]["action"] == "Consider one check."


def test_word_spacing_preserves_decimals_and_dotted_abbreviations():
    from docx import Document

    from grit.report.brief import normalize_rendered_spacing
    from grit.report.docx_brief import _runs

    assert normalize_rendered_spacing("Value is 888.2 km; LEONARDO S. P. A. announced.Data") == (
        "Value is 888.2 km; LEONARDO S.P.A. announced. Data"
    )
    document = Document()
    paragraph = document.add_paragraph()
    _runs(paragraph, {
        "runs": [{"text": "Value is 888.2 km. LEONARDO S. P. A. announced.Data"}],
    })
    assert paragraph.text == "Value is 888.2 km. LEONARDO S.P.A. announced. Data"


def test_citation_gate_drops_uncited_sentences_and_merges_repeated_impacts():
    from grit.report.brief import _cited_rendered

    source = {
        "signal_id": "SIG-1",
        "outlet": "Reuters",
        "date": "1 Dec 2026",
    }
    summary = _cited_rendered({
        "runs": [
            {"text": "A cited risk affected the regional project "},
            {"cite": [source]},
            {"text": ". The uncited follow-up repeated the same detail."},
        ],
    })
    assert summary["plain"].startswith("A cited risk")
    assert "uncited follow-up" not in summary["plain"]

    impact = _cited_rendered({
        "runs": [
            {"text": "Escalating missile attacks could threaten staff safety and disrupt operations for the named entity "},
            {"cite": [source]},
            {"text": ". Ongoing attacks could disrupt operations and threaten staff safety for the named entity "},
            {"cite": [source]},
            {"text": "."},
        ],
    }, dedupe=True)
    assert impact["plain"].count(".") == 1
    repeated_place = _cited_rendered({
        "runs": [
            {"text": "The coalition struck five Houthi targets at Ras Isa port "},
            {"cite": [source]},
            {"text": ". The coalition stated that it struck multiple targets at the Ras Isa fuel port "},
            {"cite": [source]},
            {"text": "."},
        ],
    }, dedupe=True)
    assert repeated_place["plain"].count("Ras Isa") == 1


def test_curated_focus_keeps_its_response_and_external_source_label():
    from grit.report.brief import _merge_curated_focus_rows

    source = {
        "signal_id": "SIG-export",
        "outlet": "S&P",
        "date": "25 Nov 2026",
    }
    external = {
        "event_id": "EVT-export",
        "item": "US advanced chip export controls",
        "band": "▲",
        "risk": "Key Risk",
        "summary": {
            "plain": "US controls tightened.",
            "runs": [{"text": "US controls tightened "}, {"cite": [source]}, {"text": ". Washington is expected to act."}],
        },
        "impact": {"plain": "Projects may face compliance costs.", "runs": [{"text": "Projects may face compliance costs "}, {"cite": [source]}, {"text": "."}]},
        "response": {"action": "Review dependencies.", "owner": "Trade"},
        "sources": [source],
        "signal_ids": ["SIG-export"],
    }
    curated = {
        **external,
        "event_id": "FOCUS",
        "row_kind": "manual_focus",
        "item": "Advanced semiconductors and remote computing",
        "summary": {"plain": "Management input.", "runs": [{"text": "Management input."}]},
        "impact": {"plain": "Internal exposure may arise.", "runs": [{"text": "Internal exposure may arise."}]},
        "response": {"action": "Complete the AI and GPU procurement review.", "owner": "Business heads"},
        "sources": [],
        "signal_ids": [],
        "source_label": "Management input, 1 Dec 2026",
        "merge_terms": ["advanced chip"],
    }
    sections = {
        "MANAGEMENT_FOCUS": [curated, external],
        "REGISTER_RISK": [],
        "OTHER_THEME": [],
        "TREND": [],
    }
    _merge_curated_focus_rows(sections)
    row = sections["MANAGEMENT_FOCUS"][0]
    assert row["response"]["action"] == curated["response"]["action"]
    assert row["source_label"] is None
    assert "Washington is expected to act" in row["summary"]["plain"]


def test_business_area_summary_uses_material_table_rows_not_named_watch():
    from grit.report.brief import ba_headline_summary

    sections = {
        "REGISTER_RISK": [{
            "item": "Houthi escalation",
            "signal_ids": ["SIG-h"],
            "summary": {"plain": "Missiles struck Riyadh on 1 December."},
        }],
        "MANAGEMENT_FOCUS": [{
            "item": "Keelung award",
            "signal_ids": ["SIG-k"],
            "summary": {"plain": "Gamuda won the Keelung systems contract on 27 November."},
        }],
        "OTHER_THEME": [],
        "TREND": [],
    }
    summary = ba_headline_summary(sections, status="ELEVATED")
    assert "Missiles struck Riyadh" in summary
    assert "Gamuda won" in summary
    assert "Chennai" not in summary


def test_business_area_summary_prefers_stronger_sources_within_section():
    from grit.report.brief import ba_headline_summary

    sections = {
        "REGISTER_RISK": [
            {
                "item": "Unrated incident",
                "signal_ids": ["SIG-u"],
                "sources": [{"source_band": "UNRATED"}],
                "summary": {"plain": "An unrated outlet reported the incident."},
            },
            {
                "item": "Rated incident",
                "signal_ids": ["SIG-t2"],
                "sources": [{"source_band": "T2"}],
                "summary": {"plain": "A high-credibility outlet reported the larger incident."},
            },
        ],
        "MANAGEMENT_FOCUS": [],
        "OTHER_THEME": [],
        "TREND": [],
    }
    summary = ba_headline_summary(sections, status="ELEVATED")
    assert summary.index("high-credibility") < summary.index("unrated")


def test_direct_contract_win_response_asks_the_material_questions():
    from grit.report.brief import _response_for_event

    response = _response_for_event(
        {
            "lead": {"title": "Gamuda consortium wins MRT systems contract"},
            "members": [{"rung": "DIRECT"}],
        },
        {"action": "Consider reviewing competitive positioning.", "owner": "Mobility Rail"},
    )
    assert "whether URS bid" in response["action"]
    assert "systems-integrator competitor" in response["action"]
    budget = _response_for_event(
        {
            "lead": {"title": "Qatar Shura Council reviews 2027 draft state budget"},
            "members": [{"rung": "DIRECT"}],
        },
        {"action": "Consider monitoring allocations.", "owner": "Finance"},
    )
    assert budget["owner"] == "Head, Business Development"


def test_combined_implication_prefers_drafted_children():
    from grit.core.topics import combined_implication

    topic = {"common_ste_path": "STE path", "basis": "shared mechanism"}
    children = [
        {"row": {"implications": {"plain": "Staff in Riyadh could face disruption."}}},
        {"row": {"implications": "Port ops may slow."}},
    ]
    text = combined_implication(topic, children)
    assert "Riyadh" in text and "Port" in text
    assert combined_implication(topic, []) == "STE path"


def test_format_v2_topic_parent_children_unassigned_and_themes(tmp_path: Path):
    from grit.ontology.pack import load_ontology_pack
    from grit.pipeline.events import event_register
    from grit.report import format_v2
    from grit.settings import CONFIG_DIR

    pool = Pool(tmp_path / "grit.sqlite")
    pool.start_run(
        "2026-11-25-urs",
        run_date="2026-11-25",
        pack="urs",
        kind="READER_SCAN",
        config={"topic_collapse": 1},
    )
    a = pool.add_signal(
        url="https://reuters.com/houthi-riyadh", title="Houthi missiles hit Riyadh airport",
        text="Houthi forces fired missiles at Riyadh airport.", publisher="reuters.com",
        published_at="2026-11-24T00:00:00Z", lane="TEST", content_hash="a",
    )
    b = pool.add_signal(
        url="https://reuters.com/houthi-jeddah", title="Houthi drones strike Jeddah port",
        text="Houthi drones struck Jeddah port facilities.", publisher="reuters.com",
        published_at="2026-11-24T06:00:00Z", lane="TEST", content_hash="b",
    )
    c = pool.add_signal(
        url="https://reuters.com/ofac", title="OFAC adds Gulf shipping firms to SDN list",
        text="OFAC designated Gulf shipping firms under new sanctions.", publisher="reuters.com",
        published_at="2026-11-23T00:00:00Z", lane="TEST", content_hash="c",
    )
    near = pool.add_signal(
        url="https://reuters.com/cyber-ot", title="OT malware probes Gulf industrial sites",
        text="Researchers saw OT malware probes at Gulf industrial control sites.", publisher="reuters.com",
        published_at="2026-11-22T00:00:00Z", lane="TEST", content_hash="n",
    )
    for sid in (a, b, c):
        pool.save_assessment({
            "signal_id": sid, "run_id": "2026-11-25-urs", "pack": "urs", "decision": "KEEP", "tier": 1,
        })
    # Near-threshold / non-elevated — theme candidate only.
    pool.save_assessment({
        "signal_id": near, "run_id": "2026-11-25-urs", "pack": "urs", "decision": "KEEP", "tier": 3,
    })
    pool.finish_run("2026-11-25-urs")

    events = event_register(pool, "2026-11-25-urs", names={})
    by_title = {event["lead"]["title"]: event for event in events}
    eid_a = by_title["Houthi missiles hit Riyadh airport"]["event_id"]
    eid_b = by_title["Houthi drones strike Jeddah port"]["event_id"]
    eid_c = by_title["OFAC adds Gulf shipping firms to SDN list"]["event_id"]
    eid_n = by_title["OT malware probes Gulf industrial sites"]["event_id"]

    pool.add_topic_resolution(
        topic_key="middle-east-security-escalation-2026-11-11",
        run_id="2026-11-25-urs",
        label="Middle East security escalation",
        event_ids=[eid_a, eid_b],
        basis="Shared Houthi attack mechanism and STE Gulf exposure",
        common_ste_path="staff and sites in Gulf",
        differences="Airport vs port target",
        status_vs_last_week="ESCALATING",
        confidence=0.91,
        status="VALIDATED",
        input_hash="topic-h1",
    )
    pool.add_topic_resolution(
        topic_key=f"unassigned-{eid_c}",
        run_id="2026-11-25-urs",
        label="Unassigned elevated",
        event_ids=[eid_c],
        basis="Unassigned",
        common_ste_path="",
        differences="",
        status_vs_last_week="NEW",
        confidence=0.0,
        status="UNASSIGNED",
        input_hash="topic-h1",
    )
    pool.add_topic_resolution(
        topic_key="theme-h1-near",
        run_id="2026-11-25-urs",
        label="Emerging theme (not elevated)",
        event_ids=[eid_n],
        basis="Emerging OT malware pattern against industrial sites",
        common_ste_path="",
        differences="",
        status_vs_last_week="NEW",
        confidence=0.88,
        status="THEME_CANDIDATE",
        input_hash="topic-h1",
    )
    pool.update_run_config(
        "2026-11-25-urs",
        event_rows={
            eid_a: {
                "item": "Houthi missiles hit Riyadh airport",
                "implications": {"plain": "Riyadh staff could face disruption."},
                "response": {"owner": "Security", "action": "Check staff"},
                "source_ids": [a],
            },
            eid_b: {
                "item": "Houthi drones strike Jeddah port",
                "implications": {"plain": "Jeddah logistics may slow."},
                "response": {"owner": "Ops", "action": "Watch port"},
                "source_ids": [b],
            },
            eid_c: {
                "item": "OFAC adds Gulf shipping firms to SDN list",
                "implications": {"plain": "Shipping counterparties may need screening."},
                "response": {"owner": "Compliance", "action": "Screen"},
                "source_ids": [c],
            },
        },
        emerging_themes=[{
            "event_ids": [eid_n], "basis": "Emerging OT malware pattern against industrial sites",
            "confidence": 0.88, "band_unchanged": True,
        }],
    )

    routed = [{**row, "shown": True, "route": {"priority": None}} for row in pool.weekly_assessments("2026-11-25-urs")]
    v2 = format_v2.build(
        pool, pool.run("2026-11-25-urs"), load_ontology_pack(CONFIG_DIR, "urs"), routed, [], {}, [],
    )

    kinds = [row.get("row_kind") for row in v2["escalating"]]
    assert "topic_parent" in kinds
    assert "topic_child" in kinds
    assert "event" in kinds

    parent = next(row for row in v2["escalating"] if row.get("row_kind") == "topic_parent")
    assert parent["item"] == "Middle East security escalation"
    assert parent["status_vs_last_week"].startswith("Week ")
    assert "escalating" in parent["status_vs_last_week"]
    assert parent["implications_text"]
    assert "Riyadh" in parent["implications_text"] or "Jeddah" in parent["implications_text"] or "Gulf" in parent["implications_text"]

    children = [row for row in v2["escalating"] if row.get("row_kind") == "topic_child"]
    assert len(children) == 2
    assert all(row["item"].startswith("    ") for row in children)
    assert all(row.get("confidence") == 0.91 for row in children)
    assert all(row.get("event_date") for row in children)

    unassigned = [row for row in v2["escalating"] if row.get("row_kind") == "event"]
    assert len(unassigned) == 1
    assert "OFAC" in unassigned[0]["item"]

    assert v2["emerging_themes"]
    assert v2["emerging_themes"][0]["band_unchanged"] is True
    assert eid_n in v2["emerging_themes"][0]["event_ids"]
    assert v2["topics"] and v2["topics"][0]["topic_key"].startswith("middle-east")


def test_format_v2_without_flag_is_unchanged_shape(tmp_path: Path):
    from grit.ontology.pack import load_ontology_pack
    from grit.report import format_v2
    from grit.settings import CONFIG_DIR

    pool = Pool(tmp_path / "grit.sqlite")
    pool.start_run("2026-11-25-urs", run_date="2026-11-25", pack="urs", kind="READER_SCAN", config={})
    sid = pool.add_signal(
        url="https://a.example/1", title="Drones strike Jeddah port", text="port hit",
        publisher="a", published_at="2026-11-24T00:00:00Z", lane="TEST", content_hash="j",
    )
    pool.save_assessment({"signal_id": sid, "run_id": "2026-11-25-urs", "pack": "urs", "decision": "KEEP", "tier": 1})
    pool.finish_run("2026-11-25-urs")
    from grit.pipeline.events import event_register

    events = event_register(pool, "2026-11-25-urs", names={})
    eid = events[0]["event_id"]
    pool.update_run_config("2026-11-25-urs", event_rows={eid: {"item": "Drones strike Jeddah port"}})
    routed = [{**row, "shown": True, "route": {"priority": None}} for row in pool.weekly_assessments("2026-11-25-urs")]
    v2 = format_v2.build(
        pool, pool.run("2026-11-25-urs"), load_ontology_pack(CONFIG_DIR, "urs"), routed, [], {}, [],
    )
    assert v2["topics"] == []
    assert v2["emerging_themes"] == []
    assert all((row.get("row_kind") or "event") == "event" for row in v2["escalating"])


def test_nightly_topic_reuse_attaches_matching_signature_only(tmp_path: Path):
    from grit.core.event_signature import same_event_candidate
    from grit.daily.index import resolve_nightly_topics
    from grit.pipeline.resolve_topics import topic_index_run_id

    pool = Pool(tmp_path / "grit.sqlite")
    day = date(2026, 11, 26)
    # Prior weekly topic with one child event.
    pool.start_run("W", run_date="2026-11-25", pack="urs", kind="READER_SCAN", config={"topic_collapse": 1})
    child = pool.add_signal(
        url="https://reuters.com/houthi-airport-1",
        title="Houthi missiles strike Riyadh airport runway",
        text="Houthi forces struck the Riyadh airport runway with ballistic missiles.",
        publisher="reuters.com", published_at="2026-11-24T00:00:00Z", lane="TEST", content_hash="c1",
    )
    pool.save_assessment({"signal_id": child, "run_id": "W", "pack": "urs", "decision": "KEEP", "tier": 1})
    pool.finish_run("W")

    # Build event membership for the child (as nightly cluster would).
    child_event = f"EVT-{child[4:]}"
    with pool.transaction() as conn:
        conn.execute(
            "INSERT INTO events (event_id, lead_signal_id, first_date, last_date, members, created_at, updated_at) "
            "VALUES (?, ?, '2026-11-24', '2026-11-24', 1, ?, ?)",
            (child_event, child, "2026-11-25T00:00:00Z", "2026-11-25T00:00:00Z"),
        )
        conn.execute(
            "INSERT INTO event_members (event_id, signal_id, joined_at) VALUES (?, ?, ?)",
            (child_event, child, "2026-11-25T00:00:00Z"),
        )

    pool.add_topic_resolution(
        topic_key="middle-east-security-escalation-2026-11-11",
        run_id="W",
        label="Middle East security escalation",
        event_ids=[child_event],
        basis="Shared Houthi attack mechanism and STE Gulf exposure",
        common_ste_path="Gulf staff",
        differences="",
        status_vs_last_week="CONTINUING",
        confidence=0.9,
        status="VALIDATED",
        input_hash="prior",
    )

    # New matching event (same actor+action+object style) and an unrelated OFAC event.
    match = pool.add_signal(
        url="https://reuters.com/houthi-airport-2",
        title="Houthi missiles strike Riyadh airport terminal",
        text="Houthi forces struck the Riyadh airport terminal with ballistic missiles.",
        publisher="reuters.com", published_at="2026-11-26T00:00:00Z", lane="TEST", content_hash="m1",
    )
    other = pool.add_signal(
        url="https://reuters.com/ofac-2",
        title="OFAC adds chip exporters to entity list",
        text="OFAC designated chip exporters under export controls.",
        publisher="reuters.com", published_at="2026-11-26T01:00:00Z", lane="TEST", content_hash="o1",
    )
    pool.start_run("D", run_date="2026-11-26", pack="urs", kind="DAILY", config={})
    for sid in (match, other):
        pool.save_assessment({"signal_id": sid, "run_id": "D", "pack": "urs", "decision": "KEEP", "tier": 1})
    pool.finish_run("D")

    match_event = f"EVT-{match[4:]}"
    other_event = f"EVT-{other[4:]}"
    with pool.transaction() as conn:
        for eid, sid in ((match_event, match), (other_event, other)):
            conn.execute(
                "INSERT INTO events (event_id, lead_signal_id, first_date, last_date, members, created_at, updated_at) "
                "VALUES (?, ?, '2026-11-26', '2026-11-26', 1, ?, ?)",
                (eid, sid, "2026-11-26T00:00:00Z", "2026-11-26T00:00:00Z"),
            )
            conn.execute(
                "INSERT INTO event_members (event_id, signal_id, joined_at) VALUES (?, ?, ?)",
                (eid, sid, "2026-11-26T00:00:00Z"),
            )

    # Sanity: fallback signatures should match airport pair and not OFAC.
    from grit.core.event_signature import fallback_extract

    sig_child = fallback_extract([{"title": "Houthi missiles strike Riyadh airport runway",
                                   "text": "Houthi forces struck the Riyadh airport runway with ballistic missiles.",
                                   "published_at": "2026-11-24"}])
    sig_match = fallback_extract([{"title": "Houthi missiles strike Riyadh airport terminal",
                                   "text": "Houthi forces struck the Riyadh airport terminal with ballistic missiles.",
                                   "published_at": "2026-11-26"}])
    sig_other = fallback_extract([{"title": "OFAC adds chip exporters to entity list",
                                   "text": "OFAC designated chip exporters under export controls.",
                                   "published_at": "2026-11-26"}])
    assert same_event_candidate(sig_child, sig_match)
    assert not same_event_candidate(sig_child, sig_other)

    summary = resolve_nightly_topics(pool, day)
    assert summary["enabled"] == 1
    assert summary["attached"] >= 1

    index_id = topic_index_run_id(day, "urs")
    rows = pool.topic_resolutions_for_run(index_id, validated_only=True)
    assert rows, "nightly should persist a CONTINUING attachment on the pack index run"
    assert all(row["status_vs_last_week"] == "CONTINUING" for row in rows)
    assert all(row.get("model") == "nightly-reuse" for row in rows)
    attached_ids = {eid for row in rows for eid in (row.get("event_ids") or [])}
    assert match_event in attached_ids
    assert other_event not in attached_ids
    # No new topic keys minted overnight.
    assert all(row["topic_key"] == "middle-east-security-escalation-2026-11-11" for row in rows)


def test_nightly_topic_reuse_scopes_and_accumulates_by_pack(tmp_path: Path):
    from grit.daily.index import resolve_nightly_topics
    from grit.pipeline.resolve_topics import topic_index_run_id

    pool = Pool(tmp_path / "grit.sqlite")
    day = date(2026, 11, 26)

    for pack in ("urs", "ste"):
        run_id = f"W-{pack}"
        pool.start_run(
            run_id,
            run_date="2026-11-25",
            pack=pack,
            kind="READER_SCAN",
            config={"topic_collapse": 1},
        )
        signal_id = pool.add_signal(
            url=f"https://reuters.com/{pack}-houthi-airport",
            title="Houthi missiles strike Riyadh airport runway",
            text="Houthi forces struck the Riyadh airport runway with ballistic missiles.",
            publisher="reuters.com",
            published_at="2026-11-24T00:00:00Z",
            lane="TEST",
            content_hash=f"child-{pack}",
        )
        pool.finish_run(run_id)
        event_id = f"EVT-child-{pack}"
        with pool.transaction() as conn:
            conn.execute(
                "INSERT INTO events (event_id, lead_signal_id, first_date, last_date, members, created_at, updated_at) "
                "VALUES (?, ?, '2026-11-24', '2026-11-24', 1, ?, ?)",
                (event_id, signal_id, "2026-11-25T00:00:00Z", "2026-11-25T00:00:00Z"),
            )
            conn.execute(
                "INSERT INTO event_members (event_id, signal_id, joined_at) VALUES (?, ?, ?)",
                (event_id, signal_id, "2026-11-25T00:00:00Z"),
            )
        pool.add_topic_resolution(
            topic_key=f"airport-{pack}-2026-11-11",
            run_id=run_id,
            label=f"{pack.upper()} airport security",
            event_ids=[event_id],
            basis="Shared Houthi airport attack mechanism and STE exposure",
            common_ste_path=f"{pack} travel exposure",
            differences="",
            status_vs_last_week="CONTINUING",
            confidence=0.9,
            status="VALIDATED",
            input_hash=f"prior-{pack}",
        )
    urs_only = pool.add_signal(
        url="https://reuters.com/houthi-airport-urs-only",
        title="Houthi missiles strike Riyadh airport terminal",
        text="Houthi forces struck the Riyadh airport terminal with ballistic missiles.",
        publisher="reuters.com",
        published_at="2026-11-26T00:00:00Z",
        lane="TEST",
        content_hash="urs-only",
    )
    both_packs = pool.add_signal(
        url="https://reuters.com/houthi-airport-both",
        title="Houthi missiles strike Riyadh airport approach",
        text="Houthi forces struck the Riyadh airport approach with ballistic missiles.",
        publisher="reuters.com",
        published_at="2026-11-26T01:00:00Z",
        lane="TEST",
        content_hash="both-packs",
    )
    for pack in ("urs", "ste"):
        run_id = f"D-{pack}"
        pool.start_run(run_id, run_date=day.isoformat(), pack=pack, kind="DAILY", config={})
        if pack == "urs":
            candidates = (urs_only, both_packs)
        else:
            candidates = (both_packs,)
        for signal_id in candidates:
            pool.save_assessment({
                "signal_id": signal_id,
                "run_id": run_id,
                "pack": pack,
                "decision": "KEEP",
                "tier": 1,
            })
        pool.finish_run(run_id)

    urs_event = f"EVT-{urs_only[4:]}"
    both_event = f"EVT-{both_packs[4:]}"
    with pool.transaction() as conn:
        for event_id, signal_id in ((urs_event, urs_only), (both_event, both_packs)):
            conn.execute(
                "INSERT INTO events (event_id, lead_signal_id, first_date, last_date, members, created_at, updated_at) "
                "VALUES (?, ?, '2026-11-26', '2026-11-26', 1, ?, ?)",
                (event_id, signal_id, "2026-11-26T00:00:00Z", "2026-11-26T00:00:00Z"),
            )
            conn.execute(
                "INSERT INTO event_members (event_id, signal_id, joined_at) VALUES (?, ?, ?)",
                (event_id, signal_id, "2026-11-26T00:00:00Z"),
            )

    summary = resolve_nightly_topics(pool, day)
    assert summary["attached"] == 3

    urs_rows = pool.standing_topic_resolutions_for_run(topic_index_run_id(day, "urs"))
    ste_rows = pool.standing_topic_resolutions_for_run(topic_index_run_id(day, "ste"))
    assert len(urs_rows) == 1
    assert len(ste_rows) == 1
    assert set(urs_rows[0]["event_ids"]) == {"EVT-child-urs", urs_event, both_event}
    assert set(ste_rows[0]["event_ids"]) == {"EVT-child-ste", both_event}
    assert set(urs_rows[0]["critic_verdict"]["attached_event_ids"]) == {urs_event, both_event}
    assert ste_rows[0]["critic_verdict"]["attached_event_ids"] == [both_event]

    retry = resolve_nightly_topics(pool, day)
    assert retry["attached"] == 0
    assert len(pool.topic_resolutions_for_run(topic_index_run_id(day, "urs"), validated_only=True)) == 1
    assert len(pool.topic_resolutions_for_run(topic_index_run_id(day, "ste"), validated_only=True)) == 1
