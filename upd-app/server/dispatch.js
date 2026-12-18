import { randomUUID } from "crypto";
import { getIdentity } from "../cursor/identity.js";
import {
  loadWorkspace,
  saveWorkspace,
  getIssue,
  createIssue,
  upsertIssue,
  resetToFixture,
  loadNamedFixture,
  resetToBothFixtures,
  touchHistory,
  assertGraphCapacity,
  storeInfo,
  trimReviewPackages,
  isSafeIssueId,
  MAX_ISSUES,
  MAX_REVIEW_PACKAGES,
} from "./store.js";
import {
  ENTITY_TYPES,
  EVENT_TYPES,
  RELATION_TYPES,
  EVIDENCE_GRADES,
  VIEW_FRAMES,
  FINDING_TYPES,
  RELATION_POLICY,
  validateEdgeProposal,
} from "./ontology.js";
import { runIntelligence, llmMode } from "./llm.js";
import {
  buildReviewPackage,
  reviewGate,
  applyHumanRelationUpgrade,
} from "./reviewGate.js";
import {
  TRUST_BANNER,
  CODEX_TRUST_BANNER,
  CODEX_HTML_TRUST_BANNER,
} from "./fixture.js";
import { readOnlyJensenCase } from "./guestCase.js";
import {
  EVIDENCE_STATUSES,
  PERSPECTIVE_LENSES,
  QUESTION_PRIORITIES,
  QUESTION_STATUSES,
  TIMELINE_PHASES,
  TIMELINE_TRACKS,
  addReadingRecord,
  updateReadingRecord,
  deleteReadingRecord,
} from "./reading.js";

const MAX_LLM_PER_HOUR = 30;
const MAX_BODY_BYTES = 100_000;
const MAX_REQ_PER_MIN = 60;
const hits = new Map();
let lastHitPrune = 0;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });
}

function sanitizeGrade(g) {
  return EVIDENCE_GRADES.includes(g) ? g : "P";
}

function sanitizeType(t, allowed) {
  return allowed.includes(t) ? t : null;
}

function trustForIssue(issue) {
  if (issue?.fixture_key === "codex_html_jensen") return CODEX_HTML_TRUST_BANNER;
  if (issue?.fixture_key === "codex_delivery_delays") return CODEX_TRUST_BANNER;
  if (issue?.is_synthetic) return TRUST_BANNER;
  return TRUST_BANNER;
}

function pruneHits(now) {
  if (now - lastHitPrune < 30_000 && hits.size < 500) return;
  lastHitPrune = now;
  for (const [key, recent] of hits) {
    const kept = recent.filter((t) => now - t < 60_000);
    if (kept.length) hits.set(key, kept);
    else hits.delete(key);
  }
  // Hard cap map size so memory cannot grow without bound.
  if (hits.size > 2000) {
    const keys = [...hits.keys()].slice(0, hits.size - 1000);
    for (const key of keys) hits.delete(key);
  }
}

/**
 * Rate limit after auth, keyed by verified viewer id (not spoofable X-Forwarded-For).
 * Pre-auth, use a single coarse bucket so clients cannot mint unlimited keys via headers.
 */
function rateLimited(bucketKey) {
  const now = Date.now();
  pruneHits(now);
  const key = String(bucketKey || "anon").slice(0, 120);
  const recent = (hits.get(key) || []).filter((t) => now - t < 60_000);
  if (recent.length >= MAX_REQ_PER_MIN) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  return false;
}

function signedOutViewer(reason) {
  return {
    guest: true,
    identity: { verified: false, kind: "guest", reason: reason || "missing_header" },
    userId: null,
    displayName: "Signed-out visitor",
  };
}

