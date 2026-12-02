const state = {
  meta: null,
  workspace: null,
  issue: null,
  readingTab: "evidence",
  readingEditor: null,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

function toast(msg) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    el.hidden = true;
  }, 4200);
}

function showBootError(msg) {
  const el = $("#boot-error");
  if (!el) {
    toast(msg);
    return;
  }
  el.hidden = false;
  el.textContent = msg;
}

function clearBootError() {
  const el = $("#boot-error");
  if (el) {
    el.hidden = true;
    el.textContent = "";
  }
}

async function api(path, opts = {}) {
  const { headers: optHeaders, ...rest } = opts;
  const res = await fetch(path, {
    method: rest.method || "GET",
    // include: send gate cookies; same-origin mode avoids cors-mode gate quirks
    credentials: "include",
    mode: "same-origin",
    cache: "no-store",
    headers: { Accept: "application/json", "Content-Type": "application/json", ...(optHeaders || {}) },
    ...rest,
  });
  const raw = await res.text();
  let data = {};
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      const looksGate = /An app made with Cursor|apps-gate|sign[_ ]?in/i.test(raw);
      const looksHtml = /^\s*</.test(raw);
      throw new Error(
        looksGate
          ? `API ${path} hit the Cursor sign-in gate (HTTP ${res.status}). Refresh the page after signing in.`
          : looksHtml
            ? `API ${path} returned HTML instead of JSON (HTTP ${res.status}). Server route missing.`
            : `API ${path} returned non-JSON (HTTP ${res.status}).`
      );
    }
  }
  if (!res.ok) {
    throw new Error(data.error || data.reason || res.statusText || `HTTP ${res.status}`);
  }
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

function setStorePill(store) {
  const pill = $("#store-pill");
  if (!pill || !store) return;
  pill.hidden = false;
  if (store.persistent) {
    pill.textContent = "Postgres · saved";
    pill.className = "pill store persistent";
  } else {
    pill.textContent = `Local · ${store.backend || "pglite"}`;
    pill.className = "pill store";
  }
}

function safeUrlHtml(raw) {
  const s = String(raw || "").trim();
  if (!s) return '<span class="muted">(blank in source)</span>';
  if (/^https?:\/\//i.test(s)) {
    const safe = escapeHtml(s);
    return `<a href="${safe}" target="_blank" rel="noopener noreferrer">${safe}</a>`;
  }
  return escapeHtml(s);
}

function evidenceUrlsHtml(r) {
  const primary = safeUrlHtml(r.url);
  const extras = Array.isArray(r.additionalUrls) ? r.additionalUrls : [];
  if (!extras.length) return primary;
  const extraLines = extras
    .map((item) => {
      const url = typeof item === "string" ? item : item?.url;
      const label = typeof item === "object" && item?.label ? `${escapeHtml(item.label)}: ` : "";
      if (!url) return "";
      return `<div class="extra-url">${label}${safeUrlHtml(url)}</div>`;
    })
    .filter(Boolean)
    .join("");
  return `${primary}${extraLines}`;
}

