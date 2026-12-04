"""Pure score calculations for the Group IT SharePoint workbook.

The daily assessment remains governed by the normal GRIT rules. This module
only normalizes the explicit Group IT handover fields documented in the
4 December 2026 scoring guide.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import asdict, dataclass
from typing import Any

CONFIDENCE_VALUES = {"LOW": 0.0, "MEDIUM": 0.5, "HIGH": 1.0}
MATERIAL_HARM = frozenset({"HIGH_NEGATIVE_IMPACT", "POTENTIAL_HIGH"})
ENTITY_CLASSES = frozenset({"STE", "Site", "Customer", "Supplier"})


@dataclass(frozen=True)
class GroupItScores:
    likelihood_raw: int
    likelihood: float
    impact_raw: int
    impact: float
    risk: float
    relevancy_raw: int | None
    relevancy: float | None
    relevancy_class: str
    relevancy_rationale: str
    confidence_label: str
    confidence: float
    material: bool
    additional_information: bool
    priority: float | None

    def as_record(self) -> dict[str, Any]:
        return asdict(self)


def rating(value: Any, field: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= 5:
        raise ValueError(f"{field} must be an integer from 1 to 5.")
    return value


def normalized_rating(value: Any, field: str) -> tuple[int, float]:
    raw = rating(value, field)
    return raw, round(raw / 5, 2)


def risk_score(likelihood_raw: int, impact_raw: int) -> float:
    return round((rating(likelihood_raw, "likelihood") * rating(impact_raw, "impact")) / 25, 2)


def _strong_involvements(record: Mapping[str, Any]) -> list[Mapping[str, Any]]:
    link = record.get("link") or {}
    return [
        item
        for item in link.get("involves") or []
        if isinstance(item, Mapping) and item.get("strong")
    ]


def _material(record: Mapping[str, Any]) -> bool:
    return (
        bool(record.get("red"))
        or int(record.get("tier") or 9) <= 2
        or str(record.get("harm_verdict") or "").upper() in MATERIAL_HARM
    )


def _relevancy_class(record: Mapping[str, Any]) -> str:
    link = record.get("link") or {}
    involved = _strong_involvements(record)
    lane = str(record.get("lane") or "").upper()
    entity = any(item.get("cls") in ENTITY_CLASSES for item in involved)
    country = any(item.get("cls") == "Place" for item in involved)
    industry = bool(link.get("canonical_lob"))
    competitor = (
        str(record.get("rung") or "").upper() == "COMPETITOR"
        and any(item.get("cls") == "Org" for item in involved)
    )
    if competitor:
        return "COMPETITOR"
    if lane == "SPHERA" and entity:
        return "SPHERA_ENTITY"
    if country and industry:
        return "COUNTRY_INDUSTRY"
    if industry:
        return "INDUSTRY"
    if country:
        return "COUNTRY"
    return "NONE"


def relevancy_score(record: Mapping[str, Any]) -> tuple[int | None, str, str, bool]:
    """Return raw score, evidence class, rationale and Additional Information status."""
    if str(record.get("pack") or "").lower() == "ste":
        return None, "UNAVAILABLE", "No URS assessment is available for this Group signal.", False
    lane = str(record.get("lane") or "").upper()
    sphera = lane == "SPHERA"
    evidence_class = _relevancy_class(record)
    bases = {
        "SPHERA_ENTITY": 90,
        "COUNTRY_INDUSTRY": 80 if sphera else 90,
        "INDUSTRY": 65 if sphera else 70,
        "COUNTRY": 20,
        "COMPETITOR": 70,
        "NONE": 0,
    }
    raw = bases[evidence_class]
    material = _material(record)
    if material:
        raw = min(100, raw + 10)
    competitor = evidence_class == "COMPETITOR"
    if competitor:
        raw = max(70, raw)
    additional_information = (
        bool(record.get("additional_information"))
        or str(record.get("handoff_status") or "").upper() == "ADDITIONAL_INFORMATION"
        or (
            int(record.get("tier") or 9) >= 4
            and "significant" in (record.get("priority") or {})
            and not bool((record.get("priority") or {}).get("significant"))
            and str(record.get("harm_verdict") or "").upper() in {"", "NOT_HIGH"}
        )
    )
    additional_information = not sphera and not material and not competitor and additional_information
    if additional_information:
        raw = min(raw, 40)
    reasons = {
        "SPHERA_ENTITY": "Sphera evidence matches a governed entity.",
        "COUNTRY_INDUSTRY": "Evidence names a governed country and qualifying industry.",
        "INDUSTRY": "Evidence matches a qualifying industry.",
        "COUNTRY": "Evidence names a governed country without a qualifying entity or industry.",
        "COMPETITOR": "A confirmed semantic competitor match establishes a minimum raw score of 70.",
        "NONE": "No governed URS entity, country or industry match is recorded.",
    }
    rationale = reasons[evidence_class]
    if material:
        rationale += " A material-event indicator adds 10 points."
    if additional_information:
        rationale += " Low-materiality external news is capped at 40 as Additional Information."
    return raw, evidence_class, rationale, additional_information


def confidence_score(record: Mapping[str, Any]) -> tuple[str, float]:
    label = str(record.get("evidence_confidence") or "").strip().upper()
    if label not in CONFIDENCE_VALUES:
        raise ValueError("evidence_confidence must be LOW, MEDIUM or HIGH.")
    return label, CONFIDENCE_VALUES[label]


def priority_recommendation(risk: float, relevancy: float, confidence: float) -> float:
    return round((float(risk) + float(relevancy) + float(confidence)) / 3, 2)


def scores(record: Mapping[str, Any], *, likelihood_raw: Any, impact_raw: Any) -> GroupItScores:
    raw_likelihood, likelihood = normalized_rating(likelihood_raw, "likelihood_raw")
    raw_impact, impact = normalized_rating(impact_raw, "impact_raw")
    risk = risk_score(raw_likelihood, raw_impact)
    raw_relevance, relevance_class, relevance_rationale, additional = relevancy_score(record)
    relevance = round(raw_relevance / 100, 2) if raw_relevance is not None else None
    confidence_label, confidence = confidence_score(record)
    return GroupItScores(
        likelihood_raw=raw_likelihood,
        likelihood=likelihood,
        impact_raw=raw_impact,
        impact=impact,
        risk=risk,
        relevancy_raw=raw_relevance,
        relevancy=relevance,
        relevancy_class=relevance_class,
        relevancy_rationale=relevance_rationale,
        confidence_label=confidence_label,
        confidence=confidence,
        material=_material(record),
        additional_information=additional,
        priority=priority_recommendation(risk, relevance, confidence) if relevance is not None else None,
    )
