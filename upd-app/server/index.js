import express from "express";
import { randomUUID } from "crypto";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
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
  MAX_ISSUES,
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

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const MAX_LLM_PER_HOUR = 30;

const app = express();
app.use(express.json({ limit: "100kb" }));

const hits = new Map();
function apiShield(req, res, next) {
  const key = req.ip || "local";
  const now = Date.now();
  const bucket = hits.get(key) || [];
  const recent = bucket.filter((t) => now - t < 60_000);
  if (recent.length > 60) {
    return res.status(429).json({ error: "Too many requests" });
  }
  recent.push(now);
  hits.set(key, recent);
  next();
}
app.use("/api", apiShield);

/** Express-friendly auth: private/team apps get Cursor sign-in; local uses simulated viewer. */
async function requireViewer(req, res) {
  const identity = await getIdentity(req);
  if (!identity.verified) {
    res.status(401).json({ error: "Sign in required", reason: identity.reason || "unauthenticated" });
    return null;
  }
  const userId = identity.userId || identity.sub || identity.email;
  if (!userId) {
    res.status(401).json({ error: "Sign in required", reason: "missing_user" });
    return null;
  }
  return { identity, userId: String(userId), displayName: identity.name || identity.email || String(userId) };
}

function withWorkspace(handler) {
  return async (req, res) => {
    try {
      const viewer = await requireViewer(req, res);
      if (!viewer) return;
      const ws = loadWorkspace(viewer.userId);
      req.viewer = viewer;
      req.ws = ws;
      await handler(req, res);
    } catch (err) {
      const status = err.status || 500;
      res.status(status).json({ error: err.message || "Server error" });
    }
  };
}

function sanitizeGrade(g) {
  return EVIDENCE_GRADES.includes(g) ? g : "P";
}

function sanitizeType(t, allowed) {
  return allowed.includes(t) ? t : null;
}

app.get(
  "/api/health",
  withWorkspace(async (req, res) => {
    res.json({
      ok: true,
      product: "Unique Perspective Developer",
      llmMode: llmMode(),
      trust: TRUST_BANNER,
      viewer: { name: req.viewer.displayName, userId: req.viewer.userId },
    });
  })
);

app.get(
  "/api/meta",
  withWorkspace(async (req, res) => {
    res.json({
      entityTypes: ENTITY_TYPES,
      eventTypes: EVENT_TYPES,
      relationTypes: RELATION_TYPES,
      evidenceGrades: EVIDENCE_GRADES,
      viewFrames: VIEW_FRAMES,
      findingTypes: FINDING_TYPES,
      llmMode: llmMode(),
      trustBanner: TRUST_BANNER,
      secret: "OPENAI_API_KEY",
      viewer: { name: req.viewer.displayName, userId: req.viewer.userId },
      limits: { maxIssues: MAX_ISSUES, maxLlmPerHour: MAX_LLM_PER_HOUR },
    });
  })
);

app.get(
  "/api/workspace",
  withWorkspace(async (req, res) => {
    const ws = req.ws;
    const issues = Object.values(ws.issues).map((i) => ({
      id: i.id,
      title: i.title,
      is_synthetic: i.is_synthetic,
      updatedAt: i.updatedAt,
    }));
    res.json({
      activeIssueId: ws.activeIssueId,
      issues,
      llmMode: llmMode(),
      llmCallCount: ws.llmCallCount || 0,
      viewer: { name: req.viewer.displayName, userId: req.viewer.userId },
    });
  })
);

function trustForIssue(issue) {
  if (issue?.fixture_key === "codex_html_jensen") return CODEX_HTML_TRUST_BANNER;
  if (issue?.fixture_key === "codex_delivery_delays") return CODEX_TRUST_BANNER;
  if (issue?.is_synthetic) return TRUST_BANNER;
  return TRUST_BANNER;
}

app.get(
  "/api/issue/:id?",
  withWorkspace(async (req, res) => {
    const id = req.params.id || req.ws.activeIssueId;
    const issue = getIssue(req.ws, id);
    if (!issue) return res.status(404).json({ error: "Issue not found" });
    res.json({ issue, llmMode: llmMode(), trustBanner: trustForIssue(issue) });
  })
);

app.post(
  "/api/issue",
  withWorkspace(async (req, res) => {
    const { title, brief, seedNotes } = req.body || {};
    if (!title || !brief) {
      return res.status(400).json({ error: "title and brief required" });
    }
    const issue = createIssue(req.ws, { title, brief, seedNotes });
    res.status(201).json({ issue });
  })
);

