"""Sentence-boundary helpers shared by the report model and renderers."""

from __future__ import annotations

import re

_DOT_GUARD = "\ue100"
_ABBREVIATIONS = re.compile(
    r"\b(?:"
    r"No|Mr|Mrs|Ms|Dr|Prof|St|Sr|Jr|Mt|Gen|Lt|Col|Sgt|Capt|Gov|Sen|Rep|"
    r"vs|e\.g|i\.e|U\.S|U\.K|E\.U|S\.p\.A|Inc|Ltd|Co|Corp"
    r")\.",
    re.I,
)
_INITIALISM = re.compile(r"\b(?:[A-Z]\.\s*){1,}[A-Z]\.")
_BOUNDARY = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(\ue000])")
_ABBREVIATION_JOIN = re.compile(
    r"(\b(?:"
    r"No|Mr|Mrs|Ms|Dr|Prof|St|Sr|Jr|Mt|Gen|Lt|Col|Sgt|Capt|Gov|Sen|Rep|"
    r"vs|e\.g|i\.e|U\.S|U\.K|E\.U|S\.p\.A|Inc|Ltd|Co|Corp"
    r")\.)(?=[A-Z])",
    re.I,
)


def normalize_abbreviation_spacing(text: str) -> str:
    """Insert a missing word space after an abbreviation without treating it as a sentence boundary."""
    return _ABBREVIATION_JOIN.sub(r"\1 ", str(text or ""))


def split_sentences(text: str) -> list[str]:
    """Split ordinary prose without breaking common abbreviations, legal forms, or initialisms."""
    protected = normalize_abbreviation_spacing(text)

    def protect(match: re.Match[str]) -> str:
        return match.group(0).replace(".", _DOT_GUARD)

    protected = _INITIALISM.sub(protect, protected)
    protected = _ABBREVIATIONS.sub(protect, protected)
    return [
        sentence.strip().replace(_DOT_GUARD, ".")
        for sentence in re.split(_BOUNDARY, protected)
        if sentence.strip()
    ]
