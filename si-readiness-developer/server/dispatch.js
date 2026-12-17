import { requireIdentity } from "../cursor/identity.js";
import { readPriorCritique, runCoach, takeCoachBudget } from "./coach.js";

const MAX_BODY_BYTES = 24_000;
const MODULES = new Set(["frame", "grammar", "logic", "rhetoric", "audit"]);

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function crossSiteBlocked(request) {
  const site = (request.headers.get("sec-fetch-site") || "").toLowerCase();
  if (site === "same-origin" || site === "none") return false;
  if (site) return true;
  const origin = request.headers.get("origin");
  return !origin || origin === "null";
}

async function readJson(request) {
  const ct = (request.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("application/json")) {
    return { error: json(415, { error: "Content-Type must be application/json." }) };
  }
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
    return { error: json(413, { error: "Request is too large." }) };
  }
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return { error: json(400, { error: "Expected a JSON object." }) };
    }
    return { body };
  } catch {
    return { error: json(400, { error: "Invalid JSON." }) };
  }
}

export function jsonError(err) {
  const raw = err instanceof Error ? err.message : "";
  const hidden = /bearer\s+\S|sk-|api[_-]?key/i.test(raw);
  const message = hidden ? "The check failed before a result was ready." : (raw || "The check failed before a result was ready.").slice(0, 300);
  return json(500, { error: message });
}

export async function dispatchApi(request) {
  const path = new URL(request.url).pathname;
  const method = request.method;
  if (method === "GET" && path === "/api/health") return json(200, { ok: true });
  if (!(method === "POST" && path === "/api/coach")) return json(404, { error: "Not found" });
  if (crossSiteBlocked(request)) return json(403, { error: "Cross-site request refused." });

  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  if (identity.kind !== "person") return json(403, { error: "Coach notes require a signed-in person." });

  const parsed = await readJson(request);
  if (parsed.error) return parsed.error;

  const moduleId = typeof parsed.body.module === "string" ? parsed.body.module : "";
  const caseId = typeof parsed.body.caseId === "string" ? parsed.body.caseId : "";
  if (!MODULES.has(moduleId)) return json(400, { error: "Choose a module before asking the coach." });

  const attempt = typeof parsed.body.attempt === "string" ? parsed.body.attempt.trim() : "";
  if (!attempt) return json(400, { error: "Write an attempt before the check." });
  if (attempt.length > 6000) return json(400, { error: "Attempt is too long." });
  if (!takeCoachBudget(identity.sub || "person")) return json(429, { error: "Coach note limit reached. Try again later." });

  const flagged = Array.isArray(parsed.body.flagged)
    ? parsed.body.flagged.filter((item) => Number.isInteger(item) && item >= 0 && item < 40).slice(0, 20)
    : [];
  if (moduleId === "audit" && flagged.length === 0) {
    return json(400, { error: "Red-line at least one sentence before the check." });
  }

  const priorMisses = Number.isInteger(parsed.body.priorMisses) ? parsed.body.priorMisses : 0;
  const priorCritique = readPriorCritique(parsed.body.priorCritique);
  const result = await runCoach({ moduleId, caseId, attempt, priorMisses, priorCritique });
  return json(200, { ...result, rewrite: "" });
}
