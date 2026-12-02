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

// Reading ledger CRUD smoke (Evidence + Perspectives + Questions + unsafe URL block)
const activeId = loaded.issue.id;
const addedEv = await check("add evidence", `/api/issue/${activeId}/reading/evidence`, {
  method: "POST",
  body: JSON.stringify({
    claim: "Smoke test primary filing claim",
    passage: "Excerpt from filing §3.",
    source: "SEC 10-K",
    url: "https://example.com/filing",
    eventDate: "2025-04-17",
    publicationDate: "2025-04-18",
    status: "Primary",
    notes: "Smoke verification note.",
  }),
});
if (!addedEv.record?.id || !addedEv.record?.claimId) {
  throw new Error("add evidence did not return record id and synced claimId");
}
const editedEv = await check(
  "edit evidence",
  `/api/issue/${activeId}/reading/evidence/${addedEv.record.id}`,
  {
    method: "PATCH",
    body: JSON.stringify({ status: "Corroborated", notes: "Updated by smoke test." }),
  }
);
if (editedEv.record?.status !== "Corroborated") {
  throw new Error("edit evidence did not update status");
}

// Reject unsafe javascript: URL scheme
const badUrl = await fetch(`${base}/api/issue/${activeId}/reading/evidence`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ claim: "Bad url test", url: "javascript:alert(1)" }),
});
if (badUrl.status !== 400) {
  throw new Error(`expected 400 for javascript: url, got ${badUrl.status}`);
}

const addedPersp = await check("add perspective", `/api/issue/${activeId}/reading/perspectives`, {
  method: "POST",
  body: JSON.stringify({
    title: "Smoke test alternative lens",
    lens: "Commercial incentives",
    mechanism: "Competitive positioning.",
    evidenceTags: [addedEv.record.tag],
  }),
});
const addedQ = await check("add question", `/api/issue/${activeId}/reading/questions`, {
  method: "POST",
  body: JSON.stringify({
    question: "What primary record distinguishes these?",
    priority: "High",
    status: "Open",
    frames: ["Counterfactual", "Timeline"],
  }),
});

// Clean up smoke records
await check("delete evidence", `/api/issue/${activeId}/reading/evidence/${addedEv.record.id}`, {
  method: "DELETE",
  body: "{}",
});
await check("delete perspective", `/api/issue/${activeId}/reading/perspectives/${addedPersp.record.id}`, {
  method: "DELETE",
  body: "{}",
});
await check("delete question", `/api/issue/${activeId}/reading/questions/${addedQ.record.id}`, {
  method: "DELETE",
  body: "{}",
});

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
