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
if ("store" in healthz || "llmMode" in healthz || "runtime" in healthz || "product" in healthz) {
  throw new Error("healthz must not expose runtime metadata");
}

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

// Verify populated Jensen evidence ledger (E01–E17) and verbatim URLs
const evList = loaded.issue?.reading?.evidence || [];
if (evList.length < 17) {
  throw new Error(`expected at least 17 evidence records (E01–E17), got ${evList.length}`);
}
const e01 = evList.find((e) => e.tag === "E01");
if (!e01?.passage || e01.status !== "Unverified") {
  throw new Error("E01 must have populated passage and remain Unverified");
}
const allUrls = new Set(
  evList.flatMap((e) => [
    e.url,
    ...(Array.isArray(e.additionalUrls) ? e.additionalUrls.map((u) => u?.url || u) : []),
  ])
);
const requiredUrls = [
  "https://investor.nvidia.com/news/press-release-details/2026/NVIDIA-Announces-CEO-Transition/default.aspx",
  "https://www.mha.gov.sg/media-room/newsroom/singapore-investigations-into-alice-huang-huang-le-and-megaspeed-international-pte-ltd/",
  "https://techcrunch.com/2026/11/26/is-alice-huang-a-spy-or-not/",
  "https://conflictsforum.substack.com/p/the-geopolitics-flowing-from-the",
  "https://leonliao.substack.com/p/who-is-going-after-jensen-huang-the",
  "https://bengoertzel.substack.com/p/who-brought-down-jensen-huang",
  "https://helenraleigh.substack.com/p/three-key-questions-about-the-jensen",
  "https://thezvi.substack.com/p/nvidia-ceo-jensen-huang-had-an-affair",
  "https://howardschinaexplainer.substack.com/p/sex-spies-and-nvidia-what-chinas",
  "https://x.com/travisk/status/2119869150143091175",
  "https://x.com/ns123abc/status/2121113137394917411",
  "https://x.com/MF_Camillus/status/2122976807594926209",
  "https://x.com/MF_Camillus/status/2122976262834590005",
  "https://x.com/QualCompounders/status/2121647628651831690",
  "https://x.com/KimChiSpicey/status/2122687623772922272",
  "https://x.com/KimChiSpicey/status/2125487415959929300",
  "https://x.com/grok/status/2118661094185087109",
  "https://x.com/grok/status/2119290767592026121",
];
for (const u of requiredUrls) {
  if (!allUrls.has(u)) throw new Error(`missing required verbatim URL in evidence ledger: ${u}`);
}

const tlList = loaded.issue?.reading?.timeline || [];
if (tlList.length < 24) {
  throw new Error(`expected at least 24 timeline records (T01–T24), got ${tlList.length}`);
}
const t09 = tlList.find((t) => t.tag === "T09");
if (!t09?.title || t09.phase !== "Precursors" || !/S-1|SEC/i.test(t09.title)) {
  throw new Error("T09 Anthropic S-1 precursor must be present");
}
const market = loaded.issue?.reading?.marketSeries;
if (!market?.nvda?.length || !market?.ant?.length) {
  throw new Error("reading.marketSeries must include nvda and ant daily closes");
}
if (!meta.timelinePhases?.length || !meta.timelineTracks?.length) {
  throw new Error("/api/meta must expose timelinePhases and timelineTracks");
}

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

const addedTl = await check("add timeline", `/api/issue/${activeId}/reading/timeline`, {
  method: "POST",
  body: JSON.stringify({
    date: "2026-11-21",
    phase: "Aftermath",
    track: "Market & Price",
    title: "Smoke test timeline marker",
    summary: "Synthetic smoke entry; not a verified market fact.",
    status: "Unverified",
    source: "smoke.mjs",
    marketNote: "Deleted after smoke.",
    epistemicNote: "Test-only record.",
  }),
});
const editedTl = await check(
  "edit timeline",
  `/api/issue/${activeId}/reading/timeline/${addedTl.record.id}`,
  {
    method: "PATCH",
    body: JSON.stringify({ status: "Secondary", marketNote: "Updated by smoke." }),
  }
);
if (editedTl.record?.status !== "Secondary") {
  throw new Error("edit timeline did not update status");
}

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
await check("delete timeline", `/api/issue/${activeId}/reading/timeline/${addedTl.record.id}`, {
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

process.env.VERCEL = "1";
delete process.env.CURSOR_APP_ID;
const { dispatchApi } = await import("../server/dispatch.js");
async function guest(label, path, { method = "GET", body } = {}) {
  const res = await dispatchApi(
    new Request(`http://guest.local${path}`, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body,
    })
  );
  const data = await res.json();
  return { status: res.status, data, label };
}
const gHealth = await guest("guest healthz", "/api/healthz");
if (gHealth.status !== 200 || gHealth.data.ok !== true || gHealth.data.store || gHealth.data.llmMode) {
  throw new Error("guest healthz leaked metadata or failed");
}
const gWs = await guest("guest workspace", "/api/workspace");
if (!gWs.data.readOnly || !gWs.data.activeIssueId || gWs.data.store) {
  throw new Error("guest workspace must be read-only without a store payload");
}
const gIssue = await guest("guest issue", `/api/issue/${gWs.data.activeIssueId}`);
if (gIssue.status !== 200 || !/Jensen|Nvidia/i.test(gIssue.data.issue?.title || "")) {
  throw new Error("guest issue is not the seeded Jensen case");
}
if ((gIssue.data.issue?.reading?.timeline || []).length < 24) {
  throw new Error("guest case missing timeline");
}
const gAgain = await guest("guest issue stable", `/api/issue/${gWs.data.activeIssueId}`);
if (gAgain.data.issue?.id !== gIssue.data.issue.id) {
  throw new Error("guest case id changed between reads");
}
const gPost = await guest("guest mutate", "/api/issue", {
  method: "POST",
  body: JSON.stringify({ title: "nope", brief: "nope" }),
});
if (gPost.status !== 401) throw new Error(`guest create must be 401, got ${gPost.status}`);
const gLlm = await guest("guest llm", `/api/issue/${gWs.data.activeIssueId}/intelligence/views`, {
  method: "POST",
  body: "{}",
});
if (gLlm.status !== 401) throw new Error(`guest model call must be 401, got ${gLlm.status}`);
const gAfter = await guest("guest issue unchanged", `/api/issue/${gWs.data.activeIssueId}`);
if (JSON.stringify(gAfter.data.issue) !== JSON.stringify(gIssue.data.issue)) {
  throw new Error("guest mutation changed the seeded case");
}

console.log(
  JSON.stringify(
    {
      ok: true,
      base,
      healthz: "ok",
      llmMode: meta.llmMode,
      active: title,
      entities: ents,
      fixtureEntities: loaded.issue.entities.length,
      timelineRecords: tlList.length,
      marketNvdaPoints: market.nvda.length,
      marketAntPoints: market.ant.length,
    },
    null,
    2
  )
);
