import express from "express";
import { randomUUID } from "crypto";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import {
  loadWorkspace,
  saveWorkspace,
  getIssue,
  createIssue,
  upsertIssue,
  resetToFixture,
  touchHistory,
} from "./store.js";
import {
  ENTITY_TYPES,
  EVENT_TYPES,
  RELATION_TYPES,
  EVIDENCE_GRADES,
  VIEW_FRAMES,
  FINDING_TYPES,
  validateEdgeProposal,
} from "./ontology.js";
import { runIntelligence, llmMode } from "./llm.js";
import {
  buildReviewPackage,
  reviewGate,
  applyHumanRelationUpgrade,
} from "./reviewGate.js";
import { TRUST_BANNER } from "./fixture.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);

const app = express();
app.use(express.json({ limit: "1mb" }));

// Simple in-memory API rate shield (per process)
const hits = new Map();
function apiShield(req, res, next) {
  const key = req.ip || "local";
  const now = Date.now();
  const bucket = hits.get(key) || [];
  const recent = bucket.filter((t) => now - t < 60_000);
  if (recent.length > 120) {
    return res.status(429).json({ error: "Too many requests" });
  }
  recent.push(now);
  hits.set(key, recent);
  next();
}
app.use("/api", apiShield);

let ws = loadWorkspace();

function activeIssue() {
  return getIssue(ws, ws.activeIssueId);
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    product: "Unique Perspective Developer",
    llmMode: llmMode(),
    trust: TRUST_BANNER,
  });
});

app.get("/api/meta", (_req, res) => {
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
  });
});

app.get("/api/workspace", (_req, res) => {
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
  });
});

app.get("/api/issue/:id?", (req, res) => {
  const id = req.params.id || ws.activeIssueId;
  const issue = getIssue(ws, id);
  if (!issue) return res.status(404).json({ error: "Issue not found" });
  res.json({ issue, llmMode: llmMode(), trustBanner: TRUST_BANNER });
});

app.post("/api/issue", (req, res) => {
  const { title, brief, seedNotes } = req.body || {};
  if (!title || !brief) {
    return res.status(400).json({ error: "title and brief required" });
  }
  const issue = createIssue(ws, { title, brief, seedNotes });
  res.status(201).json({ issue });
});

app.post("/api/issue/:id/select", (req, res) => {
  const issue = getIssue(ws, req.params.id);
  if (!issue) return res.status(404).json({ error: "Issue not found" });
  ws.activeIssueId = issue.id;
  saveWorkspace(ws);
  res.json({ issue });
});

app.post("/api/fixture/reset", (_req, res) => {
  const issue = resetToFixture(ws);
  res.json({ issue, trustBanner: TRUST_BANNER });
});

app.post("/api/issue/:id/freeze", (req, res) => {
  const issue = getIssue(ws, req.params.id);
  if (!issue) return res.status(404).json({ error: "Issue not found" });
  issue.graph_frozen = Boolean(req.body?.frozen ?? true);
  touchHistory(issue, "freeze", `graph_frozen=${issue.graph_frozen}`);
  upsertIssue(ws, issue);
  res.json({ issue });
});

app.post("/api/issue/:id/node", (req, res) => {
  const issue = getIssue(ws, req.params.id);
  if (!issue) return res.status(404).json({ error: "Issue not found" });
  if (issue.graph_frozen) {
    return res.status(409).json({ error: "Graph is frozen" });
  }
  const { kind, type, label, notes, date } = req.body || {};
  if (!kind || !type || !label) {
    return res.status(400).json({ error: "kind, type, label required" });
  }
  const node = {
    id: `${kind === "event" ? "ev" : "ent"}_${randomUUID().slice(0, 8)}`,
    kind: kind === "event" ? "event" : "entity",
    type,
    label,
    notes: notes || "",
    date: date || undefined,
    is_synthetic: Boolean(issue.is_synthetic),
  };
  if (node.kind === "event") issue.events.push(node);
  else issue.entities.push(node);
  touchHistory(issue, "add_node", `${node.kind}:${node.type}:${node.label}`);
  upsertIssue(ws, issue);
  res.status(201).json({ node, issue });
});

