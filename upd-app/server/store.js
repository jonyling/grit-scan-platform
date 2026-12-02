import { randomUUID } from "crypto";
import { sql, dbBackend } from "./db.js";
import { ensureReading } from "./reading.js";
import {
  buildSyntheticFixture,
  buildCodexDeliveryDelaysFixture,
  buildCodexHtmlJensenFixture,
  buildFixture,
  CODEX_HTML_FIXTURE_VERSION,
} from "./fixture.js";

export const MAX_ISSUES = 20;
export const MAX_ENTITIES = 100;
export const MAX_EVENTS = 100;
export const MAX_RELATIONS = 200;
export const MAX_PROPOSALS = 100;
export const MAX_DRAFTS = 20;
export const MAX_REVIEW_PACKAGES = 20;

const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Reject prototype-pollution keys and non-own issue ids. */
export function isSafeIssueId(id) {
  if (typeof id !== "string" || !id || id.length > 80) return false;
  if (BLOCKED_KEYS.has(id)) return false;
  if (!/^[A-Za-z0-9_.:-]+$/.test(id)) return false;
  return true;
}

/** Primary seed: embedded case from unique-perspective.html (Jensen/Nvidia). */
export const PRIMARY_FIXTURE_KEY = "codex_html_jensen";

function safeUserKey(userId) {
  return String(userId || "anon").replace(/[^a-zA-Z0-9_:@.-]/g, "_").slice(0, 120);
}

function emptyWorkspace(ownerUserId) {
  const jensen = buildCodexHtmlJensenFixture();
  const delivery = buildCodexDeliveryDelaysFixture();
  const nvidia = buildSyntheticFixture();
  ensureReading(jensen);
  ensureReading(delivery);
  ensureReading(nvidia);
  return {
    schemaVersion: 2,
    ownerUserId,
    activeIssueId: jensen.id,
    issues: Object.assign(Object.create(null), {
      [jensen.id]: jensen,
      [delivery.id]: delivery,
      [nvidia.id]: nvidia,
    }),
    llmCallCount: 0,
    llmHourBucket: { hour: "", count: 0 },
    createdAt: new Date().toISOString(),
  };
}

function normalizeWorkspace(ws, userId) {
  ws.ownerUserId = userId;
  ws.schemaVersion = 2;
  ws.issues = Object.assign(Object.create(null), ws.issues || {});
  for (const issue of Object.values(ws.issues)) {
    if (issue && typeof issue === "object") ensureReading(issue);
  }
  if (!ws.activeIssueId || !Object.prototype.hasOwnProperty.call(ws.issues, ws.activeIssueId)) {
    const first = Object.keys(ws.issues)[0] || null;
    ws.activeIssueId = first;
  }
  return ws;
}

function upgradeSeededJensenIssue(ws) {
  let upgraded = false;
  for (const [id, issue] of Object.entries(ws.issues || {})) {
    if (!issue || issue.fixture_key !== PRIMARY_FIXTURE_KEY) continue;
    if ((issue.fixture_version || 1) >= CODEX_HTML_FIXTURE_VERSION) continue;

    const fresh = buildCodexHtmlJensenFixture();
    ensureReading(fresh);
    ensureReading(issue);

    const hasUserEdits = (issue.history || []).some((h) =>
      /^(add_|edit_|delete_|views|expand|compose|review_|accept_proposal)/.test(h?.action || "")
    );

    if (!hasUserEdits) {
      // Unmodified v1 seed: upgrade cleanly in-place, preserving the issue id.
      fresh.id = id;
      fresh.createdAt = issue.createdAt || fresh.createdAt;
      ws.issues[id] = fresh;
      upgraded = true;
    } else {
      // User already edited this case: preserve custom entries, upgrade blank E01,
      // and append any missing v2 evidence records.
      const existingEv = issue.reading.evidence || [];
      const existingTags = new Set(existingEv.map((e) => e.tag));
      const freshByTag = new Map(fresh.reading.evidence.map((e) => [e.tag, e]));

      for (let i = 0; i < existingEv.length; i++) {
        const cur = existingEv[i];
        const f = freshByTag.get(cur.tag);
        if (f && !cur.passage && !cur.source && !cur.url) {
          existingEv[i] = { ...f, id: cur.id || f.id };
        }
      }
      for (const ev of fresh.reading.evidence) {
        if (!existingTags.has(ev.tag)) {
          existingEv.push(ev);
          const ent = fresh.entities.find((e) => e.id === ev.claimId);
          if (ent && !(issue.entities || []).some((e) => e.id === ent.id)) {
            issue.entities.push(ent);
          }
        }
      }
      issue.reading.evidence = existingEv;

      // Also merge missing timeline records and marketSeries without clobbering user timeline entries.
      const existingTl = issue.reading.timeline || [];
      const existingTlTags = new Set(existingTl.map((t) => t.tag));
      for (const tl of fresh.reading.timeline || []) {
        if (!existingTlTags.has(tl.tag)) existingTl.push(tl);
      }
      issue.reading.timeline = existingTl;
      if (!issue.reading.marketSeries && fresh.reading.marketSeries) {
        issue.reading.marketSeries = fresh.reading.marketSeries;
      }

      issue.fixture_version = CODEX_HTML_FIXTURE_VERSION;
      issue.updatedAt = new Date().toISOString();
      upgraded = true;
    }
  }
  return upgraded;
}

