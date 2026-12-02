#!/usr/bin/env node
/**
 * Prove /api returns JSON (not HTML) and Jensen fixture loads.
 * Exit 1 on any failure — run against a live local server.
 */
const base = process.env.SMOKE_BASE || "http://127.0.0.1:8787";

async function check(label, path, { method = "GET", body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body,
  });
  const ct = res.headers.get("content-type") || "";
  const text = await res.text();
  const isHtml = /text\/html/i.test(ct) || /^\s*</.test(text);
  if (isHtml) {
    throw new Error(`${label}: got HTML instead of JSON (HTTP ${res.status})`);
  }
  if (res.status === 405) {
    throw new Error(`${label}: HTTP 405 Method Not Allowed`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${label}: non-JSON body (HTTP ${res.status})`);
  }
  if (!res.ok) {
    throw new Error(`${label}: HTTP ${res.status} ${data.error || text.slice(0, 120)}`);
  }
  return data;
}

const root = await fetch(`${base}/`);
const rootText = await root.text();
const rootType = root.headers.get("content-type") || "";
if (!root.ok || !/text\/html/i.test(rootType) || !/Unique Perspective/i.test(rootText)) {
  throw new Error(`GET / must return Unique Perspective HTML (got ${root.status} ${rootType})`);
}
if (/application\/json/i.test(rootType)) {
  throw new Error("GET / returned JSON — root page missing");
}

const healthz = await check("healthz", "/api/healthz");
if (!healthz.ok) throw new Error("healthz not ok");

const meta = await check("meta", "/api/meta");
if (!meta.entityTypes?.length) throw new Error("meta missing entityTypes");

const ws = await check("workspace", "/api/workspace");
if (!ws.activeIssueId) throw new Error("workspace missing activeIssueId");

const issue = await check("issue", `/api/issue/${ws.activeIssueId}`);
const title = issue.issue?.title || "";
if (!/Jensen|Nvidia|GPU/i.test(title)) {
  throw new Error(`active issue is not Jensen case: ${title}`);
}
const ents = issue.issue?.entities?.length || 0;
if (ents < 5) throw new Error(`expected ontology entities, got ${ents}`);

const loaded = await check("fixture/codex", "/api/fixture/codex", {
  method: "POST",
  body: JSON.stringify({ mode: "alongside" }),
});
if (!loaded.issue?.entities?.length) throw new Error("fixture reload returned empty issue");

// Pollution probe — must 400/404 JSON, never mutate Object.prototype
const probe = await fetch(`${base}/api/issue/__proto__`, { method: "GET" });
const probeText = await probe.text();
if (/text\/html/i.test(probe.headers.get("content-type") || "") || /^\s*</.test(probeText)) {
  throw new Error("pollution probe returned HTML");
}
if (probe.status === 200) throw new Error("pollution probe must not return 200");

console.log(
  JSON.stringify(
    {
      ok: true,
      base,
      runtime: healthz.runtime,
      llmMode: meta.llmMode,
      active: title,
      entities: ents,
      fixtureEntities: loaded.issue.entities.length,
    },
    null,
    2
  )
);