app.post("/api/issue/:id/relation", (req, res) => {
  const issue = getIssue(ws, req.params.id);
  if (!issue) return res.status(404).json({ error: "Issue not found" });
  if (issue.graph_frozen) {
    return res.status(409).json({ error: "Graph is frozen" });
  }
  const { type, from, to, grade, evidence, humanUpgrade } = req.body || {};
  const validation = validateEdgeProposal(
    { type, grade: grade || "P", from, to },
    { humanUpgrade: Boolean(humanUpgrade) }
  );
  if (!type || !from || !to) {
    return res.status(400).json({ error: "type, from, to required" });
  }
  const rel = {
    id: `rel_${randomUUID().slice(0, 8)}`,
    type,
    from,
    to,
    grade: validation.acceptedGrade,
    evidence: evidence || "",
    is_synthetic: Boolean(issue.is_synthetic),
    requiresHuman: validation.requiresHuman,
    validationErrors: validation.errors,
  };
  issue.relations.push(rel);
  touchHistory(issue, "add_relation", `${rel.type} ${rel.from}→${rel.to} [${rel.grade}]`);
  upsertIssue(ws, issue);
  res.status(201).json({ relation: rel, validation, issue });
});

app.post("/api/issue/:id/intelligence/:task", async (req, res) => {
  const issue = getIssue(ws, req.params.id);
  if (!issue) return res.status(404).json({ error: "Issue not found" });
  const task = req.params.task;
  if (!["views", "expand", "compose"].includes(task)) {
    return res.status(400).json({ error: "task must be views|expand|compose" });
  }

  const result = await runIntelligence(task, issue);
  ws.llmCallCount = (ws.llmCallCount || 0) + 1;

  if (task === "views" && result.views) {
    issue.views = result.views;
    touchHistory(issue, "views", `mode=${result.mode}`);
  }
  if (task === "expand" && result.proposals) {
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

  upsertIssue(ws, issue);
  res.json({ ...result, issue, trustBanner: TRUST_BANNER });
});

app.post("/api/issue/:id/proposals/:propId/accept", (req, res) => {
  const issue = getIssue(ws, req.params.id);
  if (!issue) return res.status(404).json({ error: "Issue not found" });
  const prop = (issue.proposals || []).find((p) => p.id === req.params.propId);
  if (!prop) return res.status(404).json({ error: "Proposal not found" });

  if (prop.kind === "relation") {
    const validation = validateEdgeProposal(
      { type: prop.type, grade: "P", from: prop.from, to: prop.to },
      { humanUpgrade: false }
    );
    const rel = {
      id: `rel_${randomUUID().slice(0, 8)}`,
      type: prop.type,
      from: prop.from,
      to: prop.to,
      grade: validation.acceptedGrade,
      evidence: prop.rationale || "Accepted proposal",
      is_synthetic: Boolean(issue.is_synthetic),
      fromProposal: prop.id,
    };
    issue.relations.push(rel);
    prop.status = "accepted";
    prop.acceptedRelationId = rel.id;
  } else if (prop.kind === "entity" || prop.kind === "event") {
    const node = {
      id: `${prop.kind === "event" ? "ev" : "ent"}_${randomUUID().slice(0, 8)}`,
      kind: prop.kind === "event" ? "event" : "entity",
      type: prop.type,
      label: prop.label || "Untitled",
      notes: prop.rationale || "",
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
  upsertIssue(ws, issue);
  res.json({ proposal: prop, issue });
});

app.post("/api/issue/:id/review/package", (req, res) => {
  const issue = getIssue(ws, req.params.id);
  if (!issue) return res.status(404).json({ error: "Issue not found" });
  const draftId = req.body?.draftId || issue.drafts?.[issue.drafts.length - 1]?.id;
  const draft = (issue.drafts || []).find((d) => d.id === draftId);
  if (!draft) return res.status(400).json({ error: "Compose a draft first" });

  const pkg = buildReviewPackage(issue, draft, req.body?.reviewerHint || "C S Pan");
  issue.reviewPackages = [...(issue.reviewPackages || []), pkg];
  touchHistory(issue, "review_package", pkg.id);
  upsertIssue(ws, issue);
  res.status(201).json({ package: pkg, issue });
});

app.post("/api/issue/:id/review/:pkgId/decide", (req, res) => {
  const issue = getIssue(ws, req.params.id);
  if (!issue) return res.status(404).json({ error: "Issue not found" });
  const pkg = (issue.reviewPackages || []).find((p) => p.id === req.params.pkgId);
  if (!pkg) return res.status(404).json({ error: "Package not found" });

  const { reviewerId, intent, findings, humanUpgradeRelations } = req.body || {};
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

  // Optional explicit human upgrades after APPROVE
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
  upsertIssue(ws, issue);
  res.json({ decision, package: pkg, upgrades, issue });
});

app.use(express.static(join(__dirname, "..", "public")));

app.get("*", (_req, res) => {
  res.sendFile(join(__dirname, "..", "public", "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`UPD spike listening on http://127.0.0.1:${PORT}`);
  console.log(`LLM mode: ${llmMode()} (secret: OPENAI_API_KEY)`);
  console.log(TRUST_BANNER);
});
