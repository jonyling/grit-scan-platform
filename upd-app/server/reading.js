import { randomUUID } from "crypto";
import { VIEW_FRAMES } from "./ontology.js";

export const EVIDENCE_STATUSES = [
  "Unverified",
  "Commentary (Unverified)",
  "Secondary",
  "Primary",
  "Verified",
  "Corroborated",
  "Disputed",
  "Refuted",
];

export const PERSPECTIVE_LENSES = [
  "Regulation",
  "Industrial constraints",
  "Commercial incentives",
  "Political incentives",
  "Information quality",
  "Operational",
  "Other",
];

export const QUESTION_PRIORITIES = ["High", "Medium", "Low"];
export const QUESTION_STATUSES = ["Open", "Investigating", "Answered", "Deferred"];

export const TIMELINE_PHASES = ["Precursors", "Core event", "Aftermath"];
export const TIMELINE_TRACKS = [
  "Nvidia / Jensen",
  "Anthropic IPO & Shares",
  "Policy & Investigations",
  "Market & Price",
  "Media & Commentary",
];

const MAX_EVIDENCE = 100;
const MAX_PERSPECTIVES = 50;
const MAX_QUESTIONS = 100;
const MAX_TIMELINE = 120;
const MAX_ENTITIES_FOR_SYNC = 100;

function badRequest(msg) {
  const err = new Error(msg);
  err.status = 400;
  return err;
}

function cleanText(val, max) {
  return String(val ?? "").trim().slice(0, max);
}

function sanitizeUrl(val) {
  const s = cleanText(val, 1000);
  if (!s) return "";
  // Block dangerous URI schemes (javascript:, data:, vbscript:, file:, etc.)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) {
    if (!/^https?:\/\//i.test(s)) {
      throw badRequest(
        "Source URL must start with http:// or https://, or be a plain file/document reference."
      );
    }
  }
  return s;
}

function cleanStringArray(val, { allowed = null, maxItems = 30, maxLen = 64 } = {}) {
  let items = [];
  if (Array.isArray(val)) {
    items = val.map((x) => cleanText(x, maxLen)).filter(Boolean);
  } else if (typeof val === "string" && val.trim()) {
    items = val
      .split(",")
      .map((x) => cleanText(x, maxLen))
      .filter(Boolean);
  }
  if (allowed) {
    items = items.filter((x) => allowed.includes(x));
  }
  return [...new Set(items)].slice(0, maxItems);
}

function nextTag(list, prefix) {
  let max = 0;
  const re = new RegExp(`^${prefix}(\\d+)$`, "i");
  for (const item of list || []) {
    const m = re.exec(String(item?.tag || ""));
    if (m) {
      const n = Number(m[1]);
      if (n > max) max = n;
    }
  }
  return `${prefix}${String(max + 1).padStart(2, "0")}`;
}

