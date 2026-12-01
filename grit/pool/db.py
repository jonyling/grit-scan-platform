"""The signal pool: a SQLite store shaped like the Dataverse model.

Every stage reads and writes through this class. It holds no rule. A judgement arrives already computed by a
deterministic function or proposed by an agent, and the pool records it with its inputs.
"""

from __future__ import annotations

import hashlib
import json
import sqlite3
from contextlib import contextmanager
from dataclasses import asdict, is_dataclass
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Iterator, Mapping, Sequence

from grit.settings import db_path

SCHEMA = Path(__file__).with_name("schema.sql")
# Columns added after a table was first created. CREATE TABLE IF NOT EXISTS does not add them to an existing pool.
MIGRATIONS = {
    "weekly_reports": {"selection_hash": "TEXT NOT NULL DEFAULT ''"},
    "watchpoint_updates": {"cycles_before": "INTEGER NOT NULL DEFAULT 0"},
    "management_requests": {
        "pack": "TEXT",
        "queries_json": "TEXT NOT NULL DEFAULT '[]'",
        "source": "TEXT",
        "scope_packs_json": "TEXT NOT NULL DEFAULT '[]'",
        "expires_on": "TEXT",
    },
    "condition_assessments": {"implication": "TEXT", "options_json": "TEXT NOT NULL DEFAULT '[]'", "opportunity": "TEXT", "counter_indicator": "TEXT"},
    "assessments": {"source_band": "TEXT", "outlets_json": "TEXT NOT NULL DEFAULT '[]'"},
    "red_decisions": {"trigger_id": "TEXT"},
    "exposure_checks": {"lesson": "TEXT"},
}
_JSON_SUFFIX = "_json"
# Schema defaults and call-site shapes: empty recovered cells become these instead of crashing json.loads("").
_JSON_LIST_COLUMNS = frozenset({
    "blockers_json", "citations_json", "condition_ids_json", "entity_ids_json", "event_ids_json",
    "exposure_json", "indicators_json", "keywords_json", "options_json", "outlets_json", "problems_json",
    "queries_json", "quotes_json", "recipients_json", "risk_theme_ids_json", "risk_cascade_json",
    "routed_json", "scope_packs_json", "signal_ids_json", "source_ids_json", "themes_json",
    "uncertainties_json", "vector_json", "violations_json",
})


def _loads_json(column: str, value: str) -> Any:
    """Parse a *_json cell. Blank strings (seen after sqlite .recover) become [] or {}."""
    text = value.strip()
    if not text:
        if column in _JSON_LIST_COLUMNS or column.endswith("_ids_json"):
            return []
        return {}
    return json.loads(text)


def reviewed_links(row: dict[str, Any]) -> dict[str, Any]:
    """Apply the reviewed risk_ids. A link the agents removed leaves condition_ids, together with the cascade entries
    and strong theme that trace only to it. Every other entry stands, so a pack whose conditions are not themes keeps
    its cascade. A link the agents added from the register joins condition_ids. Without risk_ids the deterministic links
    stand. The keyword links stay in keyword_condition_ids."""
    kept = (row.get("editorial") or {}).get("risk_ids")
    if not isinstance(kept, list):
        return row
    keep = {str(item) for item in kept}
    links = [str(item) for item in row.get("condition_ids") or []]
    removed = {item for item in links if item not in keep}
    added = [str(item) for item in kept if str(item) not in links]
    if not removed:
        return {**row, "keyword_condition_ids": links, "condition_ids": [*links, *added]}

    def traces(hit: Mapping[str, Any], ids: set[str]) -> bool:
        risk_id, matched = str(hit.get("risk_id") or ""), str(hit.get("matched") or "")
        return any(item == risk_id or (risk_id and item.endswith("-" + risk_id)) or matched.startswith(item + " ") for item in ids)

    themes = [{**item, "strong": False, "reviewed_out": True}
              if isinstance(item, Mapping) and item.get("strong") and str(item.get("theme_id")) in removed else item
              for item in row.get("themes") or []]
    return {**row, "keyword_condition_ids": links, "condition_ids": [*(item for item in links if item in keep), *added],
            "risk_cascade": [hit for hit in row.get("risk_cascade") or [] if traces(hit, keep) or not traces(hit, removed)],
            "themes": themes}


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")


def signal_id_for(url: str) -> str:
    """A signal id from its canonical URL. The same page always has the same id."""
    return "SIG-" + hashlib.sha256(url.encode("utf-8")).hexdigest()[:16]


def _profile_packs() -> dict[str, tuple[str, ...]]:
    from grit.profiles import _load_json_profiles
    from grit.settings import PROFILES_DIR

    try:
        return {profile_id: profile.packs for profile_id, profile in _load_json_profiles(PROFILES_DIR).items()}
    except (OSError, ValueError):
        return {}


def _dump(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, default=str)


def _row(row: sqlite3.Row) -> dict[str, Any]:
    record: dict[str, Any] = {}
    for key in row.keys():
        value = row[key]
        if key.endswith(_JSON_SUFFIX) and isinstance(value, str):
            record[key[: -len(_JSON_SUFFIX)]] = _loads_json(key, value)
        else:
            record[key] = value
    return record


def _encode(row: Mapping[str, Any]) -> dict[str, Any]:
    """A value for a *_json column may be a Python object. It is stored as sorted JSON."""
    out: dict[str, Any] = {}
    for key, value in row.items():
        if key.endswith(_JSON_SUFFIX):
            out[key] = value if isinstance(value, str) else _dump(value)
        else:
            out[key] = value
    return out


