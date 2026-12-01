const state = {
  meta: null,
  workspace: null,
  issue: null,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    el.hidden = true;
  }, 4200);
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function setLlmPill(mode) {
  const pill = $("#llm-pill");
  if (mode === "live") {
    pill.textContent = "Live · OPENAI";
    pill.className = "pill live";
  } else {
    pill.textContent = "SAMPLE / offline mode";
    pill.className = "pill sample";
  }
}

const SAFE_GRADES = new Set(["A", "B", "C", "P", "X"]);

function gradeChip(g) {
  const grade = SAFE_GRADES.has(g) ? g : "P";
  return `<span class="grade ${grade}">${grade}</span>`;
}

function renderIssueList() {
  const ul = $("#issue-list");
  ul.innerHTML = "";
  for (const item of state.workspace?.issues || []) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = item.id === state.issue?.id ? "active" : "";
    btn.innerHTML = `${escapeHtml(item.title)}${
      item.is_synthetic ? '<span class="flag">Synthetic / hypothetical</span>' : ""
    }`;
    btn.onclick = () => selectIssue(item.id);
    li.append(btn);
    ul.append(li);
  }
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderIssue() {
  const issue = state.issue;
  if (!issue) return;

  $("#issue-title").textContent = issue.title;
  $("#issue-brief").textContent = issue.brief;
  const flag = $("#issue-synth-flag");
  if (issue.is_synthetic) {
    flag.textContent = "SYNTHETIC / HYPOTHETICAL · teaching fixture";
    flag.style.color = "var(--brass)";
  } else {
    flag.textContent = issue.graph_frozen ? "Graph frozen for composition" : "Live workspace";
    flag.style.color = "";
  }

  $("#btn-freeze").textContent = issue.graph_frozen ? "Unfreeze graph" : "Freeze graph";

  $("#count-entities").textContent = `(${issue.entities?.length || 0})`;
  $("#count-events").textContent = `(${issue.events?.length || 0})`;
  $("#count-relations").textContent = `(${issue.relations?.length || 0})`;

  $("#entities").innerHTML = (issue.entities || [])
    .map(
      (n) => `<div class="node">
      <div class="type">${escapeHtml(n.type)} · ${escapeHtml(n.id)}</div>
      <div class="label">${escapeHtml(n.label)}</div>
      <div class="meta">${escapeHtml(n.notes || "")}</div>
    </div>`
    )
    .join("");

  $("#events").innerHTML = (issue.events || [])
    .map(
      (n) => `<div class="node">
      <div class="type">${escapeHtml(n.type)} · ${escapeHtml(n.id)}${n.date ? " · " + escapeHtml(n.date) : ""}</div>
      <div class="label">${escapeHtml(n.label)}</div>
      <div class="meta">${escapeHtml(n.notes || "")}</div>
    </div>`
    )
    .join("");

  $("#relations").innerHTML = (issue.relations || [])
    .map(
      (r) => `<div class="rel">
      <div class="type">${gradeChip(r.grade)}${escapeHtml(r.type)} · ${escapeHtml(r.id)}</div>
      <div class="label">${escapeHtml(r.from)} → ${escapeHtml(r.to)}</div>
      <div class="meta">${escapeHtml(r.evidence || "")}${
        r.humanUpgradedBy
          ? ` · upgraded by ${escapeHtml(r.humanUpgradedBy)} from ${escapeHtml(r.previousType)}`
          : ""
      }</div>
    </div>`
    )
    .join("");

  renderViews(issue.views || {});
  renderProposals(issue.proposals || []);
  renderDrafts(issue.drafts || []);
  renderPackages(issue.reviewPackages || []);
  renderIssueList();
}

function renderViews(views) {
  const frames = state.meta?.viewFrames || Object.keys(views);
  const host = $("#views");
  if (!frames.length || !Object.keys(views).length) {
    host.innerHTML =
      '<p class="muted">Run multi-view to generate parallel Socratic frames over the current graph.</p>';
    return;
  }
  host.innerHTML = frames
    .map((frame) => {
      const v = views[frame] || { questions: [], gaps: [], expansions: [] };
      return `<div class="view-frame">
        <h4>${escapeHtml(frame)}</h4>
        <div class="gap-label">Questions</div>
        <ul>${(v.questions || []).map((q) => `<li>${escapeHtml(q)}</li>`).join("") || "<li>—</li>"}</ul>
        <div class="gap-label">Gaps</div>
        <ul>${(v.gaps || []).map((q) => `<li>${escapeHtml(q)}</li>`).join("") || "<li>—</li>"}</ul>
      </div>`;
    })
    .join("");
}

