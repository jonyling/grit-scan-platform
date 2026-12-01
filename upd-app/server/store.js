import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import { buildSyntheticFixture } from "./fixture.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_PATH = join(__dirname, "..", "data", "workspace.json");

function emptyWorkspace() {
  const fixture = buildSyntheticFixture();
  return {
    schemaVersion: 1,
    activeIssueId: fixture.id,
    issues: { [fixture.id]: fixture },
    llmCallCount: 0,
    createdAt: new Date().toISOString(),
  };
}

export function loadWorkspace() {
  try {
    if (existsSync(DATA_PATH)) {
      const raw = JSON.parse(readFileSync(DATA_PATH, "utf8"));
      if (raw?.schemaVersion === 1 && raw.issues) return raw;
    }
  } catch {
    /* fall through */
  }
  const ws = emptyWorkspace();
  saveWorkspace(ws);
  return ws;
}

export function saveWorkspace(ws) {
  mkdirSync(dirname(DATA_PATH), { recursive: true });
  writeFileSync(DATA_PATH, JSON.stringify(ws, null, 2));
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
  const now = new Date().toISOString();
  const issue = {
    id: `issue_${randomUUID().slice(0, 8)}`,
    title: title || "Untitled issue",
    brief: brief || "",
    seedNotes: seedNotes || "",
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
  issue.history.push({ at: new Date().toISOString(), action, detail });
}
