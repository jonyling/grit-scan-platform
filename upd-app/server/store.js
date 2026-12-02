import { readFileSync, writeFileSync, mkdirSync, existsSync, accessSync, constants } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import {
  buildSyntheticFixture,
  buildCodexDeliveryDelaysFixture,
  buildCodexHtmlJensenFixture,
  buildFixture,
} from "./fixture.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Prefer durable disk; fall back to /tmp then pure memory (Cloud Apps / serverless). */
function resolveDataDir() {
  const candidates = [
    process.env.UPD_DATA_DIR,
    join(__dirname, "..", "data"),
    join("/tmp", "upd-app-data"),
  ].filter(Boolean);

  for (const dir of candidates) {
    try {
      mkdirSync(dir, { recursive: true });
      accessSync(dir, constants.W_OK);
      return { dir, writable: true };
    } catch {
      /* try next */
    }
  }
  return { dir: null, writable: false };
}

const DATA = resolveDataDir();
const memoryWorkspaces = new Map();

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
  // Issue ids are generated as issue_<hex>; fixtures use the same shape.
  if (!/^[A-Za-z0-9_.:-]+$/.test(id)) return false;
  return true;
}

/** Primary seed: embedded case from unique-perspective.html (Jensen/Nvidia). */
export const PRIMARY_FIXTURE_KEY = "codex_html_jensen";

function safeUserKey(userId) {
  return String(userId || "anon").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
}

function dataPathFor(userId) {
  if (!DATA.dir) return null;
  return join(DATA.dir, `workspace-${safeUserKey(userId)}.json`);
}