function renderProposals(proposals) {
  const host = $("#proposals");
  const open = proposals.filter((p) => p.status === "proposed");
  if (!open.length) {
    host.innerHTML = "";
    return;
  }
  host.innerHTML =
    `<h4 style="font-family:var(--font-display);margin:0 0 .5rem">Open proposals (grade P)</h4>` +
    open
      .map(
        (p) => `<div class="proposal">
        <div>
          <strong>${gradeChip("P")}${escapeHtml(p.kind)} · ${escapeHtml(p.type || "")}</strong>
          <p>${escapeHtml(p.rationale || p.label || "")}</p>
        </div>
        <button type="button" class="btn tiny" data-accept="${escapeHtml(p.id)}">Accept into graph</button>
      </div>`
      )
      .join("");
  host.querySelectorAll("[data-accept]").forEach((btn) => {
    btn.onclick = () => acceptProposal(btn.getAttribute("data-accept"));
  });
}

function renderDrafts(drafts) {
  const host = $("#drafts");
  if (!drafts.length) {
    host.innerHTML = '<p class="muted" style="margin-top:1rem">No drafts yet.</p>';
    return;
  }
  host.innerHTML = drafts
    .slice()
    .reverse()
    .map((d) => {
      const paras = (d.paragraphs || [])
        .map(
          (p) => `<div class="draft-para">
          <div>${escapeHtml(p.text)}</div>
          <div class="cites">Citations: ${(p.citations || []).map(escapeHtml).join(", ") || "—"}
          · grades ${(p.grades || []).map((g) => gradeChip(g)).join(" ")}</div>
        </div>`
        )
        .join("");
      return `<div class="draft">
        <h4>${escapeHtml(d.title)}</h4>
        <div class="flags">${escapeHtml(d.label || d.mode || "")} · ${(d.stopFlags || [])
        .map(escapeHtml)
        .join(" · ")}</div>
        ${paras}
      </div>`;
    })
    .join("");
}

function renderPackages(pkgs) {
  const sel = $("#pkg-select");
  sel.innerHTML = "";
  for (const p of pkgs) {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = `${p.id} · ${p.status} · ${p.hash || ""}`;
    sel.append(opt);
  }
  if (!pkgs.length) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "No package — build one after compose";
    sel.append(opt);
  }
}

function fillMetaSelects() {
  const meta = state.meta;
  const nodeType = $("#node-type");
  const relType = $("#rel-type");
  const grade = $("#rel-grade");
  const finding = $("#finding-type");

  const refill = (el, items) => {
    el.innerHTML = "";
    for (const t of items) {
      const o = document.createElement("option");
      o.value = t;
      o.textContent = t;
      el.append(o);
    }
  };

  const syncNodeTypes = () => {
    const kind = $("#add-node-form [name=kind]").value;
    refill(nodeType, kind === "event" ? meta.eventTypes : meta.entityTypes);
  };
  $("#add-node-form [name=kind]").onchange = syncNodeTypes;
  syncNodeTypes();
  refill(relType, meta.relationTypes);
  refill(grade, meta.evidenceGrades);
  finding.innerHTML = '<option value="">— none —</option>';
  for (const t of meta.findingTypes) {
    const o = document.createElement("option");
    o.value = t;
    o.textContent = t;
    finding.append(o);
  }
}

async function refreshWorkspace() {
  state.workspace = await api("/api/workspace");
  setLlmPill(state.workspace.llmMode);
}

async function loadIssue(id) {
  const data = await api(`/api/issue/${id || ""}`);
  state.issue = data.issue;
  if (data.trustBanner) $("#trust-banner").textContent = data.trustBanner;
  setLlmPill(data.llmMode);
  $("#mode-strip").innerHTML = `<strong>${escapeHtml(
    data.llmMode === "live" ? "Live model" : "SAMPLE / offline"
  )}</strong> — intelligence runs server-side. Bind <code>OPENAI_API_KEY</code> for live calls; otherwise a labeled deterministic mock is used.`;
  renderIssue();
}

async function selectIssue(id) {
  await api(`/api/issue/${id}/select`, { method: "POST", body: "{}" });
  await refreshWorkspace();
  await loadIssue(id);
}

async function acceptProposal(propId) {
  try {
    const data = await api(`/api/issue/${state.issue.id}/proposals/${propId}/accept`, {
      method: "POST",
      body: "{}",
    });
    state.issue = data.issue;
    renderIssue();
    toast("Proposal accepted into graph (still evidence-graded).");
  } catch (e) {
    toast(e.message);
  }
}

async function boot() {
  state.meta = await api("/api/meta");
  $("#trust-banner").textContent = state.meta.trustBanner;
  const viewer = state.meta.viewer;
  const reviewerEl = $("#reviewer-label");
  if (reviewerEl && viewer) {
    reviewerEl.textContent = `Reviewer: ${viewer.name || viewer.userId} (signed-in; cannot be spoofed)`;
  }
  fillMetaSelects();
  await refreshWorkspace();
  await loadIssue(state.workspace.activeIssueId);
}

