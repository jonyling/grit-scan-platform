"""The 4 December 2026 Group IT A-E score contract."""

from __future__ import annotations

import pytest

from grit.core.sharepoint_scoring import (
    confidence_score,
    priority_recommendation,
    relevancy_score,
    risk_score,
    scores,
)


def _record(**changes):
    return {
        "pack": "urs",
        "lane": "FEED",
        "tier": 3,
        "red": 0,
        "harm_verdict": "NOT_HIGH",
        "rung": "PERIMETER",
        "evidence_confidence": "MEDIUM",
        "link": {"canonical_lob": None, "involves": []},
        **changes,
    }


def test_risk_score_uses_raw_one_to_five_ratings() -> None:
    result = scores(_record(), likelihood_raw=4, impact_raw=3)
    assert (result.likelihood, result.impact, result.risk) == (0.8, 0.6, 0.48)
    assert risk_score(1, 5) == 0.2
    with pytest.raises(ValueError, match="integer from 1 to 5"):
        risk_score(0, 3)


@pytest.mark.parametrize(
    ("record", "expected", "evidence_class"),
    [
        (
            _record(
                lane="SPHERA",
                link={"canonical_lob": None, "involves": [{"cls": "STE", "strong": True}]},
            ),
            90,
            "SPHERA_ENTITY",
        ),
        (
            _record(
                link={
                    "canonical_lob": "Mobility Rail",
                    "involves": [{"cls": "Place", "strong": True}],
                }
            ),
            90,
            "COUNTRY_INDUSTRY",
        ),
        (
            _record(
                lane="SPHERA",
                link={
                    "canonical_lob": "Mobility Rail",
                    "involves": [{"cls": "Place", "strong": True}],
                },
            ),
            80,
            "COUNTRY_INDUSTRY",
        ),
        (_record(link={"canonical_lob": "Mobility Rail", "involves": []}), 70, "INDUSTRY"),
        (
            _record(
                lane="SPHERA",
                link={"canonical_lob": "Mobility Rail", "involves": []},
            ),
            65,
            "INDUSTRY",
        ),
        (
            _record(link={"canonical_lob": None, "involves": [{"cls": "Place", "strong": True}]}),
            20,
            "COUNTRY",
        ),
    ],
)
def test_relevancy_uses_the_guide_evidence_classes(record, expected, evidence_class) -> None:
    raw, actual_class, rationale, additional = relevancy_score(record)
    assert raw == expected and actual_class == evidence_class and rationale
    assert additional is False


def test_relevancy_applies_material_competitor_and_additional_information_rules() -> None:
    country_industry = _record(
        tier=2,
        link={
            "canonical_lob": "Mobility Rail",
            "involves": [{"cls": "Place", "strong": True}],
        },
    )
    assert relevancy_score(country_industry)[0] == 100

    competitor = _record(
        tier=4,
        rung="COMPETITOR",
        link={"canonical_lob": None, "involves": [{"cls": "Org", "strong": True}]},
    )
    assert relevancy_score(competitor)[0] == 70

    additional = _record(
        tier=4,
        priority={"significant": False},
        link={"canonical_lob": "Mobility Rail", "involves": []},
    )
    raw, evidence_class, rationale, marked = relevancy_score(additional)
    assert (raw, evidence_class, marked) == (40, "INDUSTRY", True)
    assert "Additional Information" in rationale


def test_ste_only_signals_leave_urs_relevancy_unavailable() -> None:
    raw, evidence_class, rationale, additional = relevancy_score(
        _record(
            pack="ste",
            link={
                "canonical_lob": "Mobility Rail",
                "involves": [{"cls": "Place", "strong": True}],
            },
        )
    )
    assert (raw, evidence_class, additional) == (None, "UNAVAILABLE", False)
    assert "No URS assessment" in rationale


@pytest.mark.parametrize(("label", "expected"), [("LOW", 0), ("MEDIUM", 0.5), ("HIGH", 1)])
def test_confidence_maps_the_assessment_label(label, expected) -> None:
    assert confidence_score(_record(evidence_confidence=label)) == (label, expected)


def test_priority_is_the_rounded_average_of_a_b_c() -> None:
    assert priority_recommendation(0.48, 0.7, 0.5) == 0.56
    with pytest.raises(ValueError, match="evidence_confidence"):
        confidence_score(_record(evidence_confidence=None))