/** Verified person or API key gets their own workspace. Everyone else is read-only. */
async function resolveViewer(request) {
  const identity = await getIdentity(request);
  const kind = identity?.kind;
  if (!identity?.verified || (kind !== "person" && kind !== "key")) {
    return signedOutViewer(identity?.reason);
  }
  const userId =
    identity.sub ||
    (identity.userId ? String(identity.userId) : null) ||
    identity.email ||
    (identity.ownerUserId ? `owner:${identity.ownerUserId}` : null);
  if (!userId) return signedOutViewer("missing_user");
  const scopedUserId = identity.stage === "preview" ? `${userId}:preview` : String(userId);
  return {
    guest: false,
    identity,
    userId: scopedUserId,
    displayName: identity.name || identity.email || String(userId),
  };
}

function signInRequired() {
  return json(401, { error: "Sign in required", reason: "sign_in_required" });
}

/** Signed-out GET of the seeded case only. No database and no model calls. */
function guestGet(path) {
  const issue = readOnlyJensenCase();
  const viewer = { name: "Signed-out visitor" };
  if (path === "/api/health") {
    return json(200, { ok: true });
  }
  if (path === "/api/meta") {
    return json(200, {
      entityTypes: ENTITY_TYPES,
      eventTypes: EVENT_TYPES,
      relationTypes: RELATION_TYPES,
      evidenceGrades: EVIDENCE_GRADES,
      viewFrames: VIEW_FRAMES,
      findingTypes: FINDING_TYPES,
      evidenceStatuses: EVIDENCE_STATUSES,
      perspectiveLenses: PERSPECTIVE_LENSES,
      questionPriorities: QUESTION_PRIORITIES,
      questionStatuses: QUESTION_STATUSES,
      timelinePhases: TIMELINE_PHASES,
      timelineTracks: TIMELINE_TRACKS,
      readOnly: true,
      trustBanner: CODEX_HTML_TRUST_BANNER,
      viewer,
    });
  }
  if (path === "/api/workspace") {
    return json(200, {
      activeIssueId: issue.id,
      readOnly: true,
      issues: [
        {
          id: issue.id,
          title: issue.title,
          is_synthetic: true,
          updatedAt: issue.updatedAt,
        },
      ],
      viewer,
    });
  }
  const m = match(path, "/api/issue/:id");
  if (path === "/api/issue" || m) {
    if (m?.id && !isSafeIssueId(m.id)) return json(400, { error: "Invalid issue id" });
    if (m?.id && m.id !== issue.id) return json(404, { error: "Issue not found" });
    return json(200, {
      issue,
      readOnly: true,
      trustBanner: CODEX_HTML_TRUST_BANNER,
    });
  }
  return json(404, { error: "Not found" });
}

async function readBody(request) {
  if (request.method === "GET" || request.method === "HEAD") return {};
  const ct = (request.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("application/json")) {
    const err = new Error("Content-Type must be application/json");
    err.status = 415;
    throw err;
  }
  const rawLen = Number(request.headers.get("content-length") || 0);
  if (rawLen > MAX_BODY_BYTES) {
    const err = new Error(`Body too large (max ${MAX_BODY_BYTES} bytes)`);
    err.status = 413;
    throw err;
  }
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
    const err = new Error(`Body too large (max ${MAX_BODY_BYTES} bytes)`);
    err.status = 413;
    throw err;
  }
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    const err = new Error("Invalid JSON body");
    err.status = 400;
    throw err;
  }
}

function checkLlmBudget(ws) {
  const hour = new Date().toISOString().slice(0, 13);
  if (!ws.llmHourBucket || ws.llmHourBucket.hour !== hour) {
    ws.llmHourBucket = { hour, count: 0 };
  }
  if (ws.llmHourBucket.count >= MAX_LLM_PER_HOUR) {
    const err = new Error(`LLM hourly limit (${MAX_LLM_PER_HOUR}) reached`);
    err.status = 429;
    throw err;
  }
  ws.llmHourBucket.count += 1;
  ws.llmCallCount = (ws.llmCallCount || 0) + 1;
}