$("#btn-load-fixture").onclick = async () => {
  try {
    const data = await api("/api/fixture/reset", { method: "POST", body: "{}" });
    await refreshWorkspace();
    state.issue = data.issue;
    renderIssue();
    toast("Synthetic Nvidia–supply teaching fixture loaded.");
    $("#workbench").scrollIntoView({ behavior: "smooth" });
  } catch (e) {
    toast(e.message);
  }
};

$("#intake-form").onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const data = await api("/api/issue", {
      method: "POST",
      body: JSON.stringify({
        title: fd.get("title"),
        brief: fd.get("brief"),
        seedNotes: fd.get("seedNotes"),
      }),
    });
    e.target.reset();
    await refreshWorkspace();
    state.issue = data.issue;
    renderIssue();
    toast("Issue created.");
  } catch (err) {
    toast(err.message);
  }
};

$("#add-node-form").onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const data = await api(`/api/issue/${state.issue.id}/node`, {
      method: "POST",
      body: JSON.stringify({
        kind: fd.get("kind"),
        type: fd.get("type"),
        label: fd.get("label"),
        date: fd.get("date") || undefined,
      }),
    });
    state.issue = data.issue;
    e.target.reset();
    fillMetaSelects();
    renderIssue();
  } catch (err) {
    toast(err.message);
  }
};

$("#add-rel-form").onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    const data = await api(`/api/issue/${state.issue.id}/relation`, {
      method: "POST",
      body: JSON.stringify({
        type: fd.get("type"),
        from: fd.get("from"),
        to: fd.get("to"),
        grade: fd.get("grade"),
        evidence: fd.get("evidence"),
      }),
    });
    state.issue = data.issue;
    if (data.validation?.errors?.length) {
      toast(data.validation.errors.join(" "));
    }
    renderIssue();
  } catch (err) {
    toast(err.message);
  }
};

$("#btn-freeze").onclick = async () => {
  try {
    const data = await api(`/api/issue/${state.issue.id}/freeze`, {
      method: "POST",
      body: JSON.stringify({ frozen: !state.issue.graph_frozen }),
    });
    state.issue = data.issue;
    renderIssue();
  } catch (e) {
    toast(e.message);
  }
};

async function runTask(task, btn) {
  btn.disabled = true;
  try {
    const data = await api(`/api/issue/${state.issue.id}/intelligence/${task}`, {
      method: "POST",
      body: "{}",
    });
    state.issue = data.issue;
    setLlmPill(data.mode);
    $("#mode-strip").innerHTML = `<strong>${escapeHtml(data.label)}</strong> — ${escapeHtml(
      data.syntheticNote || "Server-side intelligence complete."
    )}`;
    renderIssue();
    toast(`${task} complete (${data.mode}).`);
  } catch (e) {
    toast(e.message);
  } finally {
    btn.disabled = false;
  }
}

$("#btn-views").onclick = (e) => runTask("views", e.currentTarget);
$("#btn-expand").onclick = (e) => runTask("expand", e.currentTarget);
$("#btn-compose").onclick = (e) => runTask("compose", e.currentTarget);

$("#btn-make-pkg").onclick = async () => {
  try {
    const data = await api(`/api/issue/${state.issue.id}/review/package`, {
      method: "POST",
      body: JSON.stringify({ reviewerHint: "C S Pan" }),
    });
    state.issue = data.issue;
    renderIssue();
    toast(`Review package ${data.package.id} ready.`);
  } catch (e) {
    toast(e.message);
  }
};

$("#gate-form").onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const pkgId = fd.get("pkgId");
  if (!pkgId) {
    toast("Build a review package first.");
    return;
  }
  const findings = [];
  if (fd.get("findingType")) {
    findings.push({
      finding_type: fd.get("findingType"),
      description: fd.get("findingNote") || "",
      severity: "MATERIAL",
      resolution_required: true,
    });
  }
  try {
    const data = await api(`/api/issue/${state.issue.id}/review/${pkgId}/decide`, {
      method: "POST",
      body: JSON.stringify({
        intent: fd.get("intent"),
        findings,
      }),
    });
    state.issue = data.issue;
    renderIssue();
    const box = $("#gate-result");
    box.className =
      "gate-result " + (data.decision.approval_eligible ? "ok" : "bad");
    box.textContent = JSON.stringify(data.decision, null, 2);
    toast(`ReviewGate: ${data.decision.review_outcome}`);
  } catch (err) {
    toast(err.message);
  }
};

boot().catch((err) => {
  toast("Boot failed: " + err.message);
  console.error(err);
});