export function ensureReading(issue) {
  if (!issue.reading || typeof issue.reading !== "object") {
    const evidence = (issue.entities || [])
      .filter((e) => e.type === "Claim" && e.reading_role !== "perspective")
      .map((e, i) => {
        const tag = e.evidence_tag || `E${String(i + 1).padStart(2, "0")}`;
        return {
          id: `ev_${tag.toLowerCase()}`,
          tag,
          claimId: e.id,
          claim: e.label || "",
          passage: e.passage || "",
          source: e.source || "",
          url: e.url || "",
          eventDate: e.eventDate || "",
          publicationDate: e.publicationDate || "",
          status: EVIDENCE_STATUSES.includes(e.status)
            ? e.status
            : "Unverified",
          notes: e.notes || "",
        };
      });

    const perspectives = (issue.entities || [])
      .filter(
        (e) =>
          e.reading_role === "perspective" ||
          (e.type === "Claim" && /proposed explanation/i.test(e.label || ""))
      )
      .map((e, i) => {
        const tag = e.perspective_tag || `P${String(i + 1).padStart(2, "0")}`;
        return {
          id: `persp_${tag.toLowerCase()}`,
          tag,
          claimId: e.id,
          title: e.label || "",
          lens: e.lens || "Other",
          mechanism: e.mechanism || e.notes || "",
          assumptions: e.assumptions || "",
          against: e.against || "",
          change: e.change || "",
          evidenceTags: Array.isArray(e.evidenceTags) ? e.evidenceTags : [],
        };
      });

    issue.reading = {
      frame: {
        title: issue.title || "",
        question: issue.brief || "",
        notes: issue.seedNotes || "",
        helper: "Keep what a source says separate from your proposed explanation.",
      },
      evidence,
      perspectives,
      questions: [],
      timeline: [],
    };
  }

  const r = issue.reading;
  r.frame = r.frame || {
    title: issue.title || "",
    question: issue.brief || "",
    notes: issue.seedNotes || "",
    helper: "Keep what a source says separate from your proposed explanation.",
  };
  r.evidence = Array.isArray(r.evidence) ? r.evidence : [];
  r.perspectives = Array.isArray(r.perspectives) ? r.perspectives : [];
  r.questions = Array.isArray(r.questions) ? r.questions : [];
  r.timeline = Array.isArray(r.timeline) ? r.timeline : [];

  for (let i = 0; i < r.evidence.length; i++) {
    const item = r.evidence[i];
    if (!item.tag) item.tag = `E${String(i + 1).padStart(2, "0")}`;
    if (!item.id) item.id = `ev_${String(item.tag).toLowerCase()}`;
  }
  for (let i = 0; i < r.perspectives.length; i++) {
    const item = r.perspectives[i];
    if (!item.tag) item.tag = `P${String(i + 1).padStart(2, "0")}`;
    if (!item.id) item.id = `persp_${String(item.tag).toLowerCase()}`;
  }
  for (let i = 0; i < r.questions.length; i++) {
    const item = r.questions[i];
    if (!item.tag) item.tag = `Q${String(i + 1).padStart(2, "0")}`;
    if (!item.id) item.id = `q_${String(item.tag).toLowerCase()}`;
  }
  for (let i = 0; i < r.timeline.length; i++) {
    const item = r.timeline[i];
    if (!item.tag) item.tag = `T${String(i + 1).padStart(2, "0")}`;
    if (!item.id) item.id = `tl_${String(item.tag).toLowerCase()}`;
  }
  return r;
}

function syncEvidenceClaimNode(issue, record) {
  issue.entities = issue.entities || [];
  const label = `${record.tag}: ${record.claim}`.slice(0, 200);
  const existing = record.claimId
    ? issue.entities.find((e) => e.id === record.claimId)
    : null;
  if (existing) {
    existing.label = label;
    existing.notes = record.notes || "";
    existing.source = record.source || "";
    existing.status = record.status || "Unverified";
    existing.passage = record.passage || "";
    existing.evidence_tag = record.tag;
    return existing;
  }
  if (issue.entities.length >= MAX_ENTITIES_FOR_SYNC) return null;
  const node = {
    id: `claim_${randomUUID().slice(0, 8)}`,
    kind: "entity",
    type: "Claim",
    label,
    notes: record.notes || "",
    source: record.source || "",
    status: record.status || "Unverified",
    passage: record.passage || "",
    evidence_tag: record.tag,
    is_synthetic: Boolean(issue.is_synthetic),
  };
  issue.entities.push(node);
  record.claimId = node.id;
  return node;
}

function syncPerspectiveClaimNode(issue, record) {
  issue.entities = issue.entities || [];
  const label = `${record.tag} (${record.lens || "Other"}): ${record.title}`.slice(0, 200);
  const existing = record.claimId
    ? issue.entities.find((e) => e.id === record.claimId)
    : null;
  if (existing) {
    existing.label = label;
    existing.notes = record.mechanism || "";
    existing.lens = record.lens || "Other";
    existing.mechanism = record.mechanism || "";
    existing.assumptions = record.assumptions || "";
    existing.against = record.against || "";
    existing.change = record.change || "";
    existing.evidenceTags = record.evidenceTags || [];
    existing.perspective_tag = record.tag;
    existing.reading_role = "perspective";
    return existing;
  }
  if (issue.entities.length >= MAX_ENTITIES_FOR_SYNC) return null;
  const node = {
    id: `claim_${randomUUID().slice(0, 8)}`,
    kind: "entity",
    type: "Claim",
    reading_role: "perspective",
    perspective_tag: record.tag,
    label,
    notes: record.mechanism || "",
    lens: record.lens || "Other",
    mechanism: record.mechanism || "",
    assumptions: record.assumptions || "",
    against: record.against || "",
    change: record.change || "",
    evidenceTags: record.evidenceTags || [],
    is_synthetic: Boolean(issue.is_synthetic),
  };
  issue.entities.push(node);
  record.claimId = node.id;
  return node;
}

