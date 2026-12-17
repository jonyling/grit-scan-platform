"""Accepted review misses and repository-safe proposal paths."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Mapping, Sequence

from grit.settings import ROOT

MISS_KINDS = frozenset({"KEYWORD_DROP", "RANK_REJECT", "REPORT_RETURN", "BAND_RULE_GAP"})
PROTECTED = (ROOT / "config", ROOT / "grit", ROOT / "specs")


def as_miss(row: Mapping[str, Any]) -> dict[str, Any]:
    """A miss as the next run receives it. A rejection is not a new fact about the world."""
    signal = row.get("signal_id")
    return {
        "kind": "MISS",
        "miss_id": row["miss_id"],
        "miss_kind": row["kind"],
        "profile_id": None,
        "source_ids": [signal] if isinstance(signal, str) and signal else [],
        "text": (
            f"Accepted miss ({row['kind']}), recorded by {row['recorded_by']}. {row['text']} "
            "This is a review correction, not a new fact about the world."
        ),
    }


def propose_changes(misses: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """A review file of search words and notes taken from accepted misses. It does not change the repository."""
    keywords = [str(row["keyword"]).strip() for row in misses if str(row.get("keyword") or "").strip()]
    notes = [f"{row.get('kind')}: {str(row.get('text') or '')[:240]}" for row in misses]
    return {
        "proposed_keywords": list(dict.fromkeys(keywords)),
        "proposed_prompt_notes": notes,
        "apply": False,
        "note": "Review this file. Nothing in the repository was changed.",
    }


def assert_proposal_path(path: Path) -> Path:
    """A proposal file stays outside the rules, the code, and the specs."""
    resolved = path.expanduser().resolve()
    for banned in PROTECTED:
        if resolved == banned or banned in resolved.parents:
            raise ValueError("A proposal cannot be written into config, grit, or specs.")
    return resolved
