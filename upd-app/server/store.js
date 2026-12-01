import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import { buildSyntheticFixture } from "./fixture.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "..", "data");

export const MAX_ISSUES = 20;
export const MAX_ENTITIES = 100;
export const MAX_EVENTS = 100;
export const MAX_RELATIONS = 200;
export const MAX_PROPOSALS = 100;
export const MAX_DRAFTS = 20;

function safeUserKey(userId) {
  return String(userId || "anon").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
}

function dataPathFor(userId) {
  return join(DATA_DIR, `workspace-${safeUserKey(userId)}.json`);
}

function emptyWorkspace(ownerUserId) {
  const fixture = buildSyntheticFixture();
  return {
    schemaVersion: 2,
    ownerUserId,
    activeIssueId: fixture.id,
    issues: { [fixture.id]: fixture },
    llmCallCount: 0,
    llmHourBucket: { hour: "", count: 0 },
    createdAt: new Date().toISOString(),
  };
}

export function loadWorkspace(userId) {
  const path = dataPathFor(userId);
  try {
    if (existsSync(path)) {
      const raw = JSON.parse(readFileSync(path, "utf8"));
      if (raw?.issues && (raw.schemaVersion === 1 || raw.schemaVersion === 2)) {
        raw.ownerUserId = userId;
        raw.schemaVersion = 2;
        return raw;
      }
    }
  } catch {
    /* fall through */
  }
  const ws = emptyWorkspace(userId);
  saveWorkspace(ws);
  return ws;
}

export function saveWorkspace(ws) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(dataPathFor(ws.ownerUserId), JSON.stringify(ws, null, 2));
}

export function getIssue(ws, id) {
  return ws.issues[id] || null;
}

export function upsertIssue(ws, issue) {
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
    history: [{ at: now, action: "intake", detail: "Issue created" }],
  };
  return upsertIssue(ws, issue);
}

export function resetToFixture(ws) {
  const fixture = buildSyntheticFixture();
  ws.issues = { [fixture.id]: fixture };
  ws.activeIssueId = fixture.id;
  saveWorkspace(ws);
  return fixture;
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
}
