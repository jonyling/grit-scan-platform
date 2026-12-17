"""Tests for review-miss proposal helpers and selection contract checks."""

import pytest

from grit.agents.weekly import ContractError, check_selections
from grit.core.misses import as_miss, assert_proposal_path, propose_changes
from grit.settings import ROOT

CHAIN = {
    "fact": "Democrats won both chambers.",
    "exposure": "TransCore bids for a tolling contract.",
    "transmission": "A harder China line in Congress could reach that bid.",
    "impact": "not established",
    "significance": {"exposure": 3, "consequence": 2, "immediacy": 2, "evidence": 1, "change": 1},
    "reach_channel": "contract",
    "urs_reach_reason": "TransCore tolling bid is a URS contract path.",
}


def _selection(hops, **extra):
    return {
        "signal_id": "A",
        "decision": "INCLUDE",
        "reason": "The election can reach a tolling bid.",
        "source_ids": ["A"],
        "immediate_threat": True,
        "impact_status": "CONFIRMED",
        **CHAIN,
        "hops": hops,
        **extra,
    }


def _checked(hops):
    raw = check_selections(
        {"selections": [_selection(hops)]},
        {"A": {"text": "Democrats won the House and the Senate."}},
        {"A"},
        register_names=["TransCore"],
    )
    return raw["selections"][0]


def test_a_proposal_cannot_be_written_into_the_rules(tmp_path):
    with pytest.raises(ValueError, match="config"):
        assert_proposal_path(ROOT / "config" / "proposed.json")
    path = tmp_path / "proposal.json"
    assert assert_proposal_path(path) == path.resolve()
    misses = [{"kind": "KEYWORD_DROP", "text": "The midterm page was dropped.", "keyword": "TransCore tolling"}]
    assert propose_changes(misses)["apply"] is False
    assert propose_changes(misses)["proposed_keywords"] == ["TransCore tolling"]


def test_as_miss_formats_review_correction():
    miss = as_miss({
        "miss_id": "MISS-urs-001",
        "kind": "KEYWORD_DROP",
        "recorded_by": "Wilson Yeo",
        "text": "TransCore bid missed.",
        "signal_id": "SIG-0123456789abcdef",
    })
    assert miss["kind"] == "MISS"
    assert miss["source_ids"] == ["SIG-0123456789abcdef"]
    assert "Wilson Yeo" in miss["text"]


def test_an_uncited_midterm_path_is_only_a_watch():
    row = _checked([
        {"from": "Democrats hold both chambers", "to": "Congress is more hostile to the Chinese Communist Party", "support": "not established"},
        {"from": "A harder China stance", "to": "New Jersey members may press the TransCore tolling award", "support": "not established"},
    ])
    assert row["decision"] == "WATCH"
    assert row["immediate_threat"] is False
    assert row["significance"]["exposure"] == 1
    assert row["impact_status"] == "PLAUSIBLE"
    assert all(hop["support"] == "not established" for hop in row["hops"])


def test_a_quoted_transcore_objection_can_cite_the_hop():
    row = _checked([
        {"from": "New Jersey members spoke", "to": "They object to the TransCore tolling award", "support": "cited", "source_ids": ["A"]},
    ])
    assert row["decision"] == "INCLUDE"
    assert row["hops"][0]["support"] == "cited"
    assert row["impact_status"] == "PLAUSIBLE"
    assert "harm_verdict" not in row


def test_a_path_that_names_no_register_item_is_excluded():
    row = _checked([
        {"from": "Democrats hold both chambers", "to": "Congress debates a highway bill", "support": "not established"},
    ])
    assert row["decision"] == "EXCLUDE"
    assert row["hop_rejected"] is True


def test_unrated_evidence_cannot_stay_at_3():
    row = {
        "signal_id": "A",
        "decision": "INCLUDE",
        "reason": "One outlet reported it.",
        "source_ids": ["A"],
        **CHAIN,
        "significance": {"exposure": 1, "consequence": 1, "immediacy": 1, "evidence": 3, "change": 0},
    }
    checked = check_selections({"selections": [row]}, {"A": {"evidence_confidence": "LOW"}}, {"A"})
    assert checked["selections"][0]["significance"]["evidence"] == 1


def test_a_controlled_field_is_rejected():
    with pytest.raises(ContractError, match="controlled"):
        check_selections(
            {"selections": [{"signal_id": "A", "decision": "EXCLUDE", "reason": "No.", "source_ids": ["A"], "severity": 3}]},
            {"A": {}},
            {"A"},
        )


def test_every_bad_selection_is_reported_together():
    rows = [
        {"signal_id": key, "decision": "WATCH", "reason": "Ranked.", "source_ids": [key], **{k: v for k, v in CHAIN.items() if k != "significance"}}
        for key in ("A", "B")
    ]
    with pytest.raises(ContractError) as caught:
        check_selections({"selections": rows}, {"A": {}, "B": {}}, {"A", "B"})
    assert "A: significance" in str(caught.value) and "B: significance" in str(caught.value)