export async function loadWorkspace(userId) {
  const key = safeUserKey(userId);
  const rows = await sql(
    "select data from upd_workspaces where owner_user_id = $1",
    [key]
  );

  if (rows.length > 0 && rows[0]?.data?.issues) {
    const raw =
      typeof rows[0].data === "string" ? JSON.parse(rows[0].data) : rows[0].data;
    const ws = normalizeWorkspace(raw, userId);
    if (Object.keys(ws.issues).length === 0) {
      const seeded = emptyWorkspace(userId);
      await saveWorkspace(seeded);
      return seeded;
    }
    if (upgradeSeededJensenIssue(ws)) {
      await saveWorkspace(ws);
    }
    return ws;
  }

  const ws = emptyWorkspace(userId);
  await saveWorkspace(ws);
  return ws;
}

export async function saveWorkspace(ws) {
  const key = safeUserKey(ws.ownerUserId);
  const payload = JSON.stringify(ws);
  await sql(
    `insert into upd_workspaces (owner_user_id, data, updated_at)
     values ($1, $2::jsonb, now())
     on conflict (owner_user_id)
     do update set data = excluded.data, updated_at = now()`,
    [key, payload]
  );
}

export function getIssue(ws, id) {
  if (!isSafeIssueId(id)) return null;
  if (!ws.issues || typeof ws.issues !== "object") return null;
  if (!Object.prototype.hasOwnProperty.call(ws.issues, id)) return null;
  const issue = ws.issues[id] || null;
  if (issue) ensureReading(issue);
  return issue;
}

export async function upsertIssue(ws, issue) {
  if (!isSafeIssueId(issue?.id)) {
    const err = new Error("Invalid issue id");
    err.status = 400;
    throw err;
  }
  if (!ws.issues || Object.getPrototypeOf(ws.issues) !== null) {
    ws.issues = Object.assign(Object.create(null), ws.issues || {});
  }
  ensureReading(issue);
  issue.updatedAt = new Date().toISOString();
  ws.issues[issue.id] = issue;
  ws.activeIssueId = issue.id;
  await saveWorkspace(ws);
  return issue;
}

export async function createIssue(ws, { title, brief, seedNotes }) {
  const count = Object.keys(ws.issues).length;
  if (count >= MAX_ISSUES) {
    const err = new Error(`Issue limit (${MAX_ISSUES}) reached`);
    err.status = 400;
    throw err;
  }
  const now = new Date().toISOString();
  const cleanTitle = String(title || "Untitled issue").slice(0, 200);
  const cleanBrief = String(brief || "").slice(0, 8000);
  const cleanNotes = String(seedNotes || "").slice(0, 4000);
  const issue = {
    id: `issue_${randomUUID().slice(0, 8)}`,
    title: cleanTitle,
    brief: cleanBrief,
    seedNotes: cleanNotes,
    createdAt: now,
    updatedAt: now,
    is_synthetic: false,
    graph_frozen: false,
    entities: [],
    events: [],
    relations: [],
    proposals: [],
    views: {},
    drafts: [],
    reviewPackages: [],
    reading: {
      frame: {
        title: cleanTitle,
        question: cleanBrief,
        notes: cleanNotes,
        helper: "Keep what a source says separate from your proposed explanation.",
      },
      evidence: [],
      perspectives: [],
      questions: [],
      timeline: [],
    },
    history: [{ at: now, action: "intake", detail: "Issue created" }],
  };
  return upsertIssue(ws, issue);
}