class Pool:
    def __init__(self, path: Path | str | None = None) -> None:
        self.path = Path(path) if path is not None else db_path()
        if str(self.path) != ":memory:":
            self.path.parent.mkdir(parents=True, exist_ok=True)
        # The UI and a weekly run can share the file. Wait for the other connection's lock instead of failing after 5 s.
        self.conn = sqlite3.connect(str(self.path), check_same_thread=False, timeout=120)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.executescript(SCHEMA.read_text(encoding="utf-8"))
        for table, columns in MIGRATIONS.items():
            present = {row[1] for row in self.conn.execute(f"PRAGMA table_info({table})")}
            for column, definition in columns.items():
                if column not in present:
                    self.conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
        self._migrate_misses_band_rule_gap()
        self.conn.commit()

    def _migrate_misses_band_rule_gap(self) -> None:
        """Existing pools keep the pre-P2 misses CHECK; rebuild when BAND_RULE_GAP is absent."""
        row = self.conn.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'misses'").fetchone()
        sql = (row[0] if row else "") or ""
        if "BAND_RULE_GAP" in sql:
            return
        self.conn.execute("ALTER TABLE misses RENAME TO misses_pre_p2")
        self.conn.execute(
            """CREATE TABLE misses (
                miss_row_id   INTEGER PRIMARY KEY AUTOINCREMENT,
                pack          TEXT NOT NULL,
                miss_id       TEXT NOT NULL,
                kind          TEXT NOT NULL CHECK (kind IN ('KEYWORD_DROP', 'RANK_REJECT', 'REPORT_RETURN', 'BAND_RULE_GAP')),
                text          TEXT NOT NULL,
                keyword       TEXT,
                signal_id     TEXT,
                recorded_by   TEXT NOT NULL,
                recorded_at   TEXT NOT NULL
            )"""
        )
        self.conn.execute(
            """INSERT INTO misses (miss_row_id, pack, miss_id, kind, text, keyword, signal_id, recorded_by, recorded_at)
               SELECT miss_row_id, pack, miss_id, kind, text, keyword, signal_id, recorded_by, recorded_at FROM misses_pre_p2"""
        )
        self.conn.execute("DROP TABLE misses_pre_p2")
        self.conn.execute("CREATE INDEX IF NOT EXISTS misses_by_pack ON misses (pack, miss_row_id)")
        # Recreate append-only triggers dropped with the old table.
        self.conn.execute(
            """CREATE TRIGGER IF NOT EXISTS misses_no_update BEFORE UPDATE ON misses
               BEGIN SELECT RAISE(ABORT, 'misses is append-only'); END"""
        )
        self.conn.execute(
            """CREATE TRIGGER IF NOT EXISTS misses_no_delete BEFORE DELETE ON misses
               BEGIN SELECT RAISE(ABORT, 'misses is append-only'); END"""
        )

    def close(self) -> None:
        self.conn.close()

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        try:
            yield self.conn
            self.conn.commit()
        except Exception:
            self.conn.rollback()
            raise

    # Generic access -------------------------------------------------------------------------------------------

    def rows(self, sql: str, params: Sequence[Any] = ()) -> list[dict[str, Any]]:
        return [_row(row) for row in self.conn.execute(sql, params).fetchall()]

    def one(self, sql: str, params: Sequence[Any] = ()) -> dict[str, Any] | None:
        row = self.conn.execute(sql, params).fetchone()
        return _row(row) if row is not None else None

    def insert(self, table: str, row: Mapping[str, Any], *, replace: bool = False) -> int:
        encoded = _encode(row)
        columns = ", ".join(encoded)
        marks = ", ".join("?" for _ in encoded)
        verb = "INSERT OR REPLACE" if replace else "INSERT"
        with self.transaction() as conn:
            cursor = conn.execute(f"{verb} INTO {table} ({columns}) VALUES ({marks})", tuple(encoded.values()))
        return int(cursor.lastrowid or 0)

    def upsert(self, table: str, row: Mapping[str, Any], keys: Sequence[str]) -> None:
        encoded = _encode(row)
        columns = ", ".join(encoded)
        marks = ", ".join("?" for _ in encoded)
        updates = ", ".join(f"{column} = excluded.{column}" for column in encoded if column not in keys) or f"{keys[0]} = excluded.{keys[0]}"
        with self.transaction() as conn:
            conn.execute(
                f"INSERT INTO {table} ({columns}) VALUES ({marks}) ON CONFLICT ({', '.join(keys)}) DO UPDATE SET {updates}",
                tuple(encoded.values()),
            )

    # Runs -----------------------------------------------------------------------------------------------------

    def start_run(self, run_id: str, *, run_date: str, pack: str, kind: str, config: Mapping[str, Any] | None = None) -> dict[str, Any]:
        self.upsert(
            "runs",
            {"run_id": run_id, "run_date": run_date, "pack": pack, "kind": kind, "status": "STARTED", "started_at": utc_now(), "config_json": dict(config or {})},
            ["run_id"],
        )
        return self.run(run_id) or {}

    def finish_run(self, run_id: str, status: str = "COMPLETE", notes: str | None = None) -> None:
        with self.transaction() as conn:
            conn.execute("UPDATE runs SET status = ?, finished_at = ?, notes = COALESCE(?, notes) WHERE run_id = ?", (status, utc_now(), notes, run_id))

    def update_run_config(self, run_id: str, **values: Any) -> None:
        """Merge values into a run's config record, such as the validated bottom line."""
        current = (self.run(run_id) or {}).get("config") or {}
        with self.transaction() as conn:
            conn.execute("UPDATE runs SET config_json = ? WHERE run_id = ?", (_dump({**current, **values}), run_id))

    def run(self, run_id: str) -> dict[str, Any] | None:
        return self.one("SELECT * FROM runs WHERE run_id = ?", (run_id,))

    def latest_run(self, pack: str | None = None, *, before: str | None = None, kind: str | None = None) -> dict[str, Any] | None:
        clauses, params = ["status = 'COMPLETE'"], []
        if pack:
            clauses.append("pack = ?")
            params.append(pack)
        if kind:
            clauses.append("kind = ?")
            params.append(kind)
        if before:
            clauses.append("run_date < ?")
            params.append(before)
        return self.one(f"SELECT * FROM runs WHERE {' AND '.join(clauses)} ORDER BY run_date DESC, started_at DESC LIMIT 1", params)

    # Signals --------------------------------------------------------------------------------------------------

    def add_signal(self, *, url: str, title: str, text: str, publisher: str | None, published_at: str | None, lane: str, content_hash: str, seen_at: str | None = None) -> str:
        """Insert a page or refresh its last-seen time. The first text seen is kept, so a signal's facts do not drift.
        Different text with a later stated publication day is kept as a revision. A snippet that only varies by query is not."""
        signal_id = signal_id_for(url)
        now = seen_at or utc_now()
        existing = self.one("SELECT signal_id, text, published_at FROM signals WHERE signal_id = ?", (signal_id,))
        with self.transaction() as conn:
            if existing:
                conn.execute("UPDATE signals SET last_seen_at = ? WHERE signal_id = ?", (now, signal_id))
                latest = conn.execute("SELECT MAX(published_at) FROM signal_revisions WHERE signal_id = ?", (signal_id,)).fetchone()[0]
                newer = str(published_at or "")[:10] > str(latest or existing["published_at"] or "")[:10]
                if newer and existing["published_at"] and (text or "").strip() and text != existing["text"]:
                    conn.execute("INSERT OR IGNORE INTO signal_revisions (signal_id, content_hash, title, text, published_at, seen_at) VALUES (?,?,?,?,?,?)",
                                 (signal_id, content_hash, title, text, published_at, now))
            else:
                conn.execute(
                    "INSERT INTO signals (signal_id, url, title, publisher, published_at, lane, text, content_hash, first_seen_at, last_seen_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                    (signal_id, url, title, publisher, published_at, lane, text or "", content_hash, now, now),
                )
        return signal_id

    def latest_revision(self, signal_id: str, *, by: str | None = None) -> dict[str, Any] | None:
        """The newest revision of a page seen on or before the date `by` (YYYY-MM-DD), or ever when `by` is None."""
        return self.one("SELECT * FROM signal_revisions WHERE signal_id = ? AND (? IS NULL OR substr(seen_at, 1, 10) <= ?) "
                        "ORDER BY seen_at DESC, content_hash LIMIT 1", (signal_id, by, by))

    def add_sighting(self, signal_id: str, run_id: str, *, query_id: str, query: str, lane: str | None, target_id: str | None, rank: int | None) -> None:
        self.insert(
            "sightings",
            {"signal_id": signal_id, "run_id": run_id, "query_id": query_id, "query": query, "lane": lane, "target_id": target_id, "rank": rank},
            replace=True,
        )

    def record_search(self, run_id: str, *, query_id: str, engine: str, query: str, lane: str | None, target_id: str | None,
                      canonical_lob: str | None, results: int, fetched_at: str) -> None:
        """An answered planned search, including one with no results. A failed search is not recorded."""
        self.insert("searches", {"run_id": run_id, "query_id": query_id, "engine": engine, "query": query, "lane": lane, "target_id": target_id,
                                 "canonical_lob": canonical_lob, "results": int(results), "fetched_at": fetched_at}, replace=True)

    def record_search_attempt(
        self,
        run_id: str,
        *,
        query_id: str,
        engine: str,
        query: str,
        lane: str | None,
        target_id: str | None,
        canonical_lob: str | None,
        sent_query: str,
        attempt_no: int,
        outcome: str,
        http_status: int | None,
        error: str | None,
        attempted_at: str,
    ) -> None:
        """Record every outbound request. Unlike searches, failed requests remain in this append-only audit."""
        self.insert("search_attempts", {
            "run_id": run_id, "query_id": query_id, "engine": engine, "query": query, "lane": lane,
            "target_id": target_id, "canonical_lob": canonical_lob, "sent_query": sent_query,
            "attempt_no": int(attempt_no), "outcome": outcome, "http_status": http_status,
            "error": error, "attempted_at": attempted_at,
        })

    def search_attempts(self, run_id: str) -> list[dict[str, Any]]:
        return self.rows("SELECT * FROM search_attempts WHERE run_id = ? ORDER BY attempt_id", (run_id,))

    def answered_searches(self, run_id: str) -> list[dict[str, Any]]:
        """One row per answered planned query: the search ledger, plus sightings from runs recorded before the ledger.
        A history lookup, an approved internal record or a covered pack's signal is not a search, so it never counts."""
        rows = {row["query_id"]: row for row in self.rows(
            "SELECT query_id, query, lane, target_id, canonical_lob, SUM(results) AS results FROM searches WHERE run_id = ? GROUP BY query_id", (run_id,))}
        for row in self.rows("SELECT query_id, MIN(query) AS query, MIN(lane) AS lane, MIN(target_id) AS target_id, COUNT(*) AS results "
                             "FROM sightings WHERE run_id = ? AND COALESCE(lane, '') NOT IN ('HISTORICAL_EVIDENCE', 'HUMAN_APPROVED', 'COVERED_BY_CHILD') "
                             "GROUP BY query_id", (run_id,)):
            rows.setdefault(row["query_id"], {**row, "canonical_lob": None})
        return list(rows.values())

    def signal(self, signal_id: str) -> dict[str, Any] | None:
        return self.one("SELECT * FROM signals WHERE signal_id = ?", (signal_id,))

    def signals_for_run(self, run_id: str) -> list[dict[str, Any]]:
        return self.rows(
            "SELECT DISTINCT s.* FROM signals s JOIN sightings g ON g.signal_id = s.signal_id WHERE g.run_id = ? ORDER BY s.published_at DESC, s.signal_id",
            (run_id,),
        )

    def sightings(self, run_id: str, signal_id: str | None = None) -> list[dict[str, Any]]:
        if signal_id:
            return self.rows("SELECT * FROM sightings WHERE run_id = ? AND signal_id = ? ORDER BY rank", (run_id, signal_id))
        return self.rows("SELECT * FROM sightings WHERE run_id = ? ORDER BY query_id, rank", (run_id,))

    def set_doc_type(self, signal_id: str, doc_type: str) -> None:
        with self.transaction() as conn:
            conn.execute("UPDATE signals SET doc_type = ? WHERE signal_id = ?", (doc_type, signal_id))

    # Vectors --------------------------------------------------------------------------------------------------

    def put_vector(self, signal_id: str, *, model: str, task: str, dimensions: int, text_hash: str, vector: Sequence[float]) -> None:
        self.insert(
            "vectors",
            {"signal_id": signal_id, "model": model, "task": task, "dimensions": dimensions, "text_hash": text_hash, "vector_json": list(vector)},
            replace=True,
        )

    def vectors(self, signal_ids: Iterable[str], *, model: str, task: str, dimensions: int) -> dict[str, list[float]]:
        ids = list(signal_ids)
        found: dict[str, list[float]] = {}
        for start in range(0, len(ids), 500):
            chunk = ids[start : start + 500]
            marks = ", ".join("?" for _ in chunk)
            for row in self.rows(
                f"SELECT signal_id, vector_json FROM vectors WHERE model = ? AND task = ? AND dimensions = ? AND signal_id IN ({marks})",
                (model, task, dimensions, *chunk),
            ):
                found[row["signal_id"]] = row["vector"]
        return found

    # Assessments ----------------------------------------------------------------------------------------------

    def save_assessment(self, row: Mapping[str, Any]) -> None:
        self.upsert("assessments", {"assessed_at": utc_now(), **row}, ["signal_id", "run_id", "pack"])

    def assessments(self, run_id: str, *, kept_only: bool = False) -> list[dict[str, Any]]:
        where = "AND a.decision = 'KEEP'" if kept_only else ""
        return self.rows(
            f"""SELECT a.*, s.title, s.url, s.publisher, s.published_at, s.text, s.lane, s.doc_type
                FROM assessments a JOIN signals s ON s.signal_id = a.signal_id
                WHERE a.run_id = ? {where}
                ORDER BY COALESCE(a.tier, 9), a.red DESC, s.published_at DESC, a.signal_id""",
            (run_id,),
        )

    def weekly_assessments(self, run_id: str, *, include_excluded: bool = False) -> list[dict[str, Any]]:
        """Effective editorial selection. The deterministic rows are never overwritten."""
        run = self.run(run_id) or {}
        if (run.get("config") or {}).get("weekly_mode") != "reasoned":
            return self.assessments(run_id, kept_only=True)
        state = self.one("SELECT * FROM weekly_runs WHERE run_id = ?", (run_id,))
        if state is None:
            raise ValueError(f"{run_id}: weekly editorial selection has not run.")
        selected = self.rows(
            """SELECT w.* FROM weekly_selections w
               WHERE w.run_id = ? AND w.version = ? AND w.selection_id = (
                 SELECT MAX(s.selection_id) FROM weekly_selections s
                 WHERE s.run_id = w.run_id AND s.version = w.version AND s.signal_id = w.signal_id)""",
            (run_id, state["version"]),
        )
        by_id = {row["signal_id"]: row["selection"] for row in selected}
        baseline = self.assessments(run_id)
        if {row["signal_id"] for row in self.signals_for_run(run_id)} - {row["signal_id"] for row in baseline}:
            raise ValueError(f"{run_id}: candidates are missing deterministic assessments.")
        if set(by_id) != {row["signal_id"] for row in baseline}:
            raise ValueError(f"{run_id}: incomplete weekly editorial coverage.")
        return [
            reviewed_links({**row, "baseline_decision": row["decision"], "editorial": by_id[row["signal_id"]]})
            for row in baseline
            if include_excluded or by_id[row["signal_id"]]["decision"] in {"INCLUDE", "WATCH"}
        ]

    # Layer 1 and Layer 5 --------------------------------------------------------------------------------------

    def save_condition(self, row: Mapping[str, Any]) -> None:
        self.upsert("condition_assessments", row, ["run_id", "condition_id"])

    def conditions(self, run_id: str) -> list[dict[str, Any]]:
        return self.rows("SELECT * FROM condition_assessments WHERE run_id = ? ORDER BY condition_id", (run_id,))

    def save_exposure_check(self, row: Mapping[str, Any]) -> None:
        self.upsert("exposure_checks", row, ["run_id", "item_type", "item_id"])

    def exposure_checks(self, run_id: str) -> list[dict[str, Any]]:
        return self.rows("SELECT * FROM exposure_checks WHERE run_id = ? ORDER BY item_type, item_id", (run_id,))

    def add_qa(self, run_id: str, *, item: str, correction: str, prior: str | None = None, source_ids: Sequence[str] = (), origin: str = "CRITIC") -> None:
        self.insert("qa_log", {"run_id": run_id, "item": item, "prior": prior, "correction": correction, "source_ids_json": list(source_ids), "origin": origin})

    def qa_log(self, run_id: str) -> list[dict[str, Any]]:
        return self.rows("SELECT * FROM qa_log WHERE run_id = ? ORDER BY qa_id", (run_id,))

    def clear_check_qa(self, run_id: str) -> int:
        """Drop the run's withheld-draft entries (origin CHECK) before the drafting stages run again, so the QA log
        lists only what the latest drafts withheld. The execution log keeps every earlier call."""
        with self.transaction() as conn:
            return conn.execute("DELETE FROM qa_log WHERE run_id = ? AND origin = 'CHECK'", (run_id,)).rowcount

    # Watchpoints ----------------------------------------------------------------------------------------------

    def watchpoints(self, pack: str, *, open_only: bool = True) -> list[dict[str, Any]]:
        where = "AND status != 'CLOSED'" if open_only else ""
        return self.rows(f"SELECT * FROM watchpoints WHERE pack = ? {where} ORDER BY opened_on, watchpoint_id", (pack,))

    def watchpoint_updates(self, run_id: str) -> list[dict[str, Any]]:
        return self.rows("SELECT * FROM watchpoint_updates WHERE run_id = ?", (run_id,))

    # Findings -------------------------------------------------------------------------------------------------

    def save_finding(self, run_id: str, card: Mapping[str, Any], signal_id: str) -> None:
        self.upsert(
            "findings",
            {
                "finding_id": card["finding_id"], "run_id": run_id, "signal_id": signal_id,
                "confidence": ((card.get("q6") or {}).get("level")), "status": card.get("status") or "DRAFT_FOR_REVIEW", "card_json": dict(card),
            },
            ["run_id", "finding_id"],
        )

    def findings(self, run_id: str) -> list[dict[str, Any]]:
        return self.rows("SELECT * FROM findings WHERE run_id = ? ORDER BY finding_id", (run_id,))

    # Feedback and requests ------------------------------------------------------------------------------------

    def add_feedback(self, profile_id: str, signal_id: str, decision: str, rationale: str | None = None) -> int:
        if decision not in {"APPROVE", "REJECT", "WATCH"}:
            raise ValueError(f"Unknown feedback decision: {decision}")
        return self.insert("feedback", {"profile_id": profile_id, "signal_id": signal_id, "decision": decision, "rationale": rationale, "submitted_at": utc_now()})

    def feedback(self, profile_id: str | None = None) -> list[dict[str, Any]]:
        if profile_id:
            return self.rows("SELECT * FROM feedback WHERE profile_id = ? ORDER BY feedback_id", (profile_id,))
        return self.rows("SELECT * FROM feedback ORDER BY feedback_id")

    def latest_decisions(self, profile_id: str | None = None) -> dict[tuple[str, str], str]:
        """The latest decision per reader and signal. A later decision replaces an earlier one."""
        latest: dict[tuple[str, str], str] = {}
        for row in self.feedback(profile_id):
            latest[(row["profile_id"], row["signal_id"])] = row["decision"]
        return latest

    def latest_assessments(self, signal_ids: Iterable[str]) -> dict[str, dict[str, Any]]:
        """The most recent assessment of each signal, across runs. Memory needs the features of signals from earlier weeks."""
        found: dict[str, dict[str, Any]] = {}
        ids = list(dict.fromkeys(signal_ids))
        for start in range(0, len(ids), 500):
            chunk = ids[start : start + 500]
            marks = ", ".join("?" for _ in chunk)
            for row in self.rows(
                f"""SELECT a.*, s.title, s.url, s.publisher, s.published_at FROM assessments a JOIN signals s ON s.signal_id = a.signal_id
                    WHERE a.signal_id IN ({marks}) ORDER BY a.assessed_at""",
                tuple(chunk),
            ):
                found[row["signal_id"]] = row
        return found

    def record_red_decision(self, *, pack: str, signal_id: str, decision: str, impact: str, decided_by: str,
                            trigger_id: str | None = None) -> dict[str, Any]:
        """trigger_id: the RED trigger that happened (URS methodology, section 14). The CLI requires it to confirm."""
        if decision not in {"CONFIRMED", "NOT_CONFIRMED"}:
            raise ValueError("A RED decision is CONFIRMED or NOT_CONFIRMED.")
        if not impact.strip() or not decided_by.strip():
            raise ValueError("A RED decision needs the impact and the name of the person deciding.")
        row = {"pack": pack, "signal_id": signal_id, "decision": decision, "impact": impact.strip(), "decided_by": decided_by.strip(),
               "decided_at": utc_now(), "trigger_id": trigger_id}
        row["decision_id"] = self.insert("red_decisions", row)
        return row

    def red_decisions(self, pack: str) -> dict[str, dict[str, Any]]:
        """The standing R&A decision on each RED candidate of a pack, keyed by signal id."""
        found: dict[str, dict[str, Any]] = {}
        for row in self.rows("SELECT * FROM red_decisions WHERE pack = ? ORDER BY decision_id", (pack,)):
            found[row["signal_id"]] = row
        return found

    def record_correction(self, *, pack: str, earlier: str, why: str, corrected: str, source: str, recorded_by: str,
                          update_old: str | None = None, phrase: str | None = None) -> dict[str, Any]:
        """Add a correction to a pack's corrections ledger (URS methodology, section 22)."""
        values = {"earlier": earlier, "why": why, "corrected": corrected, "source": source, "recorded_by": recorded_by}
        missing = [key for key, value in values.items() if not (value or "").strip()]
        if missing:
            raise ValueError("A correction needs " + ", ".join(missing) + ".")
        count = (self.one("SELECT COUNT(*) AS n FROM corrections WHERE pack = ? AND action = 'RECORDED'", (pack,)) or {}).get("n") or 0
        row = {"pack": pack, "correction_id": f"COR-{pack}-{count + 1:03d}", "action": "RECORDED",
               **{key: value.strip() for key, value in values.items()},
               "update_old": (update_old or "").strip() or None, "phrase": (phrase or "").strip() or None, "recorded_at": utc_now()}
        row["entry_id"] = self.insert("corrections", row)
        return row

    def close_correction(self, *, pack: str, correction_id: str, closed_by: str, reason: str) -> dict[str, Any]:
        """Stop carrying a correction forward. The correction itself stays in the ledger."""
        if not closed_by.strip() or not reason.strip():
            raise ValueError("Closing a correction needs your name and the reason.")
        if not any(row["correction_id"] == correction_id for row in self.corrections(pack)):
            raise ValueError(f"{correction_id} is not an open correction of {pack}.")
        row = {"pack": pack, "correction_id": correction_id, "action": "CLOSED", "recorded_by": closed_by.strip(),
               "recorded_at": utc_now(), "note": reason.strip()}
        row["entry_id"] = self.insert("corrections", row)
        return row

    def corrections(self, pack: str, *, include_closed: bool = False) -> list[dict[str, Any]]:
        """A pack's corrections, oldest first. Each closed one carries closed_by, closed_at and close_reason."""
        found: dict[str, dict[str, Any]] = {}
        for row in self.rows("SELECT * FROM corrections WHERE pack = ? ORDER BY entry_id", (pack,)):
            if row["action"] == "RECORDED":
                found[row["correction_id"]] = {**row, "closed_by": None, "closed_at": None, "close_reason": None}
            elif row["correction_id"] in found:
                found[row["correction_id"]].update(closed_by=row["recorded_by"], closed_at=row["recorded_at"], close_reason=row["note"])
        return [row for row in found.values() if include_closed or not row["closed_at"]]

    def record_miss(self, *, pack: str, kind: str, text: str, recorded_by: str, keyword: str | None = None,
                    signal_id: str | None = None) -> dict[str, Any]:
        """Record a review miss a named person accepted. The next run can read it. It does not change a score."""
        if kind not in {"KEYWORD_DROP", "RANK_REJECT", "REPORT_RETURN", "BAND_RULE_GAP"}:
            raise ValueError("A miss kind is KEYWORD_DROP, RANK_REJECT, REPORT_RETURN, or BAND_RULE_GAP.")
        if not text.strip() or not recorded_by.strip():
            raise ValueError("A miss needs the text and your name.")
        count = (self.one("SELECT COUNT(*) AS n FROM misses WHERE pack = ?", (pack,)) or {}).get("n") or 0
        row = {"pack": pack, "miss_id": f"MISS-{pack}-{count + 1:03d}", "kind": kind, "text": text.strip(),
               "keyword": (keyword or "").strip() or None, "signal_id": (signal_id or "").strip() or None,
               "recorded_by": recorded_by.strip(), "recorded_at": utc_now()}
        row["miss_row_id"] = self.insert("misses", row)
        return row

    def misses(self, pack: str) -> list[dict[str, Any]]:
        """A pack's accepted misses, oldest first."""
        return self.rows("SELECT * FROM misses WHERE pack = ? ORDER BY miss_row_id", (pack,))

    # Band challenges (ranking quality P2) ---------------------------------------------------------------------

    def append_band_challenge(
        self,
        *,
        challenge_id: str,
        run_id: str,
        signal_id: str,
        band: str,
        challenged_band: str,
        challenge_reason: str,
        status: str,
        override_rule_id: str | None = None,
        package_id: str | None = None,
        package_version: int | None = None,
        decided_by: str | None = None,
        decided_at: str | None = None,
        decision_note: str | None = None,
        detail: Mapping[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Append a band-challenge row. Latest row per challenge_id is the standing status."""
        row = {
            "challenge_id": challenge_id,
            "run_id": run_id,
            "signal_id": signal_id,
            "package_id": package_id,
            "package_version": package_version,
            "band": band,
            "challenged_band": challenged_band,
            "challenge_reason": challenge_reason,
            "override_rule_id": override_rule_id,
            "status": status,
            "challenge_json": dict(detail or {}),
            "created_at": utc_now(),
            "decided_by": decided_by,
            "decided_at": decided_at,
            "decision_note": decision_note,
        }
        row["challenge_row_id"] = self.insert("band_challenges", row)
        return row

    def band_challenge(self, run_id: str, signal_id: str) -> dict[str, Any] | None:
        """Latest challenge status for a run and signal, or None."""
        return self.one(
            """SELECT * FROM band_challenges WHERE run_id = ? AND signal_id = ?
               ORDER BY challenge_row_id DESC LIMIT 1""",
            (run_id, signal_id),
        )

    def band_challenge_by_id(self, challenge_id: str) -> dict[str, Any] | None:
        """Latest row for a challenge_id."""
        return self.one(
            """SELECT * FROM band_challenges WHERE challenge_id = ?
               ORDER BY challenge_row_id DESC LIMIT 1""",
            (challenge_id,),
        )

    def band_challenges_for_package(
        self, package_id: str, version: int, *, open_only: bool = False
    ) -> list[dict[str, Any]]:
        """Latest status per challenge_id for a package version."""
        rows = self.rows(
            """SELECT * FROM band_challenges WHERE package_id = ? AND package_version = ?
               ORDER BY challenge_row_id""",
            (package_id, version),
        )
        latest: dict[str, dict[str, Any]] = {}
        for row in rows:
            latest[row["challenge_id"]] = row
        found = list(latest.values())
        if open_only:
            found = [row for row in found if row["status"] == "OPEN"]
        return sorted(found, key=lambda row: (row.get("band") or "", row.get("signal_id") or ""))

    def open_band_challenges(self, run_id: str) -> list[dict[str, Any]]:
        """OPEN challenges for a run (latest status per signal)."""
        rows = self.rows(
            "SELECT * FROM band_challenges WHERE run_id = ? ORDER BY challenge_row_id",
            (run_id,),
        )
        latest: dict[str, dict[str, Any]] = {}
        for row in rows:
            latest[row["signal_id"]] = row
        return [row for row in latest.values() if row["status"] == "OPEN"]

    def band_challenges_latest(
        self, *, pack: str | None = None, run_id: str | None = None
    ) -> list[dict[str, Any]]:
        """Latest standing status per challenge_id, optionally scoped to a pack or run."""
        if run_id:
            rows = self.rows(
                "SELECT * FROM band_challenges WHERE run_id = ? ORDER BY challenge_row_id",
                (run_id,),
            )
        elif pack:
            rows = self.rows(
                """SELECT c.* FROM band_challenges c
                   JOIN runs r ON r.run_id = c.run_id
                   WHERE r.pack = ?
                   ORDER BY c.challenge_row_id""",
                (pack,),
            )
        else:
            rows = self.rows("SELECT * FROM band_challenges ORDER BY challenge_row_id")
        latest: dict[str, dict[str, Any]] = {}
        for row in rows:
            latest[row["challenge_id"]] = row
        return sorted(
            latest.values(),
            key=lambda row: (row.get("run_id") or "", row.get("signal_id") or "", row.get("challenge_id") or ""),
        )

    def assessment_band_rows(
        self, *, pack: str | None = None, run_id: str | None = None
    ) -> list[dict[str, Any]]:
        """Assessment rows used for override-hit / challenge-rate denominators (KEEP preferred when present)."""
        if run_id:
            return self.assessments(run_id, kept_only=False)
        if pack:
            return self.rows(
                """SELECT a.*, s.title, s.url, s.publisher, s.published_at, s.text, s.lane, s.doc_type
                   FROM assessments a JOIN signals s ON s.signal_id = a.signal_id
                   WHERE a.pack = ?
                   ORDER BY a.run_id, COALESCE(a.tier, 9), a.signal_id""",
                (pack,),
            )
        return self.rows(
            """SELECT a.*, s.title, s.url, s.publisher, s.published_at, s.text, s.lane, s.doc_type
               FROM assessments a JOIN signals s ON s.signal_id = a.signal_id
               ORDER BY a.run_id, COALESCE(a.tier, 9), a.signal_id"""
        )

    # Event relations (semantic reasoning P1) ------------------------------------------------------------------

    def add_event_relation(
        self,
        *,
        relation_id: str,
        run_id: str,
        left_signal_id: str,
        right_signal_id: str,
        label: str,
        confidence: float,
        reason: str,
        input_hash: str,
        status: str,
        left_event_id: str | None = None,
        right_event_id: str | None = None,
        evidence: Mapping[str, Any] | None = None,
        model: str | None = None,
        prompt_version: str | None = None,
    ) -> dict[str, Any]:
        """Append an event-relation row. Latest row per relation_id is the standing status."""
        left, right = (left_signal_id, right_signal_id) if left_signal_id < right_signal_id else (right_signal_id, left_signal_id)
        left_event, right_event = (left_event_id, right_event_id) if left_signal_id < right_signal_id else (right_event_id, left_event_id)
        row = {
            "relation_id": relation_id,
            "run_id": run_id,
            "left_signal_id": left,
            "right_signal_id": right,
            "left_event_id": left_event,
            "right_event_id": right_event,
            "label": label,
            "confidence": float(confidence),
            "reason": reason,
            "evidence_json": dict(evidence or {}),
            "model": model,
            "prompt_version": prompt_version,
            "input_hash": input_hash,
            "status": status,
            "created_at": utc_now(),
        }
        row["relation_row_id"] = self.insert("event_relations", row)
        return row

    def event_relation_by_id(self, relation_id: str) -> dict[str, Any] | None:
        """Latest row for a relation_id."""
        return self.one(
            """SELECT * FROM event_relations WHERE relation_id = ?
               ORDER BY relation_row_id DESC LIMIT 1""",
            (relation_id,),
        )

    def event_relations_for_run(self, run_id: str, *, validated_only: bool = False) -> list[dict[str, Any]]:
        """Latest standing status per relation_id for a run."""
        rows = self.rows(
            "SELECT * FROM event_relations WHERE run_id = ? ORDER BY relation_row_id",
            (run_id,),
        )
        latest: dict[str, dict[str, Any]] = {}
        for row in rows:
            latest[row["relation_id"]] = row
        found = list(latest.values())
        if validated_only:
            found = [row for row in found if row["status"] == "VALIDATED"]
        return sorted(found, key=lambda row: (row["left_signal_id"], row["right_signal_id"], row["relation_id"]))

    def event_relation_by_hash(self, input_hash: str) -> dict[str, Any] | None:
        """Latest VALIDATED row for an input_hash (P2 reuse hook; skip re-resolve when unchanged)."""
        return self.one(
            """SELECT * FROM event_relations WHERE input_hash = ? AND status = 'VALIDATED'
               ORDER BY relation_row_id DESC LIMIT 1""",
            (input_hash,),
        )

    def event_relations_by_hashes(self, input_hashes: Sequence[str]) -> dict[str, dict[str, Any]]:
        """Latest VALIDATED row per input_hash (batch P2 reuse; one query for many edges)."""
        keys = [str(item) for item in dict.fromkeys(input_hashes) if item]
        if not keys:
            return {}
        found: dict[str, dict[str, Any]] = {}
        # Chunk to stay under SQLite variable limits on large weekly batches.
        chunk = 400
        for start in range(0, len(keys), chunk):
            part = keys[start:start + chunk]
            marks = ",".join("?" for _ in part)
            rows = self.rows(
                f"""SELECT * FROM event_relations WHERE input_hash IN ({marks}) AND status = 'VALIDATED'
                    ORDER BY relation_row_id""",
                part,
            )
            for row in rows:
                found[str(row["input_hash"])] = row
        return found

    def event_relations_for_signals(
        self,
        signal_ids: Sequence[str],
        *,
        validated_only: bool = True,
        labels: Sequence[str] | None = None,
    ) -> list[dict[str, Any]]:
        """Latest standing relation per relation_id that touches any of the given signals (cross-run reuse)."""
        ids = [str(item) for item in dict.fromkeys(signal_ids) if item]
        if not ids:
            return []
        found: dict[str, dict[str, Any]] = {}
        chunk = 200
        for start in range(0, len(ids), chunk):
            part = ids[start:start + chunk]
            marks = ",".join("?" for _ in part)
            rows = self.rows(
                f"""SELECT * FROM event_relations
                    WHERE left_signal_id IN ({marks}) OR right_signal_id IN ({marks})
                    ORDER BY relation_row_id""",
                (*part, *part),
            )
            for row in rows:
                found[row["relation_id"]] = row
        out = list(found.values())
        if validated_only:
            out = [row for row in out if row.get("status") == "VALIDATED"]
        if labels is not None:
            allowed = set(labels)
            out = [row for row in out if row.get("label") in allowed]
        return sorted(out, key=lambda row: (row["left_signal_id"], row["right_signal_id"], row["relation_id"]))

    def event_relations_latest(
        self,
        *,
        run_id: str | None = None,
        validated_only: bool = False,
    ) -> list[dict[str, Any]]:
        """Latest standing status per relation_id, optionally scoped to one run."""
        if run_id:
            return self.event_relations_for_run(run_id, validated_only=validated_only)
        rows = self.rows("SELECT * FROM event_relations ORDER BY relation_row_id")
        latest: dict[str, dict[str, Any]] = {}
        for row in rows:
            latest[row["relation_id"]] = row
        found = list(latest.values())
        if validated_only:
            found = [row for row in found if row["status"] == "VALIDATED"]
        return sorted(found, key=lambda row: (row["left_signal_id"], row["right_signal_id"], row["relation_id"]))

    # Event signatures (topic-collapse plan v2 Phase P1) -------------------------------------------------------

    def add_event_signature(
        self,
        *,
        input_hash: str,
        signature: Mapping[str, Any],
        signature_source: str,
        status: str = "VALIDATED",
        event_id: str | None = None,
        run_id: str | None = None,
        model: str | None = None,
        prompt_version: str | None = None,
    ) -> dict[str, Any]:
        """Append a cached event signature. Latest VALIDATED row per input_hash is reused."""
        row = {
            "event_id": event_id,
            "run_id": run_id,
            "input_hash": input_hash,
            "signature_json": dict(signature),
            "signature_source": signature_source,
            "model": model,
            "prompt_version": prompt_version,
            "status": status,
            "created_at": utc_now(),
        }
        row["signature_row_id"] = self.insert("event_signatures", row)
        return row

    def event_signature_by_hash(self, input_hash: str) -> dict[str, Any] | None:
        """Latest VALIDATED signature for an anchor input_hash."""
        return self.one(
            """SELECT * FROM event_signatures WHERE input_hash = ? AND status = 'VALIDATED'
               ORDER BY signature_row_id DESC LIMIT 1""",
            (input_hash,),
        )

    def event_signatures_by_hashes(self, input_hashes: Sequence[str]) -> dict[str, dict[str, Any]]:
        """Latest VALIDATED signature per input_hash."""
        keys = [str(item) for item in dict.fromkeys(input_hashes) if item]
        if not keys:
            return {}
        found: dict[str, dict[str, Any]] = {}
        chunk = 400
        for start in range(0, len(keys), chunk):
            part = keys[start:start + chunk]
            marks = ",".join("?" for _ in part)
            rows = self.rows(
                f"""SELECT * FROM event_signatures WHERE input_hash IN ({marks}) AND status = 'VALIDATED'
                    ORDER BY signature_row_id""",
                part,
            )
            for row in rows:
                found[str(row["input_hash"])] = row
        return found

    def event_signatures_for_run(self, run_id: str) -> list[dict[str, Any]]:
        """All signature rows recorded for a run (for cost / cache-hit reporting)."""
        return self.rows(
            "SELECT * FROM event_signatures WHERE run_id = ? ORDER BY signature_row_id",
            (run_id,),
        )

    # Topic resolutions (topic-collapse plan v2 Phase P2) ------------------------------------------------------

    def add_topic_resolution(
        self,
        *,
        topic_key: str,
        run_id: str,
        label: str,
        event_ids: Sequence[str],
        basis: str,
        common_ste_path: str,
        differences: str,
        status_vs_last_week: str,
        confidence: float,
        status: str,
        input_hash: str,
        model: str | None = None,
        prompt_version: str | None = None,
        critic_verdict: Mapping[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Append a topic resolution row. Latest VALIDATED per topic_key within a run stands."""
        row = {
            "topic_key": topic_key,
            "run_id": run_id,
            "label": label,
            "event_ids_json": list(event_ids),
            "basis": basis,
            "common_ste_path": common_ste_path,
            "differences": differences,
            "status_vs_last_week": status_vs_last_week,
            "confidence": float(confidence),
            "status": status,
            "input_hash": input_hash,
            "model": model,
            "prompt_version": prompt_version,
            "critic_verdict_json": dict(critic_verdict or {}),
            "created_at": utc_now(),
        }
        row["topic_row_id"] = self.insert("topic_resolutions", row)
        # Convenience aliases matching decoded read shape.
        row["event_ids"] = list(event_ids)
        row["critic_verdict"] = dict(critic_verdict or {})
        return row

    def topic_resolutions_for_run(self, run_id: str, *, validated_only: bool = False) -> list[dict[str, Any]]:
        rows = self.rows(
            "SELECT * FROM topic_resolutions WHERE run_id = ? ORDER BY topic_row_id",
            (run_id,),
        )
        if validated_only:
            rows = [row for row in rows if row.get("status") == "VALIDATED"]
        return rows

    def standing_topic_resolutions_for_run(self, run_id: str) -> list[dict[str, Any]]:
        """Latest VALIDATED snapshot per topic_key within a run."""
        rows = self.rows(
            """SELECT ranked.*
               FROM (
                   SELECT t.*, ROW_NUMBER() OVER (
                       PARTITION BY topic_key
                       ORDER BY topic_row_id DESC
                   ) AS standing_rank
                   FROM topic_resolutions t
                   WHERE run_id = ? AND status = 'VALIDATED'
               ) ranked
               WHERE standing_rank = 1
               ORDER BY topic_row_id""",
            (run_id,),
        )
        for row in rows:
            row.pop("standing_rank", None)
        return rows

    def topic_resolutions_recent(
        self,
        *,
        pack: str,
        since: str,
        until: str | None = None,
        validated_only: bool = True,
    ) -> list[dict[str, Any]]:
        """Topic rows for runs of this pack with run_date in [since, until)."""
        until = until or "9999-12-31"
        rows = self.rows(
            """SELECT t.* FROM topic_resolutions t
               JOIN runs r ON r.run_id = t.run_id
               WHERE r.pack = ? AND r.run_date >= ? AND r.run_date < ?
               ORDER BY t.topic_row_id""",
            (pack, since, until),
        )
        if validated_only:
            rows = [row for row in rows if row.get("status") == "VALIDATED"]
        return rows

    def standing_topic_resolutions_recent(
        self,
        *,
        pack: str,
        since: str,
        until: str | None = None,
    ) -> list[dict[str, Any]]:
        """Latest VALIDATED snapshot per topic_key in each run for a pack."""
        until = until or "9999-12-31"
        rows = self.rows(
            """SELECT ranked.*
               FROM (
                   SELECT t.*, r.run_date, ROW_NUMBER() OVER (
                       PARTITION BY t.run_id, t.topic_key
                       ORDER BY t.topic_row_id DESC
                   ) AS standing_rank
                   FROM topic_resolutions t
                   JOIN runs r ON r.run_id = t.run_id
                   WHERE r.pack = ?
                     AND r.run_date >= ?
                     AND r.run_date < ?
                     AND t.status = 'VALIDATED'
               ) ranked
               WHERE standing_rank = 1
               ORDER BY run_date, topic_row_id""",
            (pack, since, until),
        )
        for row in rows:
            row.pop("standing_rank", None)
            row.pop("run_date", None)
        return rows

    def topic_ledger_hash_for_run(self, run_id: str) -> str | None:
        """Standing VALIDATED topic ledger hash for ReviewGate package content."""
        from grit.core.topics import topic_ledger_hash

        rows = self.standing_topic_resolutions_for_run(run_id)
        if not rows:
            config = (self.run(run_id) or {}).get("config") or {}
            stored = config.get("topic_ledger_hash")
            return str(stored) if stored else None
        return topic_ledger_hash(rows)

    # Daily topic and situation memory ---------------------------------------------------------------

    def add_daily_topic_resolution(
        self,
        *,
        run_id: str,
        pack: str,
        day: str,
        topic_key: str,
        label: str,
        event_ids: Sequence[str],
        signal_ids: Sequence[str] = (),
        risk_theme_ids: Sequence[str] = (),
        basis: str = "",
        common_ste_path: str = "",
        differences: str = "",
        status: str,
        confidence: float,
        input_hash: str,
        canonical_topic_key: str | None = None,
        model: str | None = None,
        prompt_version: str | None = None,
        critic_verdict: Mapping[str, Any] | None = None,
    ) -> dict[str, Any]:
        if status not in {"ATTACHED", "PROVISIONAL", "UNASSIGNED"}:
            raise ValueError("Daily topic status must be ATTACHED, PROVISIONAL, or UNASSIGNED.")
        if not event_ids:
            raise ValueError("A daily topic resolution needs at least one event.")
        if status == "ATTACHED" and not canonical_topic_key:
            raise ValueError("An ATTACHED daily topic needs a canonical_topic_key.")
        if status != "ATTACHED" and canonical_topic_key:
            raise ValueError("Only an ATTACHED daily topic can name a canonical_topic_key.")
        row = {
            "run_id": run_id,
            "pack": pack,
            "day": day,
            "topic_key": topic_key,
            "canonical_topic_key": canonical_topic_key,
            "label": label,
            "event_ids_json": list(dict.fromkeys(event_ids)),
            "signal_ids_json": list(dict.fromkeys(signal_ids)),
            "risk_theme_ids_json": list(dict.fromkeys(risk_theme_ids)),
            "basis": basis,
            "common_ste_path": common_ste_path,
            "differences": differences,
            "status": status,
            "confidence": float(confidence),
            "input_hash": input_hash,
            "model": model,
            "prompt_version": prompt_version,
            "critic_verdict_json": dict(critic_verdict or {}),
            "created_at": utc_now(),
        }
        row["daily_topic_id"] = self.insert("daily_topic_resolutions", row)
        row["event_ids"] = list(dict.fromkeys(event_ids))
        row["signal_ids"] = list(dict.fromkeys(signal_ids))
        row["risk_theme_ids"] = list(dict.fromkeys(risk_theme_ids))
        row["critic_verdict"] = dict(critic_verdict or {})
        return row

    def daily_topic_resolutions(
        self,
        pack: str,
        day: str,
        *,
        statuses: Sequence[str] | None = None,
    ) -> list[dict[str, Any]]:
        rows = self.rows(
            "SELECT * FROM daily_topic_resolutions WHERE pack = ? AND day = ? ORDER BY daily_topic_id",
            (pack, day),
        )
        if statuses:
            allowed = set(statuses)
            rows = [row for row in rows if row.get("status") in allowed]
        return rows

    def daily_topic_resolution_by_hash(self, input_hash: str) -> dict[str, Any] | None:
        return self.one(
            "SELECT * FROM daily_topic_resolutions WHERE input_hash = ? ORDER BY daily_topic_id DESC LIMIT 1",
            (input_hash,),
        )

    def daily_topic_resolutions_recent(
        self,
        pack: str,
        since: str,
        until: str,
    ) -> list[dict[str, Any]]:
        return self.rows(
            """SELECT * FROM daily_topic_resolutions
               WHERE pack = ? AND day >= ? AND day < ?
               ORDER BY daily_topic_id""",
            (pack, since, until),
        )

    def latest_daily_situation(
        self,
        *,
        pack: str,
        risk_theme_id: str,
        entity_id: str | None = None,
        topic_key: str | None = None,
        before: str | None = None,
    ) -> dict[str, Any] | None:
        params: list[Any] = [pack, risk_theme_id]
        clauses = ["pack = ?", "risk_theme_id = ?"]
        if entity_id is None:
            clauses.append("entity_id IS NULL")
        else:
            clauses.append("entity_id = ?")
            params.append(entity_id)
        if topic_key is None:
            clauses.append("topic_key IS NULL")
        else:
            clauses.append("topic_key = ?")
            params.append(topic_key)
        if before:
            clauses.append("day < ?")
            params.append(before)
        return self.one(
            f"""SELECT * FROM daily_situation_snapshots
                WHERE {' AND '.join(clauses)}
                ORDER BY day DESC, snapshot_id DESC LIMIT 1""",
            params,
        )

    def add_daily_situation_snapshot(
        self,
        *,
        run_id: str,
        pack: str,
        day: str,
        risk_theme_id: str,
        subject_kind: str,
        status: str,
        current_situation: str,
        change_from_prior: str,
        exposure: str,
        input_hash: str,
        prompt_version: str,
        entity_id: str | None = None,
        topic_key: str | None = None,
        uncertainties: Sequence[str] = (),
        indicators: Sequence[str] = (),
        event_ids: Sequence[str] = (),
        signal_ids: Sequence[str] = (),
        prior_snapshot_id: int | None = None,
        output_hash: str | None = None,
        model: str | None = None,
        problems: Sequence[str] = (),
    ) -> dict[str, Any]:
        if subject_kind not in {"THEME", "TOPIC"}:
            raise ValueError("Daily situation subject_kind must be THEME or TOPIC.")
        if subject_kind == "THEME" and topic_key is not None:
            raise ValueError("A THEME snapshot cannot name a topic_key.")
        if subject_kind == "TOPIC" and not topic_key:
            raise ValueError("A TOPIC snapshot needs a topic_key.")
        if status not in {"CHANGED", "NO_MATERIAL_CHANGE", "INSUFFICIENT_EVIDENCE", "WITHHELD"}:
            raise ValueError("Unknown daily situation status.")
        row = {
            "run_id": run_id,
            "pack": pack,
            "entity_id": entity_id,
            "day": day,
            "risk_theme_id": risk_theme_id,
            "topic_key": topic_key,
            "subject_kind": subject_kind,
            "status": status,
            "current_situation": current_situation,
            "change_from_prior": change_from_prior,
            "exposure": exposure,
            "uncertainties_json": list(uncertainties),
            "indicators_json": list(indicators),
            "event_ids_json": list(dict.fromkeys(event_ids)),
            "signal_ids_json": list(dict.fromkeys(signal_ids)),
            "prior_snapshot_id": prior_snapshot_id,
            "input_hash": input_hash,
            "output_hash": output_hash,
            "model": model,
            "prompt_version": prompt_version,
            "problems_json": list(problems),
            "created_at": utc_now(),
        }
        row["snapshot_id"] = self.insert("daily_situation_snapshots", row)
        row["uncertainties"] = list(uncertainties)
        row["indicators"] = list(indicators)
        row["event_ids"] = list(dict.fromkeys(event_ids))
        row["signal_ids"] = list(dict.fromkeys(signal_ids))
        row["problems"] = list(problems)
        return row

    def daily_situation_snapshot_by_hash(self, input_hash: str) -> dict[str, Any] | None:
        return self.one(
            "SELECT * FROM daily_situation_snapshots WHERE input_hash = ? ORDER BY snapshot_id DESC LIMIT 1",
            (input_hash,),
        )

    def daily_situation_snapshots(
        self,
        pack: str,
        since: str,
        until: str | None = None,
        *,
        entity_id: str | None = None,
        risk_theme_id: str | None = None,
        standing_only: bool = False,
    ) -> list[dict[str, Any]]:
        params: list[Any] = [pack, since]
        clauses = ["pack = ?", "day >= ?"]
        if until:
            clauses.append("day <= ?")
            params.append(until)
        if entity_id is not None:
            clauses.append("entity_id = ?")
            params.append(entity_id)
        if risk_theme_id is not None:
            clauses.append("risk_theme_id = ?")
            params.append(risk_theme_id)
        if standing_only:
            rows = self.rows(
                f"""SELECT ranked.*
                    FROM (
                        SELECT *, ROW_NUMBER() OVER (
                            PARTITION BY day, entity_id, risk_theme_id, topic_key, subject_kind
                            ORDER BY snapshot_id DESC
                        ) AS standing_rank
                        FROM daily_situation_snapshots
                        WHERE {' AND '.join(clauses)}
                    ) ranked
                    WHERE standing_rank = 1
                    ORDER BY day, risk_theme_id, topic_key, snapshot_id""",
                params,
            )
            for row in rows:
                row.pop("standing_rank", None)
            return rows
        return self.rows(
            f"""SELECT * FROM daily_situation_snapshots
                WHERE {' AND '.join(clauses)}
                ORDER BY day, risk_theme_id, topic_key, snapshot_id""",
            params,
        )

    def management_requests(self, *, active_only: bool = False, as_of: Any | None = None) -> list[dict[str, Any]]:
        """Return requests with their explicit scope. Older rows can fall back to their profile's packs."""
        params: list[Any] = []
        where = ""
        if active_only:
            day = str(as_of or date.today().isoformat())[:10]
            where = (
                "WHERE status = 'ACTIVE' AND request_date <= ? "
                "AND (expires_on IS NULL OR expires_on >= ?)"
            )
            params.extend((day, day))
        rows = self.rows(f"SELECT * FROM management_requests {where} ORDER BY request_date, request_id", params)
        packs = _profile_packs() if any(not row.get("pack") and row.get("profile_id") for row in rows) else {}
        for row in rows:
            explicit = list(row.pop("scope_packs", None) or [])
            row["scope"] = explicit or ([row["pack"]] if row.get("pack") else list(packs.get(str(row.get("profile_id") or "")) or []))
        return rows

    # Workflow ledger ------------------------------------------------------------------------------------------

    def append_workflow_row(self, row: Any) -> None:
        """The Supervisor's ledger sink. The table refuses UPDATE and DELETE, so a row once written stays."""
        record = asdict(row) if is_dataclass(row) else dict(row)
        self.insert(
            "workflow_states",
            {
                "signal_id": record["signal_id"], "execution_id": record["execution_id"], "sequence": record["sequence"], "state": record["state"],
                "previous_state": record.get("previous_state"), "transition_type": record["transition_type"], "actor_id": record["actor_id"],
                "recorded_at": record["accepted_at"], "row_json": record,
            },
        )

    def workflow_rows(self, signal_id: str | None = None) -> list[dict[str, Any]]:
        if signal_id:
            return [row["row"] for row in self.rows("SELECT row_json FROM workflow_states WHERE signal_id = ? ORDER BY row_id", (signal_id,))]
        return [row["row"] for row in self.rows("SELECT row_json FROM workflow_states ORDER BY row_id")]

    def current_states(self) -> dict[tuple[str, str], str]:
        """The latest workflow state of each signal in each execution."""
        states: dict[tuple[str, str], str] = {}
        for row in self.rows("SELECT signal_id, execution_id, state FROM workflow_states ORDER BY row_id"):
            states[(row["signal_id"], row["execution_id"])] = row["state"]
        return states

    # WSH precedents (spec 47) ---------------------------------------------------------------------------------

    def add_wsh_precedent(
        self,
        *,
        hazard: str,
        mechanism: str,
        earlier_date: str,
        stated_by: str,
        run_id: str,
    ) -> int:
        """Store an earlier case only when a WSH Council bulletin named it."""
        return self.insert(
            "wsh_precedents",
            {
                "hazard": hazard,
                "mechanism": mechanism,
                "earlier_date": earlier_date,
                "stated_by": stated_by,
                "run_id": run_id,
                "created_at": utc_now(),
            },
        )

    def wsh_precedents_for_hazard(self, hazard: str) -> list[dict[str, Any]]:
        return self.rows(
            "SELECT * FROM wsh_precedents WHERE lower(hazard) = lower(?) ORDER BY earlier_date DESC, precedent_id DESC",
            (hazard,),
        )

    # Logs -----------------------------------------------------------------------------------------------------

    def log(self, *, actor_type: str, actor: str, status: str, run_id: str | None = None, version: str | None = None, model: str | None = None,
            subject: str | None = None, input_hash: str | None = None, output_hash: str | None = None, detail: Mapping[str, Any] | None = None) -> int:
        return self.insert(
            "execution_log",
            {
                "run_id": run_id, "actor_type": actor_type, "actor": actor, "version": version, "model": model, "subject": subject,
                "input_hash": input_hash, "output_hash": output_hash, "status": status, "detail_json": dict(detail or {}), "logged_at": utc_now(),
            },
        )

    def execution_log(self, run_id: str) -> list[dict[str, Any]]:
        return self.rows("SELECT * FROM execution_log WHERE run_id = ? ORDER BY log_id", (run_id,))

    def counts(self) -> dict[str, int]:
        tables = [row["name"] for row in self.rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
        return {table: int(self.conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]) for table in tables}