function match(path, pattern) {
  const pp = pattern.split("/").filter(Boolean);
  const tp = path.split("/").filter(Boolean);
  if (pp.length !== tp.length) return null;
  const params = {};
  for (let i = 0; i < pp.length; i++) {
    if (pp[i].startsWith(":")) params[pp[i].slice(1)] = decodeURIComponent(tp[i]);
    else if (pp[i] !== tp[i]) return null;
  }
  return params;
}

/**
 * Web-standard API entry used by Next.js route handlers (Cursor Apps host)
 * and by the local Express adapter.
 * @param {Request} request
 * @returns {Promise<Response>}
 */
export async function dispatchApi(request) {
  try {
    const url = new URL(request.url);
    let path = url.pathname;
    if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
    const method = request.method.toUpperCase();

    // Public liveness (no auth) — proves the Node API is reachable behind the gate.
    if (method === "GET" && path === "/api/healthz") {
      return json(200, { ok: true });
    }

    if (!path.startsWith("/api")) {
      return json(404, { error: "Not found" });
    }

    const viewer = await resolveViewer(request);
    if (viewer.guest) {
      if (rateLimited("guest")) return json(429, { error: "Too many requests" });
      if (method !== "GET" && method !== "HEAD") return signInRequired();
      return guestGet(path);
    }
    if (rateLimited(`user:${viewer.userId}`)) {
      return json(429, { error: "Too many requests" });
    }
    const ws = await loadWorkspace(viewer.userId);
    const body = await readBody(request);

    if (method === "GET" && path === "/api/health") {
      return json(200, {
        ok: true,
        product: "Unique Perspective Developer",
        llmMode: llmMode(),
        trust: TRUST_BANNER,
        store: storeInfo(),
        viewer: { name: viewer.displayName, userId: viewer.userId },
      });
    }

    if (method === "GET" && path === "/api/meta") {
      return json(200, {
        entityTypes: ENTITY_TYPES,
        eventTypes: EVENT_TYPES,
        relationTypes: RELATION_TYPES,
        evidenceGrades: EVIDENCE_GRADES,
        viewFrames: VIEW_FRAMES,
        findingTypes: FINDING_TYPES,
        evidenceStatuses: EVIDENCE_STATUSES,
        perspectiveLenses: PERSPECTIVE_LENSES,
        questionPriorities: QUESTION_PRIORITIES,
        questionStatuses: QUESTION_STATUSES,
        timelinePhases: TIMELINE_PHASES,
        timelineTracks: TIMELINE_TRACKS,
        llmMode: llmMode(),
        trustBanner: TRUST_BANNER,
        secret: "OPENAI_API_KEY",
        viewer: { name: viewer.displayName, userId: viewer.userId },
        limits: { maxIssues: MAX_ISSUES, maxLlmPerHour: MAX_LLM_PER_HOUR },
        store: storeInfo(),
      });
    }

    if (method === "GET" && path === "/api/workspace") {
      const issues = Object.values(ws.issues).map((i) => ({
        id: i.id,
        title: i.title,
        is_synthetic: i.is_synthetic,
        updatedAt: i.updatedAt,
      }));
      return json(200, {
        activeIssueId: ws.activeIssueId,
        issues,
        llmMode: llmMode(),
        llmCallCount: ws.llmCallCount || 0,
        store: storeInfo(),
        viewer: { name: viewer.displayName, userId: viewer.userId },
      });
    }

    {
      const m = match(path, "/api/issue/:id");
      if (method === "GET" && (path === "/api/issue" || m)) {
        const id = m?.id || ws.activeIssueId;
        if (m?.id && !isSafeIssueId(m.id)) return json(400, { error: "Invalid issue id" });
        const issue = getIssue(ws, id);
        if (!issue) return json(404, { error: "Issue not found" });
        return json(200, { issue, llmMode: llmMode(), trustBanner: trustForIssue(issue) });
      }
    }

    if (method === "POST" && path === "/api/issue") {
      const { title, brief, seedNotes } = body || {};
      if (!title || !brief) return json(400, { error: "title and brief required" });
      const issue = await createIssue(ws, { title, brief, seedNotes });
      return json(201, { issue });
    }

    {
      const m = match(path, "/api/issue/:id/select");
      if (method === "POST" && m) {
        if (!isSafeIssueId(m.id)) return json(400, { error: "Invalid issue id" });
        const issue = getIssue(ws, m.id);
        if (!issue) return json(404, { error: "Issue not found" });
        ws.activeIssueId = issue.id;
        await saveWorkspace(ws);
        return json(200, { issue });
      }
    }

    if (method === "POST" && path === "/api/fixture/reset") {
      const issue = await resetToFixture(ws);
      return json(200, { issue, trustBanner: TRUST_BANNER });
    }

    if (method === "POST" && (path === "/api/fixture/codex" || path === "/api/fixture/jensen")) {
      const mode = body?.mode === "replace" ? "replace" : "alongside";
      const issue = await loadNamedFixture(ws, "codex_html_jensen", mode);
      return json(200, {
        issue,
        trustBanner: CODEX_HTML_TRUST_BANNER,
        fixture: "codex_html_jensen",
        mode,
      });
    }

    if (method === "POST" && path === "/api/fixture/delivery-delays") {
      const mode = body?.mode === "replace" ? "replace" : "alongside";
      const issue = await loadNamedFixture(ws, "codex_delivery_delays", mode);
      return json(200, {
        issue,
        trustBanner: CODEX_TRUST_BANNER,
        fixture: "codex_delivery_delays",
        mode,
      });
    }

    if (method === "POST" && path === "/api/fixture/nvidia") {
      const mode = body?.mode === "replace" ? "replace" : "alongside";
      const issue = await loadNamedFixture(ws, "nvidia_supply", mode);
      return json(200, {
        issue,
        trustBanner: TRUST_BANNER,
        fixture: "nvidia_supply",
        mode,
      });
    }

    if (method === "POST" && path === "/api/fixture/both") {
      const { active, issues } = await resetToBothFixtures(ws);
      return json(200, {
        issue: active,
        issues: issues.map((i) => ({ id: i.id, title: i.title, fixture_key: i.fixture_key })),
        trustBanner: CODEX_TRUST_BANNER,
      });
    }

    {
      const m = match(path, "/api/issue/:id/freeze");
      if (method === "POST" && m) {
        if (!isSafeIssueId(m.id)) return json(400, { error: "Invalid issue id" });
        const issue = getIssue(ws, m.id);
        if (!issue) return json(404, { error: "Issue not found" });
        issue.graph_frozen = Boolean(body?.frozen ?? true);
        touchHistory(issue, "freeze", `graph_frozen=${issue.graph_frozen}`);
        await upsertIssue(ws, issue);
        return json(200, { issue });
      }
    }

    {
      const m = match(path, "/api/issue/:id/reading/:kind");
      if (method === "POST" && m) {
        if (!isSafeIssueId(m.id)) return json(400, { error: "Invalid issue id" });
        const issue = getIssue(ws, m.id);
        if (!issue) return json(404, { error: "Issue not found" });
        if (issue.graph_frozen) return json(409, { error: "Graph is frozen — unfreeze to add entries" });
        const record = addReadingRecord(issue, m.kind, body || {});
        touchHistory(issue, `add_${m.kind}`, `${record.tag}: ${record.claim || record.title || record.question || ""}`);
        await upsertIssue(ws, issue);
        return json(201, { record, issue });
      }
    }

    {
      const m = match(path, "/api/issue/:id/reading/:kind/:recordId");
      if ((method === "PATCH" || method === "PUT") && m) {
        if (!isSafeIssueId(m.id)) return json(400, { error: "Invalid issue id" });
        const issue = getIssue(ws, m.id);
        if (!issue) return json(404, { error: "Issue not found" });
        if (issue.graph_frozen) return json(409, { error: "Graph is frozen — unfreeze to edit entries" });
        const record = updateReadingRecord(issue, m.kind, m.recordId, body || {});
        if (!record) return json(404, { error: "Record not found" });
        touchHistory(issue, `edit_${m.kind}`, `${record.tag}: ${record.claim || record.title || record.question || ""}`);
        await upsertIssue(ws, issue);
        return json(200, { record, issue });
      }
      if (method === "DELETE" && m) {
        if (!isSafeIssueId(m.id)) return json(400, { error: "Invalid issue id" });
        const issue = getIssue(ws, m.id);
        if (!issue) return json(404, { error: "Issue not found" });
        if (issue.graph_frozen) return json(409, { error: "Graph is frozen — unfreeze to delete entries" });
        const removed = deleteReadingRecord(issue, m.kind, m.recordId);
        if (!removed) return json(404, { error: "Record not found" });
        touchHistory(issue, `delete_${m.kind}`, removed.tag || m.recordId);
        await upsertIssue(ws, issue);
        return json(200, { removed, issue });
      }
    }

    {
      const m = match(path, "/api/issue/:id/node");
      if (method === "POST" && m) {
        if (!isSafeIssueId(m.id)) return json(400, { error: "Invalid issue id" });
        const issue = getIssue(ws, m.id);
        if (!issue) return json(404, { error: "Issue not found" });
        if (issue.graph_frozen) return json(409, { error: "Graph is frozen" });
        const { kind, type, label, notes, date } = body || {};
        if (!kind || !type || !label) return json(400, { error: "kind, type, label required" });
        const allowed = kind === "event" ? EVENT_TYPES : ENTITY_TYPES;
        const safeType = sanitizeType(type, allowed);
        if (!safeType) return json(400, { error: "Invalid type" });
        assertGraphCapacity(issue);
        const node = {
          id: `${kind === "event" ? "ev" : "ent"}_${randomUUID().slice(0, 8)}`,
          kind: kind === "event" ? "event" : "entity",
          type: safeType,
          label: String(label).slice(0, 200),
          notes: String(notes || "").slice(0, 2000),
          date: date ? String(date).slice(0, 32) : undefined,
          is_synthetic: Boolean(issue.is_synthetic),
        };
        if (node.kind === "event") issue.events.push(node);
        else issue.entities.push(node);
        touchHistory(issue, "add_node", `${node.kind}:${node.type}:${node.label}`);
        await upsertIssue(ws, issue);
        return json(201, { node, issue });
      }
    }

    {
      const m = match(path, "/api/issue/:id/relation");
      if (method === "POST" && m) {
        if (!isSafeIssueId(m.id)) return json(400, { error: "Invalid issue id" });
        const issue = getIssue(ws, m.id);
        if (!issue) return json(404, { error: "Issue not found" });
        if (issue.graph_frozen) return json(409, { error: "Graph is frozen" });
        const { type, from, to, grade, evidence } = body || {};
        if (!type || !from || !to) return json(400, { error: "type, from, to required" });
        const safeType = sanitizeType(type, RELATION_TYPES);
        if (!safeType) return json(400, { error: "Invalid relation type" });
        const validation = validateEdgeProposal(
          { type: safeType, grade: sanitizeGrade(grade || "P"), from: String(from), to: String(to) },
          { humanUpgrade: false }
        );
        assertGraphCapacity(issue);
        const rel = {
          id: `rel_${randomUUID().slice(0, 8)}`,
          type: safeType,
          from: String(from).slice(0, 80),
          to: String(to).slice(0, 80),
          grade: sanitizeGrade(validation.acceptedGrade),
          evidence: String(evidence || "").slice(0, 2000),
          is_synthetic: Boolean(issue.is_synthetic),
          requiresHuman: validation.requiresHuman,
          validationErrors: validation.errors,
        };
        issue.relations.push(rel);
        touchHistory(issue, "add_relation", `${rel.type} ${rel.from}→${rel.to} [${rel.grade}]`);
        await upsertIssue(ws, issue);
        return json(201, { relation: rel, validation, issue });
      }
    }

    {
      const m = match(path, "/api/issue/:id/intelligence/:task");
      if (method === "POST" && m) {
        if (!isSafeIssueId(m.id)) return json(400, { error: "Invalid issue id" });
        const issue = getIssue(ws, m.id);
        if (!issue) return json(404, { error: "Issue not found" });
        const task = m.task;
        if (!["views", "expand", "compose"].includes(task)) {
          return json(400, { error: "task must be views|expand|compose" });
        }
        if (viewer.identity?.kind !== "person") {
          return json(403, { error: "Model steps require a signed-in person." });
        }
        checkLlmBudget(ws);
        const result = await runIntelligence(task, issue);

        if (task === "views" && result.views) {
          issue.views = result.views;
          touchHistory(issue, "views", `mode=${result.mode}`);
        }
        if (task === "expand" && result.proposals) {
          assertGraphCapacity(issue);
          const stamped = result.proposals.map((p) => ({
            ...p,
            id: `prop_${randomUUID().slice(0, 8)}`,
            grade: "P",
            status: "proposed",
            createdAt: new Date().toISOString(),
          }));
          issue.proposals = [...(issue.proposals || []), ...stamped];
          touchHistory(issue, "expand", `${stamped.length} proposals mode=${result.mode}`);
          result.proposals = stamped;
        }
        if (task === "compose" && result.draft) {
          assertGraphCapacity(issue);
          const draft = {
            ...result.draft,
            id: `draft_${randomUUID().slice(0, 8)}`,
            createdAt: new Date().toISOString(),
            mode: result.mode,
            label: result.label,
          };
          issue.drafts = [...(issue.drafts || []), draft];
          touchHistory(issue, "compose", `draft ${draft.id} mode=${result.mode}`);
          result.draft = draft;
        }

        await upsertIssue(ws, issue);
        return json(200, { ...result, issue, trustBanner: trustForIssue(issue) });
      }
    }

    {
      const m = match(path, "/api/issue/:id/proposals/:propId/accept");
      if (method === "POST" && m) {
        if (!isSafeIssueId(m.id)) return json(400, { error: "Invalid issue id" });
        const issue = getIssue(ws, m.id);
        if (!issue) return json(404, { error: "Issue not found" });
        const prop = (issue.proposals || []).find((p) => p.id === m.propId);
        if (!prop) return json(404, { error: "Proposal not found" });

        if (prop.kind === "relation") {
          const safeType = sanitizeType(prop.type, RELATION_TYPES);
          if (!safeType) {
            return json(400, { error: "Proposal has an invalid relation type" });
          }
          const policy = RELATION_POLICY[safeType];
          if (!policy || policy.humanOnly) {
            return json(403, {
              error:
                "Human-only relations (caused/explains) cannot be accepted from proposals; use ReviewGate APPROVE upgrades.",
            });
          }
          const validation = validateEdgeProposal(
            { type: safeType, grade: "P", from: prop.from, to: prop.to },
            { humanUpgrade: false }
          );
          if (!validation.ok) {
            return json(403, { error: validation.errors.join(" ") || "Relation proposal rejected" });
          }
          assertGraphCapacity(issue);
          const rel = {
            id: `rel_${randomUUID().slice(0, 8)}`,
            type: safeType,
            from: String(prop.from || "").slice(0, 80),
            to: String(prop.to || "").slice(0, 80),
            grade: sanitizeGrade(validation.acceptedGrade),
            evidence: String(prop.rationale || "Accepted proposal").slice(0, 2000),
            is_synthetic: Boolean(issue.is_synthetic),
            fromProposal: prop.id,
          };
          issue.relations.push(rel);
          prop.status = "accepted";
          prop.acceptedRelationId = rel.id;
        } else if (prop.kind === "entity" || prop.kind === "event") {
          const allowed = prop.kind === "event" ? EVENT_TYPES : ENTITY_TYPES;
          const safeType = sanitizeType(prop.type, allowed);
          if (!safeType) {
            return json(400, { error: "Proposal has an invalid node type" });
          }
          assertGraphCapacity(issue);
          const node = {
            id: `${prop.kind === "event" ? "ev" : "ent"}_${randomUUID().slice(0, 8)}`,
            kind: prop.kind === "event" ? "event" : "entity",
            type: safeType,
            label: String(prop.label || "Untitled").slice(0, 200),
            notes: String(prop.rationale || "").slice(0, 2000),
            is_synthetic: Boolean(issue.is_synthetic),
            fromProposal: prop.id,
          };
          if (node.kind === "event") issue.events.push(node);
          else issue.entities.push(node);
          prop.status = "accepted";
          prop.acceptedNodeId = node.id;
        } else {
          prop.status = "accepted";
        }

        touchHistory(issue, "accept_proposal", prop.id);
        await upsertIssue(ws, issue);
        return json(200, { proposal: prop, issue });
      }
    }

    {
      const m = match(path, "/api/issue/:id/review/package");
      if (method === "POST" && m) {
        if (!isSafeIssueId(m.id)) return json(400, { error: "Invalid issue id" });
        const issue = getIssue(ws, m.id);
        if (!issue) return json(404, { error: "Issue not found" });
        const draftId = body?.draftId || issue.drafts?.[issue.drafts.length - 1]?.id;
        const draft = (issue.drafts || []).find((d) => d.id === draftId);
        if (!draft) return json(400, { error: "Compose a draft first" });

        if ((issue.reviewPackages || []).length >= MAX_REVIEW_PACKAGES) {
          return json(400, {
            error: `Review package limit (${MAX_REVIEW_PACKAGES}) reached`,
          });
        }
        const pkg = buildReviewPackage(issue, draft, viewer.displayName);
        issue.reviewPackages = [...(issue.reviewPackages || []), pkg];
        trimReviewPackages(issue);
        touchHistory(issue, "review_package", pkg.id);
        await upsertIssue(ws, issue);
        return json(201, { package: pkg, issue });
      }
    }

    {
      const m = match(path, "/api/issue/:id/review/:pkgId/decide");
      if (method === "POST" && m) {
        if (!isSafeIssueId(m.id)) return json(400, { error: "Invalid issue id" });
        if (viewer.identity?.kind !== "person") {
          return json(403, { error: "ReviewGate decisions require a signed-in human reviewer." });
        }
        const issue = getIssue(ws, m.id);
        if (!issue) return json(404, { error: "Issue not found" });
        const pkg = (issue.reviewPackages || []).find((p) => p.id === m.pkgId);
        if (!pkg) return json(404, { error: "Package not found" });

        const reviewerId = viewer.displayName;
        const { intent, findings, humanUpgradeRelations } = body || {};
        const decision = reviewGate({
          pkg,
          reviewerId,
          intent,
          findings,
          humanUpgradeRelations,
        });

        pkg.decision = decision;
        pkg.status = decision.package_status_instruction || pkg.status;
        pkg.reviewedAt = new Date().toISOString();
        pkg.reviewerId = reviewerId;
        pkg.reviewerUserId = viewer.userId;

        const upgrades = [];
        if (decision.approval_eligible && Array.isArray(humanUpgradeRelations)) {
          for (const up of humanUpgradeRelations) {
            const result = applyHumanRelationUpgrade(issue, {
              relationId: up.relationId,
              newType: up.toType,
              reviewerId,
              decision,
            });
            upgrades.push(result);
          }
        }

        touchHistory(issue, "review_decide", `${intent} → ${decision.review_outcome}`);
        await upsertIssue(ws, issue);
        return json(200, { decision, package: pkg, upgrades, issue });
      }
    }

    return json(404, { error: "Not found", path, method });
  } catch (err) {
    const status = err.status || 500;
    return json(status, { error: err.message || "Server error" });
  }
}