/** Replace workspace with Nvidia teaching fixture only. */
export async function resetToFixture(ws) {
  const fixture = buildSyntheticFixture();
  ensureReading(fixture);
  ws.issues = Object.assign(Object.create(null), { [fixture.id]: fixture });
  ws.activeIssueId = fixture.id;
  await saveWorkspace(ws);
  return fixture;
}

/**
 * Load a named teaching / HTML-import fixture.
 * @param {"nvidia_supply"|"codex_delivery_delays"|"codex_html_jensen"|"codex"} key
 * @param {"replace"|"alongside"} mode
 */
export async function loadNamedFixture(ws, key = PRIMARY_FIXTURE_KEY, mode = "alongside") {
  const fixture = buildFixture(key);
  ensureReading(fixture);
  if (!ws.issues || Object.getPrototypeOf(ws.issues) !== null) {
    ws.issues = Object.assign(Object.create(null), ws.issues || {});
  }
  if (mode === "replace") {
    ws.issues = Object.assign(Object.create(null), { [fixture.id]: fixture });
  } else {
    for (const [id, issue] of Object.entries(ws.issues)) {
      if (issue.fixture_key && issue.fixture_key === fixture.fixture_key) {
        delete ws.issues[id];
      }
    }
    if (Object.keys(ws.issues).length >= MAX_ISSUES) {
      const err = new Error(`Issue limit (${MAX_ISSUES}) reached`);
      err.status = 400;
      throw err;
    }
    ws.issues[fixture.id] = fixture;
  }
  ws.activeIssueId = fixture.id;
  await saveWorkspace(ws);
  return fixture;
}

/** Reset to Jensen primary + delivery + Nvidia. */
export async function resetToBothFixtures(ws) {
  const jensen = buildCodexHtmlJensenFixture();
  const delivery = buildCodexDeliveryDelaysFixture();
  const nvidia = buildSyntheticFixture();
  ensureReading(jensen);
  ensureReading(delivery);
  ensureReading(nvidia);
  ws.issues = Object.assign(Object.create(null), {
    [jensen.id]: jensen,
    [delivery.id]: delivery,
    [nvidia.id]: nvidia,
  });
  ws.activeIssueId = jensen.id;
  await saveWorkspace(ws);
  return { active: jensen, issues: [jensen, delivery, nvidia] };
}

export function touchHistory(issue, action, detail) {
  issue.history = issue.history || [];
  issue.history.push({
    at: new Date().toISOString(),
    action,
    detail: String(detail || "").slice(0, 500),
  });
  if (issue.history.length > 200) issue.history = issue.history.slice(-200);
}

export function assertGraphCapacity(issue) {
  if ((issue.entities || []).length > MAX_ENTITIES) {
    const err = new Error(`Entity limit (${MAX_ENTITIES}) reached`);
    err.status = 400;
    throw err;
  }
  if ((issue.events || []).length > MAX_EVENTS) {
    const err = new Error(`Event limit (${MAX_EVENTS}) reached`);
    err.status = 400;
    throw err;
  }
  if ((issue.relations || []).length > MAX_RELATIONS) {
    const err = new Error(`Relation limit (${MAX_RELATIONS}) reached`);
    err.status = 400;
    throw err;
  }
  if ((issue.proposals || []).length > MAX_PROPOSALS) {
    const err = new Error(`Proposal limit (${MAX_PROPOSALS}) reached`);
    err.status = 400;
    throw err;
  }
  if ((issue.drafts || []).length > MAX_DRAFTS) {
    const err = new Error(`Draft limit (${MAX_DRAFTS}) reached`);
    err.status = 400;
    throw err;
  }
  if ((issue.reviewPackages || []).length > MAX_REVIEW_PACKAGES) {
    const err = new Error(`Review package limit (${MAX_REVIEW_PACKAGES}) reached`);
    err.status = 400;
    throw err;
  }
}

export function trimReviewPackages(issue) {
  issue.reviewPackages = issue.reviewPackages || [];
  if (issue.reviewPackages.length > MAX_REVIEW_PACKAGES) {
    issue.reviewPackages = issue.reviewPackages.slice(-MAX_REVIEW_PACKAGES);
  }
}

export function storeInfo() {
  const backend = dbBackend();
  return {
    backend,
    persistent: backend === "postgres",
  };
}
