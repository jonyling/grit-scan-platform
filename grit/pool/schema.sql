-- GRIT-Scan signal pool. The local working store; Dataverse stays the system of record (grit.dataverse.sync).
-- Shared facts (signals) are kept apart from reader-scoped judgements (assessments, feedback, packages).
-- JSON columns hold TEXT. Timestamps are ISO 8601 UTC strings.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS weekly_runs (
    run_id TEXT PRIMARY KEY REFERENCES runs(run_id),
    version INTEGER NOT NULL DEFAULT 1,
    evidence_hash TEXT NOT NULL,
    search_limit INTEGER NOT NULL CHECK(search_limit >= 0),
    searches_used INTEGER NOT NULL DEFAULT 0 CHECK(searches_used >= 0),
    revisions_used INTEGER NOT NULL DEFAULT 0 CHECK(revisions_used BETWEEN 0 AND 2),
    status TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS weekly_calls (
    call_id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES runs(run_id),
    version INTEGER NOT NULL,
    role TEXT NOT NULL,
    task TEXT NOT NULL,
    prompt_version TEXT NOT NULL,
    model TEXT NOT NULL,
    input_hash TEXT NOT NULL,
    input_json TEXT NOT NULL,
    output_json TEXT NOT NULL,
    output_hash TEXT,
    status TEXT NOT NULL,
    error TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_weekly_call_replay ON weekly_calls(run_id, version, role, task, input_hash);
CREATE TABLE IF NOT EXISTS weekly_selections (
    selection_id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES runs(run_id),
    version INTEGER NOT NULL,
    signal_id TEXT NOT NULL REFERENCES signals(signal_id),
    call_id INTEGER NOT NULL REFERENCES weekly_calls(call_id),
    selection_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS weekly_issues (
    revision_id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES runs(run_id),
    version INTEGER NOT NULL,
    issue_id TEXT NOT NULL,
    call_id INTEGER NOT NULL REFERENCES weekly_calls(call_id),
    status TEXT NOT NULL CHECK(status IN ('OPEN', 'RESOLVED')),
    issue_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS weekly_reports (
    report_id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES runs(run_id),
    version INTEGER NOT NULL,
    profile_id TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    selection_hash TEXT NOT NULL,
    critique_call_id INTEGER NOT NULL REFERENCES weekly_calls(call_id),
    status TEXT NOT NULL,
    brief_json TEXT NOT NULL,
    routed_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS weekly_memory (
    memory_id INTEGER PRIMARY KEY AUTOINCREMENT,
    package_id TEXT NOT NULL,
    package_version INTEGER NOT NULL,
    call_id INTEGER NOT NULL REFERENCES weekly_calls(call_id),
    proposal_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PROPOSED',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS weekly_evidence (
    evidence_id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES runs(run_id),
    signal_id TEXT NOT NULL REFERENCES signals(signal_id),
    kind TEXT NOT NULL,
    provenance_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS weekly_memory_admissions (
    memory_id INTEGER PRIMARY KEY REFERENCES weekly_memory(memory_id),
    reviewer_id TEXT NOT NULL,
    intent TEXT NOT NULL CHECK(intent IN ('ADMIT', 'REJECT')),
    created_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS weekly_reports_no_update BEFORE UPDATE ON weekly_reports
BEGIN SELECT RAISE(ABORT, 'Weekly report snapshots are immutable'); END;
CREATE TRIGGER IF NOT EXISTS weekly_reports_no_delete BEFORE DELETE ON weekly_reports
BEGIN SELECT RAISE(ABORT, 'Weekly report snapshots are immutable'); END;
CREATE TRIGGER IF NOT EXISTS weekly_selections_no_update BEFORE UPDATE ON weekly_selections
BEGIN SELECT RAISE(ABORT, 'Weekly selections are append-only'); END;
CREATE TRIGGER IF NOT EXISTS weekly_selections_no_delete BEFORE DELETE ON weekly_selections
BEGIN SELECT RAISE(ABORT, 'Weekly selections are append-only'); END;
CREATE TRIGGER IF NOT EXISTS weekly_issues_no_update BEFORE UPDATE ON weekly_issues
BEGIN SELECT RAISE(ABORT, 'Weekly critique history is append-only'); END;
CREATE TRIGGER IF NOT EXISTS weekly_issues_no_delete BEFORE DELETE ON weekly_issues
BEGIN SELECT RAISE(ABORT, 'Weekly critique history is append-only'); END;
CREATE TRIGGER IF NOT EXISTS weekly_memory_admissions_no_update BEFORE UPDATE ON weekly_memory_admissions
BEGIN SELECT RAISE(ABORT, 'Memory admissions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS weekly_memory_admissions_no_delete BEFORE DELETE ON weekly_memory_admissions
BEGIN SELECT RAISE(ABORT, 'Memory admissions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS weekly_calls_no_rewrite BEFORE UPDATE ON weekly_calls WHEN OLD.status != 'STARTED'
BEGIN SELECT RAISE(ABORT, 'Completed weekly invocations are immutable'); END;
CREATE TRIGGER IF NOT EXISTS weekly_calls_no_delete BEFORE DELETE ON weekly_calls
BEGIN SELECT RAISE(ABORT, 'Weekly invocation history is append-only'); END;
CREATE TRIGGER IF NOT EXISTS weekly_evidence_no_update BEFORE UPDATE ON weekly_evidence
BEGIN SELECT RAISE(ABORT, 'Weekly evidence is append-only'); END;
CREATE TRIGGER IF NOT EXISTS weekly_evidence_no_delete BEFORE DELETE ON weekly_evidence
BEGIN SELECT RAISE(ABORT, 'Weekly evidence is append-only'); END;
CREATE TRIGGER IF NOT EXISTS weekly_memory_no_update BEFORE UPDATE ON weekly_memory
BEGIN SELECT RAISE(ABORT, 'Memory proposals are append-only'); END;
CREATE TRIGGER IF NOT EXISTS weekly_memory_no_delete BEFORE DELETE ON weekly_memory
BEGIN SELECT RAISE(ABORT, 'Memory proposals are append-only'); END;

CREATE TABLE IF NOT EXISTS runs (
    run_id        TEXT PRIMARY KEY,           -- e.g. 2026-10-07-urs-tw
    run_date      TEXT NOT NULL,
    pack          TEXT NOT NULL,
    kind          TEXT NOT NULL,              -- READER_SCAN, DIGEST, MANUAL
    status        TEXT NOT NULL,              -- STARTED, COMPLETE, FAILED
    started_at    TEXT NOT NULL,
    finished_at   TEXT,
    config_json   TEXT NOT NULL DEFAULT '{}',
    notes         TEXT
);

-- One row per page. The id is a hash of the canonical URL, so a page found twice is one signal.
CREATE TABLE IF NOT EXISTS signals (
    signal_id     TEXT PRIMARY KEY,
    url           TEXT NOT NULL UNIQUE,
    title         TEXT NOT NULL,
    publisher     TEXT,
    published_at  TEXT,                       -- absent stays NULL, never the fetch time
    lane          TEXT NOT NULL,              -- BRAVE, CURRENTS, GDELT, SPHERA, MANUAL
    text          TEXT NOT NULL DEFAULT '',
    content_hash  TEXT NOT NULL,
    doc_type      TEXT,
    first_seen_at TEXT NOT NULL,
    last_seen_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_signals_published ON signals (published_at);

-- Which query found a signal in which run. Several queries can find one page.
CREATE TABLE IF NOT EXISTS sightings (
    signal_id     TEXT NOT NULL REFERENCES signals (signal_id),
    run_id        TEXT NOT NULL REFERENCES runs (run_id),
    query_id      TEXT NOT NULL,
    query         TEXT NOT NULL,
    lane          TEXT,                       -- query-plan lane, e.g. CONDITION, PROJECT, SUPPLIER
    target_id     TEXT,                       -- the register row the query was written for
    rank          INTEGER,
    PRIMARY KEY (signal_id, run_id, query_id)
);

-- Every planned search an engine answered in a run, including one that returned nothing. A coverage cell may claim a
-- search only from these rows or a sighting.
CREATE TABLE IF NOT EXISTS searches (
    run_id        TEXT NOT NULL REFERENCES runs (run_id),
    query_id      TEXT NOT NULL,
    engine        TEXT NOT NULL,              -- BRAVE, CURRENTS
    query         TEXT NOT NULL,
    lane          TEXT,
    target_id     TEXT,
    canonical_lob TEXT,
    results       INTEGER NOT NULL,
    fetched_at    TEXT NOT NULL,
    PRIMARY KEY (run_id, query_id, engine)
);
CREATE TABLE IF NOT EXISTS search_attempts (
    attempt_id    INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id        TEXT NOT NULL REFERENCES runs (run_id),
    query_id      TEXT NOT NULL,
    engine        TEXT NOT NULL,              -- BRAVE, CURRENTS
    query         TEXT NOT NULL,
    lane          TEXT,
    target_id     TEXT,
    canonical_lob TEXT,
    sent_query    TEXT NOT NULL,
    attempt_no    INTEGER NOT NULL,
    outcome       TEXT NOT NULL,              -- ANSWERED, HTTP_ERROR, RATE_LIMITED, REQUEST_ERROR
    http_status   INTEGER,
    error         TEXT,
    attempted_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_search_attempts_run ON search_attempts (run_id, query_id, attempt_id);
CREATE TRIGGER IF NOT EXISTS search_attempts_no_update BEFORE UPDATE ON search_attempts
BEGIN SELECT RAISE(ABORT, 'Search attempts are append-only'); END;
CREATE TRIGGER IF NOT EXISTS search_attempts_no_delete BEFORE DELETE ON search_attempts
BEGIN SELECT RAISE(ABORT, 'Search attempts are append-only'); END;

-- Later text for a page already in the pool, recorded only when the source states a later publication day: a search
-- engine's snippet varies by query, which is not an update. The signal keeps its first text, so assessments and hashes do
-- not drift; reasoning reads the latest revision seen by the run date first.
CREATE TABLE IF NOT EXISTS signal_revisions (
    signal_id     TEXT NOT NULL REFERENCES signals (signal_id),
    content_hash  TEXT NOT NULL,
    title         TEXT NOT NULL,
    text          TEXT NOT NULL,
    published_at  TEXT NOT NULL,
    seen_at       TEXT NOT NULL,
    PRIMARY KEY (signal_id, content_hash)
);

-- Embeddings. The same text and model give the same vector, so a vector is reused across runs.
CREATE TABLE IF NOT EXISTS vectors (
    signal_id     TEXT NOT NULL REFERENCES signals (signal_id),
    model         TEXT NOT NULL,
    task          TEXT NOT NULL,
    dimensions    INTEGER NOT NULL,
    text_hash     TEXT NOT NULL,
    vector_json   TEXT NOT NULL,
    PRIMARY KEY (signal_id, model, task, dimensions)
);

-- Deterministic results tied to a signal for one run and pack. Every value is reconstructable from the logged inputs.
CREATE TABLE IF NOT EXISTS assessments (
    signal_id           TEXT NOT NULL REFERENCES signals (signal_id),
    run_id              TEXT NOT NULL REFERENCES runs (run_id),
    pack                TEXT NOT NULL,
    decision            TEXT,                 -- KEEP, DROP
    drop_reason         TEXT,
    rung                TEXT,                 -- DIRECT, COUNTERPARTY, COMPETITOR, PERIMETER, SECTOR, THEME
    link_json           TEXT NOT NULL DEFAULT '{}',
    themes_json         TEXT NOT NULL DEFAULT '[]',
    risk_cascade_json   TEXT NOT NULL DEFAULT '[]',
    condition_ids_json  TEXT NOT NULL DEFAULT '[]',
    exposure_json       TEXT NOT NULL DEFAULT '[]',
    priority_json       TEXT NOT NULL DEFAULT '{}',
    tier                INTEGER,
    harm_json           TEXT NOT NULL DEFAULT '{}',
    harm_verdict        TEXT,                 -- HIGH_NEGATIVE_IMPACT, POTENTIAL_HIGH, NOT_HIGH
    opportunity_cost    TEXT,
    trend               TEXT,
    risk_level          TEXT,
    relevance_basis     TEXT,
    evidence_confidence TEXT,
    corroboration       INTEGER,
    source_band         TEXT,                       -- the signal's own outlet: T1, T2, T3, UNRATED, T4 or CONTESTED (grit.core.source_bands)
    outlets_json        TEXT NOT NULL DEFAULT '[]', -- every outlet that carried it, each with its band
    red_rule_json       TEXT NOT NULL DEFAULT '{}',
    red                 INTEGER NOT NULL DEFAULT 0,
    assessed_at         TEXT NOT NULL,
    PRIMARY KEY (signal_id, run_id, pack)
);

-- The six-question finding card from the loop. Draft for review.
CREATE TABLE IF NOT EXISTS findings (
    finding_id    TEXT NOT NULL,
    run_id        TEXT NOT NULL REFERENCES runs (run_id),
    signal_id     TEXT NOT NULL REFERENCES signals (signal_id),
    confidence    TEXT,
    status        TEXT NOT NULL,
    card_json     TEXT NOT NULL,
    PRIMARY KEY (run_id, finding_id)
);

-- Layer 1: one row per standing condition per run. The agent proposes; deterministic checks validate.
CREATE TABLE IF NOT EXISTS condition_assessments (
    run_id          TEXT NOT NULL REFERENCES runs (run_id),
    pack            TEXT NOT NULL,
    condition_id    TEXT NOT NULL,
    condition_name  TEXT NOT NULL,
    movement        TEXT,                     -- ESCALATING, EASING, NO_MATERIAL_CHANGE
    trend_label     TEXT,                     -- reader-facing wording, e.g. "Easing"
    confidence      TEXT,                     -- HIGH, MEDIUM, LOW
    summary         TEXT,
    source_ids_json TEXT NOT NULL DEFAULT '[]',
    status          TEXT NOT NULL,            -- VALIDATED, NO_EVIDENCE, WITHHELD
    violations_json TEXT NOT NULL DEFAULT '[]',
    ranking_json    TEXT NOT NULL DEFAULT '{}',
    implication     TEXT,                     -- a key risk's implication for the business area (spec 36)
    options_json    TEXT NOT NULL DEFAULT '[]', -- the Proposer's checked options, without its reasoning
    opportunity     TEXT,                     -- a Group condition's opportunity pathway (spec 37)
    counter_indicator TEXT,                   -- what would show the assessment is wrong (spec 37)
    PRIMARY KEY (run_id, condition_id)
);

-- Layer 5 coverage: every named project, supplier, customer and hazard is checked, and "nothing found" is recorded.
CREATE TABLE IF NOT EXISTS exposure_checks (
    run_id          TEXT NOT NULL REFERENCES runs (run_id),
    pack            TEXT NOT NULL,
    item_type       TEXT NOT NULL,            -- PROJECT, SUPPLIER, CUSTOMER, HAZARD
    item_id         TEXT NOT NULL,
    item_name       TEXT NOT NULL,
    signal_ids_json TEXT NOT NULL DEFAULT '[]',
    summary         TEXT,
    status          TEXT NOT NULL,            -- FOUND, NOTHING_FOUND, WITHHELD
    lesson          TEXT,                     -- the Reporter's lessons-learnt response, for the named watch
    PRIMARY KEY (run_id, item_type, item_id)
);

-- Watchpoints carry across weeks until a named person closes them.
CREATE TABLE IF NOT EXISTS watchpoints (
    watchpoint_id         TEXT PRIMARY KEY,
    pack                  TEXT NOT NULL,
    title                 TEXT NOT NULL,
    detail                TEXT NOT NULL,
    keywords_json         TEXT NOT NULL DEFAULT '[]',
    status                TEXT NOT NULL,      -- OPEN, ESCALATED, CLOSED
    opened_on             TEXT NOT NULL,
    last_evidence_on      TEXT,
    last_checked_run      TEXT,
    cycles_without_update INTEGER NOT NULL DEFAULT 0,
    closed_by             TEXT,
    closed_on             TEXT
);
CREATE TABLE IF NOT EXISTS watchpoint_updates (
    watchpoint_id   TEXT NOT NULL REFERENCES watchpoints (watchpoint_id),
    run_id          TEXT NOT NULL,
    signal_ids_json TEXT NOT NULL DEFAULT '[]',
    note            TEXT NOT NULL,
    cycles_before   INTEGER NOT NULL DEFAULT 0,  -- the quiet count before this run, so a rerun of the week recomputes from it
    PRIMARY KEY (watchpoint_id, run_id)
);

-- Critic results that changed or withheld a draft. The brief prints them as the QA and correction log.
CREATE TABLE IF NOT EXISTS qa_log (
    qa_id           INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id          TEXT NOT NULL,
    item            TEXT NOT NULL,
    prior           TEXT,
    correction      TEXT NOT NULL,
    source_ids_json TEXT NOT NULL DEFAULT '[]',
    origin          TEXT NOT NULL             -- CRITIC, CHECK, HUMAN
);

-- Reader feedback. It is the Profiler's memory. It changes a reader's view, never a shared fact.
CREATE TABLE IF NOT EXISTS feedback (
    feedback_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id      TEXT NOT NULL,
    signal_id       TEXT NOT NULL REFERENCES signals (signal_id),
    decision        TEXT NOT NULL,            -- APPROVE, REJECT, WATCH
    rationale       TEXT,
    submitted_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_feedback_profile ON feedback (profile_id);

-- Spec 48. The daily two-stage review. A batch is one pack's working day: batch_id is DATE-PACK-review.
CREATE TABLE IF NOT EXISTS review_steps (
    batch_id        TEXT NOT NULL,
    step            TEXT NOT NULL,            -- ARGUE, PUBLISH_BP, MAIL_BP, CLOSE_BP, MAIL_MANAGER, CLOSE_MANAGER, MAIL_FINAL
    status          TEXT NOT NULL,            -- DONE, SKIPPED, FAILED, UNCERTAIN (a mail may have gone; not re-sent)
    outcome_json    TEXT NOT NULL DEFAULT '{}',
    done_at         TEXT NOT NULL,
    PRIMARY KEY (batch_id, step)
);

-- Gemini's case for and case against one signal. A proposal only: it never sets a tier, a score, RED or a decision.
CREATE TABLE IF NOT EXISTS review_arguments (
    batch_id        TEXT NOT NULL,
    signal_id       TEXT NOT NULL REFERENCES signals (signal_id),
    run_id          TEXT NOT NULL,            -- the daily run whose assessment the reviewers see
    status          TEXT NOT NULL,            -- ARGUED, WITHHELD, FAILED, NOT_CONFIGURED
    case_for        TEXT,
    case_against    TEXT,
    critic_view     TEXT,                     -- HOLDS, WEAK, FAILS
    quotes_json     TEXT NOT NULL DEFAULT '[]',
    problems_json   TEXT NOT NULL DEFAULT '[]',
    model           TEXT,
    argued_at       TEXT NOT NULL,
    PRIMARY KEY (batch_id, signal_id)
);

-- One row per signal, stage and SharePoint list item.
CREATE TABLE IF NOT EXISTS review_items (
    batch_id        TEXT NOT NULL,
    signal_id       TEXT NOT NULL REFERENCES signals (signal_id),
    stage           TEXT NOT NULL,            -- BP, MANAGER
    position        INTEGER NOT NULL,
    list_item_id    TEXT,                     -- NULL until SharePoint accepts the row
    memory_note     TEXT,
    published_at    TEXT,
    uncertain       INTEGER NOT NULL DEFAULT 0, -- a create got no clear answer: look the row up before creating it again
    PRIMARY KEY (batch_id, signal_id, stage)
);

-- A reviewer's decision. While a stage is open the row follows the list. At the deadline it is frozen. NO_DECISION is a
-- missed deadline: it is left out of feedback, so silence teaches the memory nothing.
CREATE TABLE IF NOT EXISTS review_decisions (
    batch_id        TEXT NOT NULL,
    signal_id       TEXT NOT NULL REFERENCES signals (signal_id),
    stage           TEXT NOT NULL,
    profile_id      TEXT NOT NULL,
    decision        TEXT NOT NULL,            -- APPROVE, REJECT, NO_DECISION
    comment         TEXT,
    actor           TEXT,                     -- who SharePoint says changed the row
    decided_at      TEXT,
    on_time         INTEGER NOT NULL DEFAULT 1,
    final           INTEGER NOT NULL DEFAULT 0,
    recorded_at     TEXT NOT NULL,
    PRIMARY KEY (batch_id, signal_id, stage)
);
CREATE INDEX IF NOT EXISTS ix_review_decisions_profile ON review_decisions (profile_id);

-- Spec 29. A request from the workbook, the dashboard, or the chat. Only an ACTIVE request assigns P1.
CREATE TABLE IF NOT EXISTS management_requests (
    request_id      TEXT PRIMARY KEY,
    title           TEXT NOT NULL,
    description     TEXT,
    requested_by    TEXT NOT NULL,
    request_date    TEXT NOT NULL,
    kind            TEXT NOT NULL,            -- CONCERN, TOPIC, TREND, KEYWORD
    keywords_json   TEXT NOT NULL DEFAULT '[]',
    country         TEXT,
    lob             TEXT,
    status          TEXT NOT NULL,            -- PROPOSED, ACTIVE, ON_HOLD, FULFILLED, CLOSED
    origin          TEXT NOT NULL,            -- WORKBOOK, DASHBOARD, CHAT
    profile_id      TEXT,
    pack            TEXT,                     -- legacy single-pack scope; use scope_packs_json for new rows
    queries_json    TEXT NOT NULL DEFAULT '[]',
    source          TEXT,                     -- where it came from, e.g. "Workbook sheet 10, request 1"
    scope_packs_json TEXT NOT NULL DEFAULT '[]',
    expires_on      TEXT
);

-- Spec 18. Append-only. The Supervisor is the only writer.
CREATE TABLE IF NOT EXISTS workflow_states (
    row_id          INTEGER PRIMARY KEY AUTOINCREMENT,
    signal_id       TEXT NOT NULL,
    execution_id    TEXT NOT NULL,
    sequence        INTEGER NOT NULL,
    state           TEXT NOT NULL,
    previous_state  TEXT,
    transition_type TEXT NOT NULL,
    actor_id        TEXT NOT NULL,
    recorded_at     TEXT NOT NULL,
    row_json        TEXT NOT NULL,
    UNIQUE (signal_id, execution_id, sequence)
);
CREATE TRIGGER IF NOT EXISTS workflow_states_no_update BEFORE UPDATE ON workflow_states
BEGIN SELECT RAISE(ABORT, 'workflow_states is append-only'); END;
CREATE TRIGGER IF NOT EXISTS workflow_states_no_delete BEFORE DELETE ON workflow_states
BEGIN SELECT RAISE(ABORT, 'workflow_states is append-only'); END;

-- Output packages: one per reader per run. The hash names the exact content a reviewer approved.
CREATE TABLE IF NOT EXISTS packages (
    package_id      TEXT NOT NULL,
    version         INTEGER NOT NULL,
    run_id          TEXT NOT NULL,
    profile_id      TEXT NOT NULL,
    status          TEXT NOT NULL,            -- DRAFT_FOR_REVIEW, APPROVED, RETURNED_FOR_REWORK, REJECTED
    content_hash    TEXT NOT NULL,
    membership_json TEXT NOT NULL,
    files_json      TEXT NOT NULL DEFAULT '{}',
    created_at      TEXT NOT NULL,
    decided_by      TEXT,
    decided_at      TEXT,
    PRIMARY KEY (package_id, version)
);

-- RED alerts. A draft email and the rule that raised it. A named person sends or dismisses it.
CREATE TABLE IF NOT EXISTS alerts (
    alert_id        TEXT PRIMARY KEY,
    run_id          TEXT NOT NULL,
    signal_id       TEXT NOT NULL REFERENCES signals (signal_id),
    recipients_json TEXT NOT NULL,
    rule_json       TEXT NOT NULL,
    status          TEXT NOT NULL,            -- DRAFT, SENT_TO_DUTY, SENT_BY_HUMAN, DISMISSED
    draft_path      TEXT,
    created_at      TEXT NOT NULL,
    decided_by      TEXT,
    decided_at      TEXT
);

-- RED impact decisions. A rule raises a RED candidate; only a named R&A confirmer decides the impact.
-- Append-only: the latest decision for a pack and signal stands.
CREATE TABLE IF NOT EXISTS red_decisions (
    decision_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    pack            TEXT NOT NULL,
    signal_id       TEXT NOT NULL REFERENCES signals (signal_id),
    decision        TEXT NOT NULL CHECK (decision IN ('CONFIRMED', 'NOT_CONFIRMED')),
    impact          TEXT NOT NULL,
    decided_by      TEXT NOT NULL,
    decided_at      TEXT NOT NULL,
    trigger_id      TEXT                        -- the RED trigger that happened (config/red-patterns.json triggers)
);
CREATE INDEX IF NOT EXISTS red_decisions_by_signal ON red_decisions (pack, signal_id, decision_id);
CREATE TRIGGER IF NOT EXISTS red_decisions_no_update BEFORE UPDATE ON red_decisions
BEGIN SELECT RAISE(ABORT, 'red_decisions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS red_decisions_no_delete BEFORE DELETE ON red_decisions
BEGIN SELECT RAISE(ABORT, 'red_decisions is append-only'); END;

-- The corrections ledger (URS methodology, section 22): material corrections that R&A carries forward into every later
-- report of a pack, so a wrong figure does not quietly return. A correction is closed by a later CLOSED row, never edited.
CREATE TABLE IF NOT EXISTS corrections (
    entry_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    pack            TEXT NOT NULL,
    correction_id   TEXT NOT NULL,              -- COR-<pack>-NNN, shared by a correction and the row that closes it
    action          TEXT NOT NULL CHECK (action IN ('RECORDED', 'CLOSED')),
    earlier         TEXT,                       -- the earlier statement
    why             TEXT,                       -- why it was wrong or incomplete
    corrected       TEXT,                       -- the corrected fact
    source          TEXT,                       -- where the corrected fact comes from
    update_old      TEXT,                       -- earlier reports or decks that need updating, or none
    phrase          TEXT,                       -- optional exact wording no later report may use, such as S$600m
    recorded_by     TEXT NOT NULL,
    recorded_at     TEXT NOT NULL,
    note            TEXT                        -- for CLOSED: why it no longer needs carrying forward
);
CREATE INDEX IF NOT EXISTS corrections_by_pack ON corrections (pack, correction_id, entry_id);
CREATE TRIGGER IF NOT EXISTS corrections_no_update BEFORE UPDATE ON corrections
BEGIN SELECT RAISE(ABORT, 'corrections is append-only'); END;
CREATE TRIGGER IF NOT EXISTS corrections_no_delete BEFORE DELETE ON corrections
BEGIN SELECT RAISE(ABORT, 'corrections is append-only'); END;

-- Accepted review misses. The next reasoned run can read them. They are not new facts about the world.
-- BAND_RULE_GAP: ReviewGate ACCEPT_RULE_GAP on a band challenge (ranking quality P2); backlog for R&A, not auto-band change.
CREATE TABLE IF NOT EXISTS misses (
    miss_row_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    pack          TEXT NOT NULL,
    miss_id       TEXT NOT NULL,
    kind          TEXT NOT NULL CHECK (kind IN ('KEYWORD_DROP', 'RANK_REJECT', 'REPORT_RETURN', 'BAND_RULE_GAP')),
    text          TEXT NOT NULL,
    keyword       TEXT,
    signal_id     TEXT,
    recorded_by   TEXT NOT NULL,
    recorded_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS misses_by_pack ON misses (pack, miss_row_id);
CREATE TRIGGER IF NOT EXISTS misses_no_update BEFORE UPDATE ON misses
BEGIN SELECT RAISE(ABORT, 'misses is append-only'); END;
CREATE TRIGGER IF NOT EXISTS misses_no_delete BEFORE DELETE ON misses
BEGIN SELECT RAISE(ABORT, 'misses is append-only'); END;

-- Band challenges (ranking quality P2): model may challenge core band; human resolves via ReviewGate.
-- Append-only: OPEN then UPHOLD | ACCEPT_RULE_GAP | DISMISS. Latest row per challenge_id stands.
-- ACCEPT_RULE_GAP never moves band for this package version.
CREATE TABLE IF NOT EXISTS band_challenges (
    challenge_row_id INTEGER PRIMARY KEY AUTOINCREMENT,
    challenge_id     TEXT NOT NULL,
    run_id           TEXT NOT NULL REFERENCES runs (run_id),
    signal_id        TEXT NOT NULL REFERENCES signals (signal_id),
    package_id       TEXT,
    package_version  INTEGER,
    band             TEXT NOT NULL,              -- core-owned reader band
    challenged_band  TEXT NOT NULL,              -- agent proposal
    challenge_reason TEXT NOT NULL,
    override_rule_id TEXT,
    status           TEXT NOT NULL CHECK (status IN ('OPEN', 'UPHOLD', 'ACCEPT_RULE_GAP', 'DISMISS')),
    challenge_json   TEXT NOT NULL DEFAULT '{}',
    created_at       TEXT NOT NULL,
    decided_by       TEXT,
    decided_at       TEXT,
    decision_note    TEXT
);
CREATE INDEX IF NOT EXISTS band_challenges_by_run ON band_challenges (run_id, signal_id, challenge_row_id);
CREATE INDEX IF NOT EXISTS band_challenges_by_package ON band_challenges (package_id, package_version, challenge_row_id);
CREATE INDEX IF NOT EXISTS band_challenges_by_id ON band_challenges (challenge_id, challenge_row_id);
CREATE TRIGGER IF NOT EXISTS band_challenges_no_update BEFORE UPDATE ON band_challenges
BEGIN SELECT RAISE(ABORT, 'band_challenges is append-only'); END;
CREATE TRIGGER IF NOT EXISTS band_challenges_no_delete BEFORE DELETE ON band_challenges
BEGIN SELECT RAISE(ABORT, 'band_challenges is append-only'); END;

-- Event relations (semantic reasoning P1): gated SAME/UPDATE/CONTRADICTION/RELATED/INSUFFICIENT between signals.
-- Append-only. Latest row per relation_id stands. Agents propose; core validates; never writes band/tier/override.
CREATE TABLE IF NOT EXISTS event_relations (
    relation_row_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    relation_id       TEXT NOT NULL,
    run_id            TEXT NOT NULL REFERENCES runs (run_id),
    left_signal_id    TEXT NOT NULL REFERENCES signals (signal_id),
    right_signal_id   TEXT NOT NULL REFERENCES signals (signal_id),
    left_event_id     TEXT,
    right_event_id    TEXT,
    label             TEXT NOT NULL CHECK (label IN ('SAME', 'UPDATE', 'CONTRADICTION', 'RELATED', 'INSUFFICIENT')),
    confidence        REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
    reason            TEXT NOT NULL,
    evidence_json     TEXT NOT NULL DEFAULT '{}',
    model             TEXT,
    prompt_version    TEXT,
    input_hash        TEXT NOT NULL,
    status            TEXT NOT NULL CHECK (status IN ('PROPOSED', 'VALIDATED', 'REJECTED', 'SUPERSEDED')),
    created_at        TEXT NOT NULL,
    CHECK (left_signal_id < right_signal_id)
);
CREATE INDEX IF NOT EXISTS event_relations_by_run ON event_relations (run_id, relation_row_id);
CREATE INDEX IF NOT EXISTS event_relations_by_id ON event_relations (relation_id, relation_row_id);
CREATE INDEX IF NOT EXISTS event_relations_by_hash ON event_relations (input_hash, relation_row_id);
CREATE INDEX IF NOT EXISTS event_relations_by_pair ON event_relations (left_signal_id, right_signal_id, relation_row_id);
CREATE TRIGGER IF NOT EXISTS event_relations_no_update BEFORE UPDATE ON event_relations
BEGIN SELECT RAISE(ABORT, 'event_relations is append-only'); END;
CREATE TRIGGER IF NOT EXISTS event_relations_no_delete BEFORE DELETE ON event_relations
BEGIN SELECT RAISE(ABORT, 'event_relations is append-only'); END;

-- Event signatures (topic-collapse plan v2 Phase P1): LLM-extracted or cue-list fallback, cached by input_hash.
-- Append-only. Latest VALIDATED row per input_hash stands. Comparison is deterministic in grit.core.event_signature.
CREATE TABLE IF NOT EXISTS event_signatures (
    signature_row_id  INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id          TEXT,
    run_id            TEXT,
    input_hash        TEXT NOT NULL,
    signature_json    TEXT NOT NULL DEFAULT '{}',
    signature_source  TEXT NOT NULL CHECK (signature_source IN ('llm', 'fallback', 'cache')),
    model             TEXT,
    prompt_version    TEXT,
    status            TEXT NOT NULL CHECK (status IN ('VALIDATED', 'FAILED')),
    created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS event_signatures_by_hash ON event_signatures (input_hash, signature_row_id);
CREATE INDEX IF NOT EXISTS event_signatures_by_run ON event_signatures (run_id, signature_row_id);
CREATE TRIGGER IF NOT EXISTS event_signatures_no_update BEFORE UPDATE ON event_signatures
BEGIN SELECT RAISE(ABORT, 'event_signatures is append-only'); END;
CREATE TRIGGER IF NOT EXISTS event_signatures_no_delete BEFORE DELETE ON event_signatures
BEGIN SELECT RAISE(ABORT, 'event_signatures is append-only'); END;

-- Topic resolutions (topic-collapse plan v2 Phase P2): persistent storylines over distinct events.
-- Append-only. Topics never write SAME / band / override / challenge. Latest VALIDATED row per (topic_key, run_id) stands.
CREATE TABLE IF NOT EXISTS topic_resolutions (
    topic_row_id       INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_key          TEXT NOT NULL,
    run_id             TEXT NOT NULL REFERENCES runs (run_id),
    label              TEXT NOT NULL,
    event_ids_json     TEXT NOT NULL DEFAULT '[]',
    basis              TEXT NOT NULL DEFAULT '',
    common_ste_path    TEXT NOT NULL DEFAULT '',
    differences        TEXT NOT NULL DEFAULT '',
    status_vs_last_week TEXT NOT NULL CHECK (status_vs_last_week IN ('NEW', 'CONTINUING', 'ESCALATING', 'EASING')),
    confidence         REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
    status             TEXT NOT NULL CHECK (status IN ('VALIDATED', 'REJECTED', 'UNASSIGNED', 'THEME_CANDIDATE')),
    input_hash         TEXT NOT NULL,
    model              TEXT,
    prompt_version     TEXT,
    critic_verdict_json TEXT NOT NULL DEFAULT '{}',
    created_at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS topic_resolutions_by_run ON topic_resolutions (run_id, topic_row_id);
CREATE INDEX IF NOT EXISTS topic_resolutions_by_key ON topic_resolutions (topic_key, topic_row_id);
CREATE INDEX IF NOT EXISTS topic_resolutions_by_hash ON topic_resolutions (input_hash, topic_row_id);
CREATE TRIGGER IF NOT EXISTS topic_resolutions_no_update BEFORE UPDATE ON topic_resolutions
BEGIN SELECT RAISE(ABORT, 'topic_resolutions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS topic_resolutions_no_delete BEFORE DELETE ON topic_resolutions
BEGIN SELECT RAISE(ABORT, 'topic_resolutions is append-only'); END;

-- Daily working memory. These rows never stand as canonical weekly topic resolutions.
CREATE TABLE IF NOT EXISTS daily_topic_resolutions (
    daily_topic_id      INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id              TEXT NOT NULL REFERENCES runs (run_id),
    pack                TEXT NOT NULL,
    day                 TEXT NOT NULL,
    topic_key           TEXT NOT NULL,
    canonical_topic_key TEXT,
    label               TEXT NOT NULL,
    event_ids_json      TEXT NOT NULL DEFAULT '[]',
    signal_ids_json     TEXT NOT NULL DEFAULT '[]',
    risk_theme_ids_json TEXT NOT NULL DEFAULT '[]',
    basis               TEXT NOT NULL DEFAULT '',
    common_ste_path     TEXT NOT NULL DEFAULT '',
    differences         TEXT NOT NULL DEFAULT '',
    status              TEXT NOT NULL CHECK (status IN ('ATTACHED', 'PROVISIONAL', 'UNASSIGNED')),
    confidence          REAL NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
    input_hash          TEXT NOT NULL,
    model               TEXT,
    prompt_version      TEXT,
    critic_verdict_json TEXT NOT NULL DEFAULT '{}',
    created_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS daily_topic_resolutions_by_pack_day
    ON daily_topic_resolutions (pack, day, daily_topic_id);
CREATE INDEX IF NOT EXISTS daily_topic_resolutions_by_key
    ON daily_topic_resolutions (pack, topic_key, daily_topic_id);
CREATE INDEX IF NOT EXISTS daily_topic_resolutions_by_hash
    ON daily_topic_resolutions (input_hash, daily_topic_id);
CREATE TRIGGER IF NOT EXISTS daily_topic_resolutions_no_update BEFORE UPDATE ON daily_topic_resolutions
BEGIN SELECT RAISE(ABORT, 'daily_topic_resolutions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS daily_topic_resolutions_no_delete BEFORE DELETE ON daily_topic_resolutions
BEGIN SELECT RAISE(ABORT, 'daily_topic_resolutions is append-only'); END;

CREATE TABLE IF NOT EXISTS daily_situation_snapshots (
    snapshot_id          INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id               TEXT NOT NULL REFERENCES runs (run_id),
    pack                 TEXT NOT NULL,
    entity_id            TEXT,
    day                  TEXT NOT NULL,
    risk_theme_id        TEXT NOT NULL,
    topic_key            TEXT,
    subject_kind         TEXT NOT NULL CHECK (subject_kind IN ('THEME', 'TOPIC')),
    status               TEXT NOT NULL CHECK (status IN ('CHANGED', 'NO_MATERIAL_CHANGE', 'INSUFFICIENT_EVIDENCE', 'WITHHELD')),
    current_situation    TEXT NOT NULL DEFAULT '',
    change_from_prior    TEXT NOT NULL DEFAULT '',
    exposure             TEXT NOT NULL DEFAULT '',
    uncertainties_json   TEXT NOT NULL DEFAULT '[]',
    indicators_json      TEXT NOT NULL DEFAULT '[]',
    event_ids_json       TEXT NOT NULL DEFAULT '[]',
    signal_ids_json      TEXT NOT NULL DEFAULT '[]',
    prior_snapshot_id    INTEGER REFERENCES daily_situation_snapshots (snapshot_id),
    input_hash           TEXT NOT NULL,
    output_hash          TEXT,
    model                TEXT,
    prompt_version       TEXT NOT NULL,
    problems_json        TEXT NOT NULL DEFAULT '[]',
    created_at           TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS daily_situations_by_scope_day
    ON daily_situation_snapshots (pack, entity_id, risk_theme_id, day, snapshot_id);
CREATE INDEX IF NOT EXISTS daily_situations_by_topic
    ON daily_situation_snapshots (pack, topic_key, snapshot_id);
CREATE INDEX IF NOT EXISTS daily_situations_by_hash
    ON daily_situation_snapshots (input_hash, snapshot_id);
CREATE TRIGGER IF NOT EXISTS daily_situation_snapshots_no_update BEFORE UPDATE ON daily_situation_snapshots
BEGIN SELECT RAISE(ABORT, 'daily_situation_snapshots is append-only'); END;
CREATE TRIGGER IF NOT EXISTS daily_situation_snapshots_no_delete BEFORE DELETE ON daily_situation_snapshots
BEGIN SELECT RAISE(ABORT, 'daily_situation_snapshots is append-only'); END;

-- AIRIS handoff: signals the BA head approved, packaged for import.
CREATE TABLE IF NOT EXISTS airis_exports (
    export_id       TEXT PRIMARY KEY,
    created_at      TEXT NOT NULL,
    approved_by     TEXT NOT NULL,
    signal_ids_json TEXT NOT NULL,
    path            TEXT NOT NULL,
    content_hash    TEXT NOT NULL
);

-- Group IT SharePoint import: validated, reusable AI enrichment and deterministic workbook ledgers.
CREATE TABLE IF NOT EXISTS sharepoint_enrichments (
    signal_id       TEXT NOT NULL REFERENCES signals (signal_id),
    run_id          TEXT NOT NULL REFERENCES runs (run_id),
    input_hash      TEXT NOT NULL,
    prompt_version  TEXT NOT NULL,
    model           TEXT,
    status          TEXT NOT NULL,            -- VALIDATED, WITHHELD, FAILED
    enrichment_json TEXT NOT NULL DEFAULT '{}',
    problems_json   TEXT NOT NULL DEFAULT '[]',
    output_hash     TEXT,
    created_at      TEXT NOT NULL,
    PRIMARY KEY (signal_id, run_id, input_hash)
);
CREATE INDEX IF NOT EXISTS ix_sharepoint_enrichments_status
    ON sharepoint_enrichments (status, prompt_version);

CREATE TABLE IF NOT EXISTS sharepoint_exports (
    export_id       TEXT PRIMARY KEY,
    run_id          TEXT NOT NULL REFERENCES runs (run_id),
    pack            TEXT NOT NULL,
    export_date     TEXT NOT NULL,
    signal_ids_json TEXT NOT NULL,
    path            TEXT NOT NULL,
    content_hash    TEXT NOT NULL,
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_sharepoint_exports_pack_date
    ON sharepoint_exports (pack, export_date);

CREATE TABLE IF NOT EXISTS sharepoint_uploads (
    export_id       TEXT PRIMARY KEY REFERENCES sharepoint_exports (export_id),
    content_hash    TEXT NOT NULL,
    local_hash      TEXT NOT NULL,
    site_id         TEXT NOT NULL,
    drive_id        TEXT NOT NULL,
    target_path     TEXT NOT NULL,
    drive_item_id   TEXT,
    web_url         TEXT,
    etag            TEXT,
    size            INTEGER NOT NULL,
    status          TEXT NOT NULL,             -- PENDING, CONFIRMED, FAILED
    error_category  TEXT,
    created_at      TEXT NOT NULL,
    confirmed_at    TEXT
);

-- Every agent call and every logged function call (specs 17 and 27).
CREATE TABLE IF NOT EXISTS execution_log (
    log_id          INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id          TEXT,
    actor_type      TEXT NOT NULL,            -- AGENT, FUNCTION
    actor           TEXT NOT NULL,            -- e.g. Assessor, Critic, ScoreRisk
    version         TEXT,
    model           TEXT,
    subject         TEXT,
    input_hash      TEXT,
    output_hash     TEXT,
    status          TEXT NOT NULL,
    detail_json     TEXT NOT NULL DEFAULT '{}',
    logged_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
    message_id      INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id      TEXT NOT NULL,
    role            TEXT NOT NULL,            -- user, assistant
    content         TEXT NOT NULL,
    citations_json  TEXT NOT NULL DEFAULT '[]',
    created_at      TEXT NOT NULL
);

-- Dataverse sync bookkeeping: what was pushed, under which content hash.
CREATE TABLE IF NOT EXISTS sync_state (
    signal_id       TEXT PRIMARY KEY,
    content_hash    TEXT NOT NULL,
    dataverse_id    TEXT,
    synced_at       TEXT NOT NULL
);

-- Co-Pilot web searches (spec 41): one row per search, for the per-reader daily budget. Private to the reader's own screen.
CREATE TABLE IF NOT EXISTS copilot_web_searches (
    search_id       INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id      TEXT NOT NULL,
    day             TEXT NOT NULL,            -- YYYY-MM-DD, local date of the search
    engine          TEXT NOT NULL,            -- BRAVE, CURRENTS, NONE
    query           TEXT NOT NULL,
    results         INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL,            -- OK, EMPTY, FAILED
    searched_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_copilot_web_day ON copilot_web_searches (profile_id, day);

-- Web pages a reader added to the pool from a Co-Pilot answer (spec 41). The next scan of each pack assesses them like any
-- other page; nothing here keeps or ranks a page.
CREATE TABLE IF NOT EXISTS pool_additions (
    signal_id       TEXT NOT NULL REFERENCES signals (signal_id),
    pack            TEXT NOT NULL,
    added_by        TEXT NOT NULL,
    added_at        TEXT NOT NULL,
    status          TEXT NOT NULL,            -- PENDING, SCANNED
    run_id          TEXT,                     -- the run that assessed it
    PRIMARY KEY (signal_id, pack)
);

-- Events (spec 42): pages that tell the same story, so retrieval returns one item per story with all its outlets.
CREATE TABLE IF NOT EXISTS events (
    event_id        TEXT PRIMARY KEY,
    lead_signal_id  TEXT NOT NULL REFERENCES signals (signal_id),  -- the best-labelled member: lowest tier, then earliest
    first_date      TEXT,
    last_date       TEXT,
    members         INTEGER NOT NULL DEFAULT 1,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS event_members (
    signal_id       TEXT PRIMARY KEY REFERENCES signals (signal_id),
    event_id        TEXT NOT NULL REFERENCES events (event_id),
    joined_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_event_members_event ON event_members (event_id);

-- Daily digests (spec 42): per pack and day, what is new. The Co-Pilot's whats_new tool reads them.
CREATE TABLE IF NOT EXISTS digests (
    pack            TEXT NOT NULL,
    day             TEXT NOT NULL,
    digest_json     TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    PRIMARY KEY (pack, day)
);

-- The weekly source sweep (spec 42): one Brave query per stale or blocked source, at most once in SWEEP_DAYS.
CREATE TABLE IF NOT EXISTS source_sweeps (
    feed_id         TEXT NOT NULL,
    day             TEXT NOT NULL,
    query           TEXT NOT NULL,
    results         INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL,            -- OK, EMPTY, FAILED
    PRIMARY KEY (feed_id, day)
);

-- The weekly adverse news and lessons learnt scan (spec 46). One row per scan; the next scan's period starts at the end of
-- the latest READY scan.
CREATE TABLE IF NOT EXISTS adverse_scans (
    scan_id         TEXT PRIMARY KEY,         -- e.g. 2026-11-09-adverse, also the run id of its searches
    run_date        TEXT NOT NULL,
    window_start    TEXT NOT NULL,
    window_end      TEXT NOT NULL,
    status          TEXT NOT NULL,            -- STARTED, READY, INCOMPLETE
    blockers_json   TEXT NOT NULL DEFAULT '[]',
    report_path     TEXT,
    created_at      TEXT NOT NULL,
    finished_at     TEXT
);

-- Every item a scan included or withheld, so a later scan can remove duplicates and recognise material updates.
CREATE TABLE IF NOT EXISTS adverse_items (
    scan_id         TEXT NOT NULL REFERENCES adverse_scans (scan_id),
    item_id         TEXT NOT NULL,            -- A-1, B-2, C-1 for included items; W-n for withheld ones
    section         TEXT,                     -- A, B, C
    status          TEXT NOT NULL,            -- INCLUDED, WITHHELD, REPEAT
    entity_ids_json TEXT NOT NULL DEFAULT '[]',
    signal_ids_json TEXT NOT NULL DEFAULT '[]',
    event_ids_json  TEXT NOT NULL DEFAULT '[]',
    headline        TEXT NOT NULL DEFAULT '',
    severity        TEXT,
    reason          TEXT,
    item_json       TEXT NOT NULL DEFAULT '{}',
    created_at      TEXT NOT NULL,
    PRIMARY KEY (scan_id, item_id)
);

-- WSH precedents (spec 47): earlier cases named by a WSH Council bulletin. Never inferred by keyword.
CREATE TABLE IF NOT EXISTS wsh_precedents (
    precedent_id    INTEGER PRIMARY KEY AUTOINCREMENT,
    hazard          TEXT NOT NULL,
    mechanism       TEXT NOT NULL,
    earlier_date    TEXT NOT NULL,
    stated_by       TEXT NOT NULL REFERENCES signals (signal_id),
    run_id          TEXT NOT NULL REFERENCES runs (run_id),
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_wsh_precedents_hazard ON wsh_precedents (hazard);