function removeMappedNode(issue, claimId) {
  if (!claimId) return;
  issue.entities = (issue.entities || []).filter((e) => e.id !== claimId);
  issue.relations = (issue.relations || []).filter(
    (r) => r.from !== claimId && r.to !== claimId
  );
}

function findIndexById(list, recordId) {
  const id = String(recordId || "").trim();
  if (!id || id.length > 80) return -1;
  return (list || []).findIndex((item) => item.id === id || item.tag === id);
}

export function addReadingRecord(issue, kind, body) {
  const reading = ensureReading(issue);
  const now = new Date().toISOString();

  if (kind === "evidence") {
    if (reading.evidence.length >= MAX_EVIDENCE) {
      throw badRequest(`Evidence limit (${MAX_EVIDENCE}) reached`);
    }
    const claim = cleanText(body?.claim, 4000);
    if (!claim) throw badRequest("Claim / observation is required.");
    const status = EVIDENCE_STATUSES.includes(body?.status)
      ? body.status
      : "Unverified";
    const record = {
      id: `ev_${randomUUID().slice(0, 8)}`,
      tag: nextTag(reading.evidence, "E"),
      claim,
      passage: cleanText(body?.passage, 8000),
      source: cleanText(body?.source, 500),
      url: sanitizeUrl(body?.url),
      eventDate: cleanText(body?.eventDate, 64),
      publicationDate: cleanText(body?.publicationDate, 64),
      status,
      notes: cleanText(body?.notes, 4000),
      createdAt: now,
      updatedAt: now,
    };
    syncEvidenceClaimNode(issue, record);
    reading.evidence.push(record);
    return record;
  }

  if (kind === "perspectives") {
    if (reading.perspectives.length >= MAX_PERSPECTIVES) {
      throw badRequest(`Perspective limit (${MAX_PERSPECTIVES}) reached`);
    }
    const title = cleanText(body?.title, 1000);
    if (!title) throw badRequest("Proposed explanation / title is required.");
    const lensRaw = cleanText(body?.lens, 120);
    const lens = lensRaw || "Other";
    const record = {
      id: `persp_${randomUUID().slice(0, 8)}`,
      tag: nextTag(reading.perspectives, "P"),
      title,
      lens,
      mechanism: cleanText(body?.mechanism, 4000),
      assumptions: cleanText(body?.assumptions, 4000),
      against: cleanText(body?.against, 4000),
      change: cleanText(body?.change, 4000),
      evidenceTags: cleanStringArray(body?.evidenceTags, { maxItems: 30, maxLen: 24 }),
      createdAt: now,
      updatedAt: now,
    };
    syncPerspectiveClaimNode(issue, record);
    reading.perspectives.push(record);
    return record;
  }

  if (kind === "questions") {
    if (reading.questions.length >= MAX_QUESTIONS) {
      throw badRequest(`Question limit (${MAX_QUESTIONS}) reached`);
    }
    const question = cleanText(body?.question, 2000);
    if (!question) throw badRequest("Question text is required.");
    const priority = QUESTION_PRIORITIES.includes(body?.priority)
      ? body.priority
      : "Medium";
    const status = QUESTION_STATUSES.includes(body?.status)
      ? body.status
      : "Open";
    const record = {
      id: `q_${randomUUID().slice(0, 8)}`,
      tag: nextTag(reading.questions, "Q"),
      question,
      why: cleanText(body?.why, 4000),
      next: cleanText(body?.next, 4000),
      priority,
      status,
      answer: cleanText(body?.answer, 4000),
      frames: cleanStringArray(body?.frames, { allowed: VIEW_FRAMES, maxItems: 10, maxLen: 40 }),
      createdAt: now,
      updatedAt: now,
    };
    reading.questions.push(record);
    return record;
  }

  if (kind === "timeline") {
    if (reading.timeline.length >= MAX_TIMELINE) {
      throw badRequest(`Timeline limit (${MAX_TIMELINE}) reached`);
    }
    const title = cleanText(body?.title, 400);
    if (!title) throw badRequest("Timeline event title is required.");
    const date = cleanText(body?.date, 64);
    if (!date) throw badRequest("Date (e.g. 2026-11-19) is required.");
    const phase = TIMELINE_PHASES.includes(body?.phase) ? body.phase : "Core event";
    const track = TIMELINE_TRACKS.includes(body?.track) ? body.track : "Nvidia / Jensen";
    const status = EVIDENCE_STATUSES.includes(body?.status) ? body.status : "Unverified";
    const record = {
      id: `tl_${randomUUID().slice(0, 8)}`,
      tag: nextTag(reading.timeline, "T"),
      date,
      phase,
      track,
      title,
      summary: cleanText(body?.summary, 4000),
      status,
      source: cleanText(body?.source, 500),
      url: sanitizeUrl(body?.url),
      evidenceTags: cleanStringArray(body?.evidenceTags, { maxItems: 30, maxLen: 24 }),
      marketNote: cleanText(body?.marketNote, 1000),
      epistemicNote: cleanText(body?.epistemicNote, 2000),
      createdAt: now,
      updatedAt: now,
    };
    reading.timeline.push(record);
    return record;
  }

  throw badRequest("kind must be evidence, perspectives, questions, or timeline");
}

