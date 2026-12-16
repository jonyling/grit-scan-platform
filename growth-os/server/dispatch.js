import { requireIdentity } from "../cursor/identity.js";
import { activityPack, runCoach, takeCoachBudget } from "./coach.js";
import { publicCases } from "./cases.js";

const MAX_BODY_BYTES = 24_000;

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

/**
 * Allow same-origin and non-browser (Sec-Fetch-Site: none) writes.
 * When that header is absent, require an Origin that is not null.
 * Do not compare Origin with Host: the published host rewrites those.
 */
function crossSiteBlocked(request) {
  const site = (request.headers.get("sec-fetch-site") || "").toLowerCase();
  if (site === "same-origin" || site === "none") return false;
  if (site) return true;
  const origin = request.headers.get("origin");
  return !origin || origin === "null";
}

function normalizeChecks(value) {
  if (!Array.isArray(value)) return [false, false, false];
  const flags = value.slice(0, 8).map((item) => item === true);
  return flags.length ? flags : [false, false, false];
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

export async function dispatchApi(request) {
  const path = new URL(request.url).pathname;
  const method = request.method;

  if (method === "GET" && path === "/api/health") {
    return json(200, { ok: true });
  }

  if (method === "GET" && path === "/api/cases") {
    return json(200, { cases: publicCases() });
  }

  if (!(method === "POST" && path === "/api/coach")) {
    return json(404, { error: "Not found" });
  }

  if (crossSiteBlocked(request)) {
    return json(403, { error: "Cross-site request refused." });
  }

  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  if (identity.kind !== "person") {
    return json(403, { error: "Coach notes require a signed-in person." });
  }

  const parsed = await readJson(request);
  if (parsed.error) return parsed.error;

  const activity = parsed.body.activity;
  const caseId = typeof parsed.body.caseId === "string" ? parsed.body.caseId : "workshop";
  const focus = {
    goal: typeof parsed.body.goal === "string" ? parsed.body.goal : "",
    interest: typeof parsed.body.interest === "string" ? parsed.body.interest : "",
    reflection: typeof parsed.body.reflection === "string" ? parsed.body.reflection : "",
  };
  const pack = activityPack(activity, caseId, focus);
  if (!pack) return json(400, { error: "Save an objective before asking the coach." });

  const attempt = typeof parsed.body.attempt === "string" ? parsed.body.attempt.trim() : "";
  if (attempt.length < 30) {
    return json(400, { error: "Write at least 30 characters. Then check this attempt." });
  }
  if (attempt.length > 6000) return json(400, { error: "Attempt is too long." });

  if (!takeCoachBudget(identity.sub || "person")) {
    return json(429, { error: "Coach note limit reached. Try again later." });
  }

  const priorMisses = Number.isInteger(parsed.body.priorMisses) ? parsed.body.priorMisses : 0;
  const practiceCase = typeof parsed.body.practiceCase === "string" ? parsed.body.practiceCase : "grit";
  const result = await runCoach({
    activity,
    caseId,
    focus,
    attempt,
    checks: normalizeChecks(parsed.body.checks),
    priorMisses,
    practiceCase,
  });
  return json(200, result);
}