function statusBadgeClass(status) {
  const s = String(status || "Unverified").toLowerCase();
  if (s === "primary" || s === "verified" || s === "corroborated") return "tag status-primary";
  if (s === "secondary") return "tag status-secondary";
  if (s === "disputed" || s === "refuted") return "tag status-disputed";
  return "tag status-unverified";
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
  const seedEl = $("#issue-seed-notes");
  if (issue.seedNotes) {
    seedEl.hidden = false;
    seedEl.textContent = issue.seedNotes;
  } else {
    seedEl.hidden = true;
    seedEl.textContent = "";
  }

  const readingFrame = issue.reading?.frame || {};
  const afTitle = $("#active-frame-title");
  const afQuestion = $("#active-frame-question");
  const afNotes = $("#active-frame-notes");
  const afFlag = $("#active-frame-flag");
  if (afTitle) {
    afTitle.textContent = readingFrame.title || issue.title || "—";
    afQuestion.textContent = readingFrame.question || issue.brief || "—";
    afNotes.textContent = readingFrame.notes || issue.seedNotes || "";
    if (afFlag) {
      afFlag.textContent =
        issue.fixture_key === "codex_delivery_delays"
          ? "Active · Codex shell HTML fictional example"
          : issue.fixture_key === "codex_html_jensen"
            ? "Active · from unique-perspective.html"
            : issue.is_synthetic
              ? "Active · synthetic seed"
              : "Active case";
    }
  }
  const flag = $("#issue-synth-flag");
  if (issue.fixture_key === "codex_delivery_delays") {
    flag.textContent = "CODEX SHELL HTML · fictional delivery-delays · evidence ≠ explanation";
    flag.style.color = "var(--brass)";
  } else if (issue.fixture_key === "codex_html_jensen") {
    flag.textContent = "IMPORTED FROM unique-perspective.html · unverified ≠ finding";
    flag.style.color = "var(--brass)";
  } else if (issue.is_synthetic) {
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

  renderReading(issue);
  renderStages(issue);
  renderViews(issue.views || {});
  renderProposals(issue.proposals || []);
  renderDrafts(issue.drafts || []);
  renderPackages(issue.reviewPackages || []);
  renderIssueList();
}

function renderStages(issue) {
  const stages = issue.reading?.stages || {
    lead: "What else could explain the same observations?",
    think: "03 / Keep the inquiry moving (server intelligence)",
    steps: [
      { n: 1, title: "Collect", detail: "Record claims with exact passages and sources." },
      { n: 2, title: "Compare", detail: "Develop several explanations and link their evidence." },
      { n: 3, title: "Challenge", detail: "Ask what would distinguish them or change your assessment." },
    ],
  };
  const note = $("#stage-think-note");
  const lead = $("#stage-lead");
  if (note) note.textContent = stages.think || note.textContent;
  if (lead) lead.textContent = stages.lead || "What else could explain the same observations?";
  const host = $("#stage-steps");
  if (!host) return;
  host.innerHTML = (stages.steps || [])
    .map(
      (s) => `<div class="stage-step"><b>${escapeHtml(String(s.n))}. ${escapeHtml(s.title)}</b>${escapeHtml(s.detail || "")}</div>`
    )
    .join("");
}

/** Derive Codex-style Evidence / Perspectives / Questions from mapped issue records. */
function buildReading(issue) {
  if (issue.reading) return issue.reading;

  const evidence = (issue.entities || [])
    .filter((e) => e.type === "Claim" && e.reading_role !== "perspective")
    .map((e, i) => ({
      tag: e.evidence_tag || `E${String(i + 1).padStart(2, "0")}`,
      claim: e.label,
      passage: e.passage || "",
      source: e.source || "",
      status: e.status || (e.is_synthetic ? "Unverified" : "—"),
      notes: e.notes || "",
    }));

  const perspectives = (issue.entities || [])
    .filter((e) => e.reading_role === "perspective" || (e.type === "Claim" && /proposed explanation/i.test(e.label || "")))
    .map((e, i) => ({
      tag: e.perspective_tag || `P${String(i + 1).padStart(2, "0")}`,
      title: e.label,
      lens: e.lens || "Other",
      mechanism: e.mechanism || e.notes || "",
      assumptions: e.assumptions || "",
      against: e.against || "",
      change: e.change || "",
      evidenceTags: e.evidenceTags || [],
    }));

  const questions = [];
  const cf = issue.views?.Counterfactual;
  const aud = issue.views?.Audience;
  for (const q of cf?.questions || []) {
    questions.push({
      tag: `Q${String(questions.length + 1).padStart(2, "0")}`,
      question: q,
      why: (cf.gaps || [])[0] || "",
      next: "",
      priority: "Medium",
      status: "Open",
      frames: ["Counterfactual"],
    });
  }
  for (const q of aud?.questions || []) {
    questions.push({
      tag: `Q${String(questions.length + 1).padStart(2, "0")}`,
      question: q,
      why: (aud.gaps || [])[0] || "",
      next: "",
      priority: "Medium",
      status: "Open",
      frames: ["Audience"],
    });
  }

  return {
    frame: {
      title: issue.title,
      question: issue.brief,
      notes: issue.seedNotes || "",
      helper: "Keep what a source says separate from your proposed explanation.",
    },
    evidence,
    perspectives,
    questions,
  };
}

function selectOptionsHtml(values, selected) {
  return values
    .map((v) => {
      const sel = v === selected ? " selected" : "";
      return `<option value="${escapeHtml(v)}"${sel}>${escapeHtml(v)}</option>`;
    })
    .join("");
}

function openReadingEditor(kind, mode, recordId = null) {
  state.readingTab = kind;
  state.readingEditor = { kind, mode, recordId };
  if (state.issue) renderReading(state.issue);
  const box = $("#reading-editor");
  if (box) {
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    const first = box.querySelector("textarea, input");
    if (first) first.focus();
  }
}

function closeReadingEditor() {
  state.readingEditor = null;
  if (state.issue) renderReading(state.issue);
}

async function deleteReadingItem(kind, recordId, tag) {
  if (!state.issue) return;
  if (!window.confirm(`Delete ${tag || "this entry"} from this issue?`)) return;
  try {
    const data = await api(
      `/api/issue/${state.issue.id}/reading/${kind}/${encodeURIComponent(recordId)}`,
      { method: "DELETE", body: "{}" }
    );
    if (state.readingEditor?.recordId === recordId) state.readingEditor = null;
    state.issue = data.issue;
    renderIssue();
    toast(`Deleted ${tag || "entry"}.`);
  } catch (err) {
    toast(err.message);
  }
}

function renderReadingEditor(issue, reading) {
  const box = $("#reading-editor");
  if (!box) return;
  const ed = state.readingEditor;
  if (!ed || ed.kind !== state.readingTab) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }

  const list = reading[ed.kind] || [];
  const existing =
    ed.mode === "edit"
      ? list.find((r) => (r.id || r.tag) === ed.recordId || r.tag === ed.recordId) || null
      : null;

  if (ed.mode === "edit" && !existing) {
    state.readingEditor = null;
    box.hidden = true;
    box.innerHTML = "";
    return;
  }

  const isEdit = Boolean(existing);
  const headingMap = {
    evidence: isEdit ? `Edit evidence ${existing.tag}` : "Add evidence entry",
    perspectives: isEdit ? `Edit perspective ${existing.tag}` : "Add competing perspective",
    questions: isEdit ? `Edit question ${existing.tag}` : "Add open question",
  };

  let fieldsHtml = "";

  if (ed.kind === "evidence") {
    const statuses = state.meta?.evidenceStatuses || [
      "Unverified",
      "Commentary (Unverified)",
      "Secondary",
      "Primary",
      "Verified",
      "Corroborated",
      "Disputed",
      "Refuted",
    ];
    fieldsHtml = `
      <div class="editor-grid">
        <label class="span-2">Claim / observation *
          <textarea name="claim" required rows="3" placeholder="What specific claim or observation does the source make?">${escapeHtml(existing?.claim || "")}</textarea>
        </label>
        <label class="span-2">Exact passage / quote
          <textarea name="passage" rows="3" placeholder="Paste the verbatim passage or key excerpt (optional)">${escapeHtml(existing?.passage || "")}</textarea>
        </label>
        <label>Source
          <input name="source" value="${escapeHtml(existing?.source || "")}" placeholder="Author, publication, filing, or speaker" />
        </label>
        <label>Status
          <select name="status">${selectOptionsHtml(statuses, existing?.status || "Unverified")}</select>
        </label>
        <label class="span-2">Source URL / file reference
          <input name="url" value="${escapeHtml(existing?.url || "")}" placeholder="https://… or document/file reference" />
        </label>
        <label>Event date
          <input name="eventDate" value="${escapeHtml(existing?.eventDate || "")}" placeholder="e.g. 2025-04-17 or April 2025" />
        </label>
        <label>Publication / disclosure date
          <input name="publicationDate" value="${escapeHtml(existing?.publicationDate || "")}" placeholder="e.g. 2025-04-18" />
        </label>
        <label class="span-2">Qualifications / corrections
          <textarea name="notes" rows="2" placeholder="Caveats, missing context, or verification limits…">${escapeHtml(existing?.notes || "")}</textarea>
        </label>
      </div>`;
  } else if (ed.kind === "perspectives") {
    const lenses = state.meta?.perspectiveLenses || [
      "Regulation",
      "Industrial constraints",
      "Commercial incentives",
      "Political incentives",
      "Information quality",
      "Operational",
      "Other",
    ];
    const currentLens = existing?.lens || "Other";
    const lensOptions = lenses.includes(currentLens) ? lenses : [...lenses, currentLens];
    const selectedTags = new Set(existing?.evidenceTags || []);
    const evList = reading.evidence || [];
    const evChecks = evList.length
      ? evList
          .map(
            (ev) => `<label class="checkbox-chip">
              <input type="checkbox" name="evidenceTags" value="${escapeHtml(ev.tag)}"${selectedTags.has(ev.tag) ? " checked" : ""} />
              <span>${escapeHtml(ev.tag)}</span>
            </label>`
          )
          .join("")
      : '<span class="muted">No evidence entries yet.</span>';

    fieldsHtml = `
      <div class="editor-grid">
        <label class="span-2">Proposed explanation / title *
          <textarea name="title" required rows="2" placeholder="State one distinct explanation cleanly">${escapeHtml(existing?.title || "")}</textarea>
        </label>
        <label>Lens
          <select name="lens">${selectOptionsHtml(lensOptions, currentLens)}</select>
        </label>
        <div>
          <label>Relevant evidence (linking does not imply support)</label>
          <div class="checkbox-group">${evChecks}</div>
        </div>
        <label class="span-2">Proposed mechanism
          <textarea name="mechanism" rows="3" placeholder="How would this explanation actually work?">${escapeHtml(existing?.mechanism || "")}</textarea>
        </label>
        <label class="span-2">Key assumptions
          <textarea name="assumptions" rows="2" placeholder="What must be true for this explanation to hold?">${escapeHtml(existing?.assumptions || "")}</textarea>
        </label>
        <label>Contradictions / alternatives
          <textarea name="against" rows="2" placeholder="What pushes against this explanation?">${escapeHtml(existing?.against || "")}</textarea>
        </label>
        <label>What would change the assessment
          <textarea name="change" rows="2" placeholder="What evidence would confirm or falsify it?">${escapeHtml(existing?.change || "")}</textarea>
        </label>
      </div>`;
  } else {
    const priorities = state.meta?.questionPriorities || ["High", "Medium", "Low"];
    const statuses = state.meta?.questionStatuses || ["Open", "Investigating", "Answered", "Deferred"];
    const frames = state.meta?.viewFrames || [
      "Actors",
      "Timeline",
      "Incentive",
      "Constraint",
      "Counterfactual",
      "Audience",
    ];
    const selectedFrames = new Set(existing?.frames || []);
    const frameChecks = frames
      .map(
        (f) => `<label class="checkbox-chip">
          <input type="checkbox" name="frames" value="${escapeHtml(f)}"${selectedFrames.has(f) ? " checked" : ""} />
          <span>${escapeHtml(f)}</span>
        </label>`
      )
      .join("");

    fieldsHtml = `
      <div class="editor-grid">
        <label class="span-2">Open question *
          <textarea name="question" required rows="2" placeholder="Ask a discriminating question that could change your mind">${escapeHtml(existing?.question || "")}</textarea>
        </label>
        <label>Priority
          <select name="priority">${selectOptionsHtml(priorities, existing?.priority || "Medium")}</select>
        </label>
        <label>Status
          <select name="status">${selectOptionsHtml(statuses, existing?.status || "Open")}</select>
        </label>
        <label class="span-2">Which explanations would the answer distinguish?
          <textarea name="why" rows="2" placeholder="Why does answering this question matter?">${escapeHtml(existing?.why || "")}</textarea>
        </label>
        <label class="span-2">Where could we obtain an answer?
          <textarea name="next" rows="2" placeholder="Primary documents, filings, transcripts, or sources to check">${escapeHtml(existing?.next || "")}</textarea>
        </label>
        <label class="span-2">Answer / findings
          <textarea name="answer" rows="2" placeholder="Leave blank while open; record findings once answered">${escapeHtml(existing?.answer || "")}</textarea>
        </label>
        <div class="span-2">
          <label>UPD view frames</label>
          <div class="checkbox-group">${frameChecks}</div>
        </div>
      </div>`;
  }

  box.hidden = false;
  box.innerHTML = `
    <div class="reading-editor-head">
      <h5>${escapeHtml(headingMap[ed.kind])}</h5>
      <button type="button" class="btn tiny" id="btn-cancel-reading-top">Close</button>
    </div>
    <form id="reading-editor-form">
      ${fieldsHtml}
      <div class="editor-actions">
        <button type="button" class="btn tiny" id="btn-cancel-reading">Cancel</button>
        <button type="submit" class="btn primary tiny">${isEdit ? "Save changes" : "Save entry"}</button>
      </div>
    </form>`;

  on($("#btn-cancel-reading"), "onclick", closeReadingEditor);
  on($("#btn-cancel-reading-top"), "onclick", closeReadingEditor);

  on($("#reading-editor-form"), "onsubmit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    let payload;
    if (ed.kind === "evidence") {
      payload = {
        claim: fd.get("claim"),
        passage: fd.get("passage"),
        source: fd.get("source"),
        url: fd.get("url"),
        eventDate: fd.get("eventDate"),
        publicationDate: fd.get("publicationDate"),
        status: fd.get("status"),
        notes: fd.get("notes"),
      };
    } else if (ed.kind === "perspectives") {
      payload = {
        title: fd.get("title"),
        lens: fd.get("lens"),
        mechanism: fd.get("mechanism"),
        assumptions: fd.get("assumptions"),
        against: fd.get("against"),
        change: fd.get("change"),
        evidenceTags: fd.getAll("evidenceTags"),
      };
    } else {
      payload = {
        question: fd.get("question"),
        priority: fd.get("priority"),
        status: fd.get("status"),
        why: fd.get("why"),
        next: fd.get("next"),
        answer: fd.get("answer"),
        frames: fd.getAll("frames"),
      };
    }

    try {
      const url = isEdit
        ? `/api/issue/${issue.id}/reading/${ed.kind}/${encodeURIComponent(existing.id || existing.tag)}`
        : `/api/issue/${issue.id}/reading/${ed.kind}`;
      const data = await api(url, {
        method: isEdit ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });
      state.readingEditor = null;
      state.issue = data.issue;
      renderIssue();
      toast(
        isEdit
          ? `${data.record?.tag || "Entry"} updated.`
          : `${data.record?.tag || "Entry"} added.`
      );
    } catch (err) {
      toast(err.message);
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

function renderReading(issue) {
  const reading = buildReading(issue);
  const frame = reading.frame || {};
  const frameEl = $("#case-frame");
  if (frame.title || frame.question || frame.notes) {
    frameEl.hidden = false;
    $("#frame-title").textContent = frame.title || issue.title || "";
    $("#frame-question").textContent = frame.question || issue.brief || "";
    $("#frame-notes").textContent = frame.notes || issue.seedNotes || "";
    $("#frame-helper").textContent =
      frame.helper || "Keep what a source says separate from your proposed explanation.";
  } else {
    frameEl.hidden = true;
  }

  const tab = state.readingTab;
  const titles = {
    evidence: "Evidence ledger",
    perspectives: "Competing perspectives",
    questions: "Open questions",
  };
  const addLabels = {
    evidence: "+ Add evidence",
    perspectives: "+ Add perspective",
    questions: "+ Add question",
  };
  $("#reading-title").textContent = titles[tab] || "Evidence ledger";
  const addBtn = $("#btn-add-reading");
  if (addBtn) {
    addBtn.textContent = addLabels[tab] || "+ Add entry";
    addBtn.disabled = Boolean(issue.graph_frozen);
    addBtn.title = issue.graph_frozen ? "Unfreeze graph to add entries" : "";
  }
  const counts = $("#reading-counts");
  if (counts) {
    counts.textContent = `E ${(reading.evidence || []).length} · P ${(reading.perspectives || []).length} · Q ${(reading.questions || []).length}`;
  }
  $$("#reading-tabs [data-reading-tab]").forEach((btn) => {
    btn.setAttribute("aria-pressed", btn.dataset.readingTab === tab ? "true" : "false");
  });

  renderReadingEditor(issue, reading);

  const host = $("#reading-records");
  const rows = reading[tab] || [];
  if (!rows.length) {
    const emptyCopy =
      tab === "evidence"
        ? ["Begin with one observation.", "Use + Add evidence above to record a claim, its exact passage, source, and uncertainties."]
        : tab === "perspectives"
          ? ["Keep more than one explanation alive.", "Use + Add perspective above to state a mechanism, expose its assumptions, and link evidence."]
          : ["Ask a question that could change your mind.", "Use + Add question above to track the missing evidence that would distinguish explanations."];
    host.innerHTML = `<div class="reading-empty"><h4>${escapeHtml(emptyCopy[0])}</h4><p>${escapeHtml(emptyCopy[1])}</p></div>`;
    return;
  }

  const frozenAttr = issue.graph_frozen ? ' disabled title="Unfreeze graph to edit"' : "";
  const actionsHtml = (r) => {
    const rid = escapeHtml(r.id || r.tag);
    const rtag = escapeHtml(r.tag || "");
    return `<div class="reading-card-actions">
      <button type="button" class="btn tiny" data-edit-reading="${rid}"${frozenAttr}>Edit</button>
      <button type="button" class="btn tiny danger" data-delete-reading="${rid}" data-reading-tag="${rtag}"${frozenAttr}>Delete</button>
    </div>`;
  };

  if (tab === "evidence") {
    host.innerHTML = rows
      .map(
        (r) => `<article class="reading-record">
        <div class="reading-card-head">
          <div>
            <span class="tag">${escapeHtml(r.tag)}</span>
            <span class="${statusBadgeClass(r.status)}">${escapeHtml(r.status || "Unverified")}</span>
          </div>
          ${actionsHtml(r)}
        </div>
        <h4>${escapeHtml(r.claim)}</h4>
        <dl>
          ${r.passage ? `<dt>Exact passage</dt><dd>${escapeHtml(r.passage)}</dd>` : '<dt>Exact passage</dt><dd class="muted">(blank in source)</dd>'}
          ${r.source ? `<dt>Source</dt><dd>${escapeHtml(r.source)}</dd>` : '<dt>Source</dt><dd class="muted">(blank in source)</dd>'}
          <dt>Source URL / file</dt><dd>${evidenceUrlsHtml(r)}</dd>
          <dt>Event date</dt><dd>${r.eventDate ? escapeHtml(r.eventDate) : '<span class="muted">(unknown)</span>'}</dd>
          <dt>Publication / disclosure</dt><dd>${r.publicationDate ? escapeHtml(r.publicationDate) : '<span class="muted">(unknown)</span>'}</dd>
          ${r.notes ? `<dt>Qualifications / corrections</dt><dd>${escapeHtml(r.notes)}</dd>` : ""}
          ${r.claimId ? `<dt>Mapped claim</dt><dd><code>${escapeHtml(r.claimId)}</code></dd>` : ""}
          ${r.eventId ? `<dt>Announcement event</dt><dd><code>${escapeHtml(r.eventId)}</code></dd>` : ""}
        </dl>
      </article>`
      )
      .join("");
  } else if (tab === "perspectives") {
    host.innerHTML = rows
      .map(
        (r) => `<article class="reading-record">
        <div class="reading-card-head">
          <div>
            <span class="tag">${escapeHtml(r.tag)}</span>
            <span class="tag soft">${escapeHtml(r.lens || "Other")}</span>
          </div>
          ${actionsHtml(r)}
        </div>
        <h4>${escapeHtml(r.title)}</h4>
        <dl>
          ${r.mechanism ? `<dt>Proposed mechanism</dt><dd>${escapeHtml(r.mechanism)}</dd>` : ""}
          ${r.assumptions ? `<dt>Assumptions</dt><dd>${escapeHtml(r.assumptions)}</dd>` : ""}
          ${r.against ? `<dt>Contradictions / alternatives</dt><dd>${escapeHtml(r.against)}</dd>` : ""}
          ${r.change ? `<dt>What would change the assessment</dt><dd>${escapeHtml(r.change)}</dd>` : ""}
          ${(r.evidenceTags || []).length ? `<dt>Relevant evidence</dt><dd>${escapeHtml(r.evidenceTags.join(", "))} · linking does not imply support</dd>` : ""}
          ${r.claimId ? `<dt>Mapped explanation claim</dt><dd><code>${escapeHtml(r.claimId)}</code></dd>` : ""}
        </dl>
      </article>`
      )
      .join("");
  } else {
    host.innerHTML = rows
      .map(
        (r) => `<article class="reading-record">
        <div class="reading-card-head">
          <div>
            <span class="tag">${escapeHtml(r.tag)}</span>
            <span class="tag soft">${escapeHtml(r.status || "Open")}</span>
          </div>
          ${actionsHtml(r)}
        </div>
        <h4>${escapeHtml(r.question)}</h4>
        <dl>
          ${r.why ? `<dt>Which explanations would the answer distinguish?</dt><dd>${escapeHtml(r.why)}</dd>` : ""}
          ${r.next ? `<dt>Where could we obtain an answer?</dt><dd>${escapeHtml(r.next)}</dd>` : ""}
          ${r.priority ? `<dt>Research priority</dt><dd>${escapeHtml(r.priority)}</dd>` : ""}
          <dt>Answer / findings</dt><dd>${r.answer ? escapeHtml(r.answer) : '<span class="muted">(open — not yet answered)</span>'}</dd>
          ${(r.frames || []).length ? `<dt>UPD view frames</dt><dd>${escapeHtml(r.frames.join(", "))}</dd>` : ""}
        </dl>
      </article>`
      )
      .join("");
  }

  host.querySelectorAll("[data-edit-reading]").forEach((btn) => {
    btn.onclick = () => openReadingEditor(tab, "edit", btn.getAttribute("data-edit-reading"));
  });
  host.querySelectorAll("[data-delete-reading]").forEach((btn) => {
    btn.onclick = () =>
      deleteReadingItem(
        tab,
        btn.getAttribute("data-delete-reading"),
        btn.getAttribute("data-reading-tag")
      );
  });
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
  const meta = state.meta || {};
  const nodeType = $("#node-type");
  const relType = $("#rel-type");
  const grade = $("#rel-grade");
  const finding = $("#finding-type");
  if (!nodeType || !relType || !grade || !finding) return;

  const refill = (el, items) => {
    el.innerHTML = "";
    for (const t of items || []) {
      const o = document.createElement("option");
      o.value = t;
      o.textContent = t;
      el.append(o);
    }
  };

  const syncNodeTypes = () => {
    const kind = $("#add-node-form [name=kind]")?.value || "entity";
    refill(nodeType, kind === "event" ? meta.eventTypes : meta.entityTypes);
  };
  const kindEl = $("#add-node-form [name=kind]");
  if (kindEl) kindEl.onchange = syncNodeTypes;
  syncNodeTypes();
  refill(relType, meta.relationTypes);
  refill(grade, meta.evidenceGrades);
  finding.innerHTML = '<option value="">— none —</option>';
  for (const t of meta.findingTypes || []) {
    const o = document.createElement("option");
    o.value = t;
    o.textContent = t;
    finding.append(o);
  }
}

async function refreshWorkspace() {
  state.workspace = await api("/api/workspace");
  setLlmPill(state.workspace.llmMode);
  if (state.workspace.store) setStorePill(state.workspace.store);
}

async function loadIssue(id) {
  state.readingEditor = null;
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
  clearBootError();
  state.meta = await api("/api/meta");
  if (!state.meta?.entityTypes) {
    throw new Error("Boot got an empty /api/meta payload — API may be misrouted.");
  }
  const trust = $("#trust-banner");
  if (trust) trust.textContent = state.meta.trustBanner;
  const viewer = state.meta.viewer;
  const reviewerEl = $("#reviewer-label");
  if (reviewerEl && viewer) {
    reviewerEl.textContent = `Reviewer: ${viewer.name || viewer.userId} (signed-in; cannot be spoofed)`;
  }
  setLlmPill(state.meta.llmMode);
  if (state.meta.store) setStorePill(state.meta.store);
  fillMetaSelects();
  await refreshWorkspace();
  // Ensure unique-perspective.html Jensen case is present (server also migrates on load).
  const hasJensen = (state.workspace.issues || []).some((i) =>
    /Jensen Huang|GPU ecosystem/i.test(i.title || "")
  );
  if (!hasJensen) {
    try {
      await api("/api/fixture/codex", { method: "POST", body: JSON.stringify({ mode: "alongside" }) });
      await refreshWorkspace();
    } catch {
      /* keep going */
    }
  }
  if (!state.workspace?.activeIssueId) {
    throw new Error("No active case after workspace load.");
  }
  await loadIssue(state.workspace.activeIssueId);
  const reading = $("#panel-reading");
  if (reading) reading.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function loadFixture(path, successMsg, body = { mode: "alongside" }) {
  try {
    const data = await api(path, { method: "POST", body: JSON.stringify(body) });
    if (data.trustBanner) $("#trust-banner").textContent = data.trustBanner;
    await refreshWorkspace();
    state.issue = data.issue;
    state.readingTab = "evidence";
    state.readingEditor = null;
    renderIssue();
    toast(successMsg);
    $("#workbench").scrollIntoView({ behavior: "smooth" });
  } catch (e) {
    toast(e.message);
  }
}

async function runTask(task, btn) {
  btn.disabled = true;
  try {
    const data = await api(`/api/issue/${state.issue.id}/intelligence/${task}`, {
      method: "POST",
      body: "{}",
    });
    state.issue = data.issue;
    setLlmPill(data.mode);
    const strip = $("#mode-strip");
    if (strip) {
      strip.innerHTML = `<strong>${escapeHtml(data.label)}</strong> — ${escapeHtml(
        data.syntheticNote || "Server-side intelligence complete."
      )}`;
    }
    renderIssue();
    toast(`${task} complete (${data.mode}).`);
  } catch (e) {
    toast(e.message);
  } finally {
    btn.disabled = false;
  }
}

function on(el, event, handler) {
  if (el) el[event] = handler;
}

on($("#btn-load-fixture"), "onclick", () =>
  loadFixture("/api/fixture/nvidia", "Synthetic Nvidia–supply teaching fixture loaded.")
);
on($("#btn-load-codex"), "onclick", () =>
  loadFixture("/api/fixture/codex", "unique-perspective.html Jensen/Nvidia case loaded.")
);
on($("#btn-load-delays"), "onclick", () =>
  loadFixture("/api/fixture/delivery-delays", "Fictional delivery-delays example loaded.")
);
on($("#btn-rail-codex"), "onclick", () =>
  loadFixture("/api/fixture/codex", "unique-perspective.html Jensen/Nvidia case loaded.")
);
on($("#btn-rail-delays"), "onclick", () =>
  loadFixture("/api/fixture/delivery-delays", "Fictional delivery-delays example loaded.")
);
on($("#btn-rail-nvidia"), "onclick", () =>
  loadFixture("/api/fixture/nvidia", "Synthetic Nvidia–supply teaching fixture loaded.")
);
on($("#btn-rail-both"), "onclick", () =>
  loadFixture("/api/fixture/both", "All seeded cases reset (Jensen HTML case active).", {})
);
on($("#btn-collect"), "onclick", (e) => runTask("expand", e.currentTarget));
on($("#btn-compare"), "onclick", (e) => runTask("views", e.currentTarget));
on($("#btn-challenge"), "onclick", (e) => runTask("compose", e.currentTarget));
on($("#btn-views"), "onclick", (e) => runTask("views", e.currentTarget));
on($("#btn-expand"), "onclick", (e) => runTask("expand", e.currentTarget));
on($("#btn-compose"), "onclick", (e) => runTask("compose", e.currentTarget));
on($("#btn-freeze"), "onclick", async () => {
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
});
on($("#btn-make-pkg"), "onclick", async () => {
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
});

on($("#btn-add-reading"), "onclick", () => {
  if (!state.issue) return;
  openReadingEditor(state.readingTab, "create");
});

$$("#reading-tabs [data-reading-tab]").forEach((btn) => {
  btn.onclick = () => {
    state.readingTab = btn.dataset.readingTab;
    state.readingEditor = null;
    if (state.issue) renderReading(state.issue);
  };
});

on($("#intake-form"), "onsubmit", async (e) => {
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
});

on($("#add-node-form"), "onsubmit", async (e) => {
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
});

on($("#add-rel-form"), "onsubmit", async (e) => {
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
});

on($("#gate-form"), "onsubmit", async (e) => {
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
    if (box) {
      box.className =
        "gate-result " + (data.decision.approval_eligible ? "ok" : "bad");
      box.textContent = JSON.stringify(data.decision, null, 2);
    }
    toast(`ReviewGate: ${data.decision.review_outcome}`);
  } catch (err) {
    toast(err.message);
  }
});

boot().catch((err) => {
  showBootError("Workbench failed to start: " + err.message);
  toast("Boot failed: " + err.message);
  console.error(err);
});