export function updateReadingRecord(issue, kind, recordId, body) {
  const reading = ensureReading(issue);
  const now = new Date().toISOString();

  if (kind === "evidence") {
    const idx = findIndexById(reading.evidence, recordId);
    if (idx === -1) return null;
    const prev = reading.evidence[idx];
    const claim = body?.claim !== undefined ? cleanText(body.claim, 4000) : prev.claim;
    if (!claim) throw badRequest("Claim / observation is required.");
    const status =
      body?.status !== undefined
        ? EVIDENCE_STATUSES.includes(body.status)
          ? body.status
          : prev.status || "Unverified"
        : prev.status || "Unverified";
    const updated = {
      ...prev,
      claim,
      passage: body?.passage !== undefined ? cleanText(body.passage, 8000) : prev.passage || "",
      source: body?.source !== undefined ? cleanText(body.source, 500) : prev.source || "",
      url: body?.url !== undefined ? sanitizeUrl(body.url) : prev.url || "",
      eventDate: body?.eventDate !== undefined ? cleanText(body.eventDate, 64) : prev.eventDate || "",
      publicationDate:
        body?.publicationDate !== undefined
          ? cleanText(body.publicationDate, 64)
          : prev.publicationDate || "",
      status,
      notes: body?.notes !== undefined ? cleanText(body.notes, 4000) : prev.notes || "",
      updatedAt: now,
    };
    syncEvidenceClaimNode(issue, updated);
    reading.evidence[idx] = updated;
    return updated;
  }

  if (kind === "perspectives") {
    const idx = findIndexById(reading.perspectives, recordId);
    if (idx === -1) return null;
    const prev = reading.perspectives[idx];
    const title = body?.title !== undefined ? cleanText(body.title, 1000) : prev.title;
    if (!title) throw badRequest("Proposed explanation / title is required.");
    const updated = {
      ...prev,
      title,
      lens: body?.lens !== undefined ? cleanText(body.lens, 120) || "Other" : prev.lens || "Other",
      mechanism: body?.mechanism !== undefined ? cleanText(body.mechanism, 4000) : prev.mechanism || "",
      assumptions:
        body?.assumptions !== undefined ? cleanText(body.assumptions, 4000) : prev.assumptions || "",
      against: body?.against !== undefined ? cleanText(body.against, 4000) : prev.against || "",
      change: body?.change !== undefined ? cleanText(body.change, 4000) : prev.change || "",
      evidenceTags:
        body?.evidenceTags !== undefined
          ? cleanStringArray(body.evidenceTags, { maxItems: 30, maxLen: 24 })
          : prev.evidenceTags || [],
      updatedAt: now,
    };
    syncPerspectiveClaimNode(issue, updated);
    reading.perspectives[idx] = updated;
    return updated;
  }

  if (kind === "questions") {
    const idx = findIndexById(reading.questions, recordId);
    if (idx === -1) return null;
    const prev = reading.questions[idx];
    const question = body?.question !== undefined ? cleanText(body.question, 2000) : prev.question;
    if (!question) throw badRequest("Question text is required.");
    const priority =
      body?.priority !== undefined && QUESTION_PRIORITIES.includes(body.priority)
        ? body.priority
        : prev.priority || "Medium";
    const status =
      body?.status !== undefined && QUESTION_STATUSES.includes(body.status)
        ? body.status
        : prev.status || "Open";
    const updated = {
      ...prev,
      question,
      why: body?.why !== undefined ? cleanText(body.why, 4000) : prev.why || "",
      next: body?.next !== undefined ? cleanText(body.next, 4000) : prev.next || "",
      priority,
      status,
      answer: body?.answer !== undefined ? cleanText(body.answer, 4000) : prev.answer || "",
      frames:
        body?.frames !== undefined
          ? cleanStringArray(body.frames, { allowed: VIEW_FRAMES, maxItems: 10, maxLen: 40 })
          : prev.frames || [],
      updatedAt: now,
    };
    reading.questions[idx] = updated;
    return updated;
  }

  if (kind === "timeline") {
    const idx = findIndexById(reading.timeline, recordId);
    if (idx === -1) return null;
    const prev = reading.timeline[idx];
    const title = body?.title !== undefined ? cleanText(body.title, 400) : prev.title;
    if (!title) throw badRequest("Timeline event title is required.");
    const date = body?.date !== undefined ? cleanText(body.date, 64) : prev.date;
    if (!date) throw badRequest("Date is required.");
    const phase =
      body?.phase !== undefined && TIMELINE_PHASES.includes(body.phase)
        ? body.phase
        : prev.phase || "Core event";
    const track =
      body?.track !== undefined && TIMELINE_TRACKS.includes(body.track)
        ? body.track
        : prev.track || "Nvidia / Jensen";
    const status =
      body?.status !== undefined && EVIDENCE_STATUSES.includes(body.status)
        ? body.status
        : prev.status || "Unverified";
    const updated = {
      ...prev,
      date,
      phase,
      track,
      title,
      summary: body?.summary !== undefined ? cleanText(body.summary, 4000) : prev.summary || "",
      status,
      source: body?.source !== undefined ? cleanText(body.source, 500) : prev.source || "",
      url: body?.url !== undefined ? sanitizeUrl(body.url) : prev.url || "",
      evidenceTags:
        body?.evidenceTags !== undefined
          ? cleanStringArray(body.evidenceTags, { maxItems: 30, maxLen: 24 })
          : prev.evidenceTags || [],
      marketNote:
        body?.marketNote !== undefined ? cleanText(body.marketNote, 1000) : prev.marketNote || "",
      epistemicNote:
        body?.epistemicNote !== undefined
          ? cleanText(body.epistemicNote, 2000)
          : prev.epistemicNote || "",
      updatedAt: now,
    };
    reading.timeline[idx] = updated;
    return updated;
  }

  throw badRequest("kind must be evidence, perspectives, questions, or timeline");
}

export function deleteReadingRecord(issue, kind, recordId) {
  const reading = ensureReading(issue);
  if (!["evidence", "perspectives", "questions", "timeline"].includes(kind)) {
    throw badRequest("kind must be evidence, perspectives, questions, or timeline");
  }
  const list = reading[kind];
  const idx = findIndexById(list, recordId);
  if (idx === -1) return null;
  const [removed] = list.splice(idx, 1);
  if ((kind === "evidence" || kind === "perspectives") && removed?.claimId) {
    removeMappedNode(issue, removed.claimId);
  }
  return removed;
}