function emptyWorkspace(ownerUserId) {
  const jensen = buildCodexHtmlJensenFixture();
  const delivery = buildCodexDeliveryDelaysFixture();
  const nvidia = buildSyntheticFixture();
  return {
    schemaVersion: 2,
    ownerUserId,
    // Default: unique-perspective.html embedded Jensen/Nvidia case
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

function findByKey(ws, key) {
  return Object.values(ws.issues || {}).find((i) => i.fixture_key === key) || null;
}

function roomForIssue(ws) {
  if (Object.keys(ws.issues).length < MAX_ISSUES) return true;
  const drop = Object.values(ws.issues).find(
    (i) => i.fixture_key === "nvidia_supply" || i.is_synthetic
  );
  if (drop) {
    delete ws.issues[drop.id];
    return Object.keys(ws.issues).length < MAX_ISSUES;
  }
  return false;
}

/**
 * Ensure unique-perspective.html Jensen case is present and active.
 * Delivery-delays + Nvidia remain available as secondary seeds.
 */
export function ensureHtmlCaseSeed(ws) {
  let changed = false;

  let jensen = findByKey(ws, "codex_html_jensen");
  if (!jensen) {
    jensen = buildCodexHtmlJensenFixture();
    if (roomForIssue(ws)) {
      ws.issues[jensen.id] = jensen;
      changed = true;
    } else {
      jensen = null;
    }
  }

  if (!findByKey(ws, "codex_delivery_delays") && roomForIssue(ws)) {
    const delivery = buildCodexDeliveryDelaysFixture();
    ws.issues[delivery.id] = delivery;
    changed = true;
  }

  if (!findByKey(ws, "nvidia_supply") && roomForIssue(ws)) {
    const nvidia = buildSyntheticFixture();
    ws.issues[nvidia.id] = nvidia;
    changed = true;
  }

  jensen = findByKey(ws, "codex_html_jensen");
  const active = ws.issues[ws.activeIssueId];
  const activeIsOtherSeed =
    active &&
    active.fixture_key &&
    active.fixture_key !== PRIMARY_FIXTURE_KEY;
  const activeEmpty =
    !active ||
    (!(active.reading?.evidence || []).length &&
      !(active.entities || []).length);

  if (jensen && (activeEmpty || activeIsOtherSeed)) {
    if (!active || active.fixture_key || activeEmpty) {
      if (ws.activeIssueId !== jensen.id) {
        ws.activeIssueId = jensen.id;
        changed = true;
      }
    }
  }

  if (changed) saveWorkspace(ws);
  return { ws, changed, activeIssueId: ws.activeIssueId };
}

export function ensureCodexShellSeed(ws) {
  return ensureHtmlCaseSeed(ws);
}

function normalizeWorkspace(ws, userId) {
  ws.ownerUserId = userId;
  ws.schemaVersion = 2;
  ws.issues = Object.assign(Object.create(null), ws.issues || {});
  return ws;
}

export function loadWorkspace(userId) {
  const key = safeUserKey(userId);
  if (memoryWorkspaces.has(key)) {
    const ws = normalizeWorkspace(memoryWorkspaces.get(key), userId);
    ensureHtmlCaseSeed(ws);
    return ws;
  }

  const path = dataPathFor(userId);
  if (path) {
    try {
      if (existsSync(path)) {
        const raw = JSON.parse(readFileSync(path, "utf8"));
        if (raw?.issues && (raw.schemaVersion === 1 || raw.schemaVersion === 2)) {
          const ws = normalizeWorkspace(raw, userId);
          memoryWorkspaces.set(key, ws);
          ensureHtmlCaseSeed(ws);
          return ws;
        }
      }
    } catch {
      /* fall through */
    }
  }

  const ws = emptyWorkspace(userId);
  memoryWorkspaces.set(key, ws);
  saveWorkspace(ws);
  return ws;
}

export function saveWorkspace(ws) {
  const key = safeUserKey(ws.ownerUserId);
  memoryWorkspaces.set(key, ws);
  const path = dataPathFor(ws.ownerUserId);
  if (!path || !DATA.writable) return;
  try {
    mkdirSync(DATA.dir, { recursive: true });
    writeFileSync(path, JSON.stringify(ws, null, 2));
  } catch {
    /* memory remains source of truth */
  }
}

export function getIssue(ws, id) {
  if (!isSafeIssueId(id)) return null;
  if (!ws.issues || typeof ws.issues !== "object") return null;
  if (!Object.prototype.hasOwnProperty.call(ws.issues, id)) return null;
  return ws.issues[id] || null;
}

export function upsertIssue(ws, issue) {
  if (!isSafeIssueId(issue?.id)) {
    const err = new Error("Invalid issue id");
    err.status = 400;
    throw err;
  }
  if (!ws.issues || Object.getPrototypeOf(ws.issues) !== null) {
    ws.issues = Object.assign(Object.create(null), ws.issues || {});
  }
  issue.updatedAt = new Date().toISOString();
  ws.issues[issue.id] = issue;
  ws.activeIssueId = issue.id;
  saveWorkspace(ws);
  return issue;
}

export function createIssue(ws, { title, brief, seedNotes }) {
  const count = Object.keys(ws.issues).length;
  if (count >= MAX_ISSUES) {
    const err = new Error(`Issue limit (${MAX_ISSUES}) reached`);
    err.status = 400;
    throw err;
  }
  const now = new Date().toISOString();
  const issue = {
    id: `issue_${randomUUID().slice(0, 8)}`,
    title: String(title || "Untitled issue").slice(0, 200),
    brief: String(brief || "").slice(0, 8000),
    seedNotes: String(seedNotes || "").slice(0, 4000),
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
    reading: null,
    history: [{ at: now, action: "intake", detail: "Issue created" }],
  };
  return upsertIssue(ws, issue);
}

/** Replace workspace with Nvidia teaching fixture only. */
export function resetToFixture(ws) {
  const fixture = buildSyntheticFixture();
  ws.issues = Object.assign(Object.create(null), { [fixture.id]: fixture });
  ws.activeIssueId = fixture.id;
  saveWorkspace(ws);
  return fixture;
}

/**
 * Load a named teaching / HTML-import fixture.
 * @param {"nvidia_supply"|"codex_delivery_delays"|"codex_html_jensen"|"codex"} key
 * @param {"replace"|"alongside"} mode
 */
export function loadNamedFixture(ws, key = PRIMARY_FIXTURE_KEY, mode = "alongside") {
  const fixture = buildFixture(key);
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
  saveWorkspace(ws);
  return fixture;
}

/** Reset to Jensen primary + delivery + Nvidia. */
export function resetToBothFixtures(ws) {
  const jensen = buildCodexHtmlJensenFixture();
  const delivery = buildCodexDeliveryDelaysFixture();
  const nvidia = buildSyntheticFixture();
  ws.issues = Object.assign(Object.create(null), {
    [jensen.id]: jensen,
    [delivery.id]: delivery,
    [nvidia.id]: nvidia,
  });
  ws.activeIssueId = jensen.id;
  saveWorkspace(ws);
  return { active: jensen, issues: [jensen, delivery, nvidia] };
}

export function touchHistory(issue, action, detail) {
  issue.history = issue.history || [];
  issue.history.push({ at: new Date().toISOString(), action, detail: String(detail || "").slice(0, 500) });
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
  return {
    dataDir: DATA.dir,
    writable: DATA.writable,
    memoryKeys: memoryWorkspaces.size,
  };
}