app.post(
  "/api/issue/:id/select",
  withWorkspace(async (req, res) => {
    const issue = getIssue(req.ws, req.params.id);
    if (!issue) return res.status(404).json({ error: "Issue not found" });
    req.ws.activeIssueId = issue.id;
    saveWorkspace(req.ws);
    res.json({ issue });
  })
);

app.post(
  "/api/fixture/reset",
  withWorkspace(async (req, res) => {
    const issue = resetToFixture(req.ws);
    res.json({ issue, trustBanner: TRUST_BANNER });
  })
);

/** Primary Codex shell HTML (2).html → fictional delivery-delays example. */
app.post(
  "/api/fixture/codex",
  withWorkspace(async (req, res) => {
    const mode = req.body?.mode === "replace" ? "replace" : "alongside";
    const issue = loadNamedFixture(req.ws, "codex_delivery_delays", mode);
    res.json({
      issue,
      trustBanner: CODEX_TRUST_BANNER,
      fixture: "codex_delivery_delays",
      mode,
    });
  })
);

/** Alias for delivery-delays. */
app.post(
  "/api/fixture/delivery-delays",
  withWorkspace(async (req, res) => {
    const mode = req.body?.mode === "replace" ? "replace" : "alongside";
    const issue = loadNamedFixture(req.ws, "codex_delivery_delays", mode);
    res.json({
      issue,
      trustBanner: CODEX_TRUST_BANNER,
      fixture: "codex_delivery_delays",
      mode,
    });
  })
);

/** Secondary: unique-perspective.html embedded Jensen/Nvidia case. */
app.post(
  "/api/fixture/jensen",
  withWorkspace(async (req, res) => {
    const mode = req.body?.mode === "replace" ? "replace" : "alongside";
    const issue = loadNamedFixture(req.ws, "codex_html_jensen", mode);
    res.json({
      issue,
      trustBanner: CODEX_HTML_TRUST_BANNER,
      fixture: "codex_html_jensen",
      mode,
    });
  })
);

/** Load Nvidia teaching fixture alongside existing issues. */
app.post(
  "/api/fixture/nvidia",
  withWorkspace(async (req, res) => {
    const mode = req.body?.mode === "replace" ? "replace" : "alongside";
    const issue = loadNamedFixture(req.ws, "nvidia_supply", mode);
    res.json({
      issue,
      trustBanner: TRUST_BANNER,
      fixture: "nvidia_supply",
      mode,
    });
  })
);

/** Reset workspace to both teaching fixtures (Codex active). */
app.post(
  "/api/fixture/both",
  withWorkspace(async (req, res) => {
    const { active, issues } = resetToBothFixtures(req.ws);
    res.json({
      issue: active,
      issues: issues.map((i) => ({ id: i.id, title: i.title, fixture_key: i.fixture_key })),
      trustBanner: CODEX_TRUST_BANNER,
    });
  })
);

app.post(
  "/api/issue/:id/freeze",
  withWorkspace(async (req, res) => {
    const issue = getIssue(req.ws, req.params.id);
    if (!issue) return res.status(404).json({ error: "Issue not found" });
    issue.graph_frozen = Boolean(req.body?.frozen ?? true);
    touchHistory(issue, "freeze", `graph_frozen=${issue.graph_frozen}`);
    upsertIssue(req.ws, issue);
    res.json({ issue });
  })
);

app.post(
  "/api/issue/:id/node",
  withWorkspace(async (req, res) => {
    const issue = getIssue(req.ws, req.params.id);
    if (!issue) return res.status(404).json({ error: "Issue not found" });
    if (issue.graph_frozen) return res.status(409).json({ error: "Graph is frozen" });
    const { kind, type, label, notes, date } = req.body || {};
    if (!kind || !type || !label) {
      return res.status(400).json({ error: "kind, type, label required" });
    }
    const allowed = kind === "event" ? EVENT_TYPES : ENTITY_TYPES;
    const safeType = sanitizeType(type, allowed);
    if (!safeType) return res.status(400).json({ error: "Invalid type" });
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
    upsertIssue(req.ws, issue);
    res.status(201).json({ node, issue });
  })
);

app.post(
  "/api/issue/:id/relation",
  withWorkspace(async (req, res) => {
    const issue = getIssue(req.ws, req.params.id);
    if (!issue) return res.status(404).json({ error: "Issue not found" });
    if (issue.graph_frozen) return res.status(409).json({ error: "Graph is frozen" });
    const { type, from, to, grade, evidence } = req.body || {};
    if (!type || !from || !to) {
      return res.status(400).json({ error: "type, from, to required" });
    }
    const safeType = sanitizeType(type, RELATION_TYPES);
    if (!safeType) return res.status(400).json({ error: "Invalid relation type" });
    // Never trust client humanUpgrade — causal types stay at P until ReviewGate APPROVE path.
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
    upsertIssue(req.ws, issue);
    res.status(201).json({ relation: rel, validation, issue });
  })
);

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

app.post(
  "/api/issue/:id/intelligence/:task",
  withWorkspace(async (req, res) => {
    const issue = getIssue(req.ws, req.params.id);
    if (!issue) return res.status(404).json({ error: "Issue not found" });
    const task = req.params.task;
    if (!["views", "expand", "compose"].includes(task)) {
      return res.status(400).json({ error: "task must be views|expand|compose" });
    }
    checkLlmBudget(req.ws);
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

    upsertIssue(req.ws, issue);
    res.json({ ...result, issue, trustBanner: TRUST_BANNER });
  })
);

app.post(
  "/api/issue/:id/proposals/:propId/accept",
  withWorkspace(async (req, res) => {
    const issue = getIssue(req.ws, req.params.id);
    if (!issue) return res.status(404).json({ error: "Issue not found" });
    const prop = (issue.proposals || []).find((p) => p.id === req.params.propId);
    if (!prop) return res.status(404).json({ error: "Proposal not found" });

    if (prop.kind === "relation") {
      const policy = RELATION_POLICY[prop.type];
      if (policy?.humanOnly) {
        return res.status(403).json({
          error: "Human-only relations (caused/explains) cannot be accepted from proposals; use ReviewGate APPROVE upgrades.",
        });
      }
      const validation = validateEdgeProposal(
        { type: prop.type, grade: "P", from: prop.from, to: prop.to },
        { humanUpgrade: false }
      );
      assertGraphCapacity(issue);
      const rel = {
        id: `rel_${randomUUID().slice(0, 8)}`,
        type: prop.type,
        from: prop.from,
        to: prop.to,
        grade: sanitizeGrade(validation.acceptedGrade),
        evidence: String(prop.rationale || "Accepted proposal").slice(0, 2000),
        is_synthetic: Boolean(issue.is_synthetic),
        fromProposal: prop.id,
      };
      issue.relations.push(rel);
      prop.status = "accepted";
      prop.acceptedRelationId = rel.id;
    } else if (prop.kind === "entity" || prop.kind === "event") {
      assertGraphCapacity(issue);
      const node = {
        id: `${prop.kind === "event" ? "ev" : "ent"}_${randomUUID().slice(0, 8)}`,
        kind: prop.kind === "event" ? "event" : "entity",
        type: prop.type,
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
    upsertIssue(req.ws, issue);
    res.json({ proposal: prop, issue });
  })
);

app.post(
  "/api/issue/:id/review/package",
  withWorkspace(async (req, res) => {
    const issue = getIssue(req.ws, req.params.id);
    if (!issue) return res.status(404).json({ error: "Issue not found" });
    const draftId = req.body?.draftId || issue.drafts?.[issue.drafts.length - 1]?.id;
    const draft = (issue.drafts || []).find((d) => d.id === draftId);
    if (!draft) return res.status(400).json({ error: "Compose a draft first" });

    const pkg = buildReviewPackage(issue, draft, req.viewer.displayName);
    issue.reviewPackages = [...(issue.reviewPackages || []), pkg];
    touchHistory(issue, "review_package", pkg.id);
    upsertIssue(req.ws, issue);
    res.status(201).json({ package: pkg, issue });
  })
);

app.post(
  "/api/issue/:id/review/:pkgId/decide",
  withWorkspace(async (req, res) => {
    const issue = getIssue(req.ws, req.params.id);
    if (!issue) return res.status(404).json({ error: "Issue not found" });
    const pkg = (issue.reviewPackages || []).find((p) => p.id === req.params.pkgId);
    if (!pkg) return res.status(404).json({ error: "Package not found" });

    // Reviewer identity comes from signed-in viewer — never trust client-supplied reviewerId.
    const reviewerId = req.viewer.displayName;
    const { intent, findings, humanUpgradeRelations } = req.body || {};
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
    pkg.reviewerUserId = req.viewer.userId;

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
    upsertIssue(req.ws, issue);
    res.json({ decision, package: pkg, upgrades, issue });
  })
);

app.use(express.static(join(__dirname, "..", "public")));

app.get("*", (_req, res) => {
  res.sendFile(join(__dirname, "..", "public", "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`UPD spike listening on http://127.0.0.1:${PORT}`);
  console.log(`LLM mode: ${llmMode()} (secret: OPENAI_API_KEY)`);
  console.log(TRUST_BANNER);
});
