const state = {
  meta: null,
  workspace: null,
  issue: null,
  readingTab: "evidence",
  readingEditor: null,
  timelinePhaseFilter: "All",
  timelineTrackFilter: "All",
  readOnly: false,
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
    const base = data.error || data.reason || res.statusText || `HTTP ${res.status}`;
    throw new Error(
      data.reason === "sign_in_required" ? "Sign in required to change this case." : base
    );
  }
  return data;
}

function applyAccess(data) {
  state.readOnly = Boolean(data?.readOnly);
  const note = $("#signin-note");
  if (note) note.hidden = !state.readOnly;
}

function requireSignIn() {
  if (!state.readOnly) return false;
  toast("Sign in required to change this case.");
  return true;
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

const ANTHROPIC_FOUNDERS = [
  "Dario Amodei",
  "Daniela Amodei",
  "Tom Brown",
  "Jack Clark",
  "Jared Kaplan",
  "Sam McCandlish",
  "Christopher Olah",
];
const FOUNDER_SALE_SHARES = 3378378;
const FOUNDER_SALE_PRICE = 83;

function parseTimelineSortKey(dateStr) {
  if (!dateStr) return "9999-99-99";
  const iso = String(dateStr).match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3] || "15"}`;
  const ym = String(dateStr).match(/^(\d{4})-(\d{2})\b/);
  if (ym) return `${ym[1]}-${ym[2]}-15`;
  return "2026-06-15";
}

function trackSlug(track) {
  const map = {
    "Nvidia / Jensen": "nvidia",
    "Anthropic IPO & Shares": "anthropic",
    "Policy & Investigations": "policy",
    "Market & Price": "market",
    "Media & Commentary": "media",
  };
  return map[track] || "nvidia";
}

function jumpToEvidence(tag) {
  state.readingTab = "evidence";
  state.readingEditor = null;
  if (state.issue) renderReading(state.issue);
  const host = $("#reading-records");
  if (!host) return;
  const card = host.querySelector(`[data-evidence-tag="${tag}"]`);
  if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
}

function renderMarketKpis(series) {
  const s = series?.summary || {};
  return `<div class="timeline-kpis">
    <article class="timeline-kpi accent-nvda">
      <div class="kpi-label">NVDA (NASDAQ)</div>
      <div class="kpi-value">${escapeHtml(s.nvdaTrough || "—")}</div>
      <div class="kpi-sub">${escapeHtml(s.nvdaLatest || "")}</div>
    </article>
    <article class="timeline-kpi accent-ant">
      <div class="kpi-label">ANT (Nasdaq IPO)</div>
      <div class="kpi-value">${escapeHtml(s.antIpoPrice || "—")}</div>
      <div class="kpi-sub">${escapeHtml(s.antLatest || "")}</div>
    </article>
    <article class="timeline-kpi">
      <div class="kpi-label">Founder IPO sales (co-event)</div>
      <div class="kpi-value">7 × 3.38M sh @ $83</div>
      <div class="kpi-sub">${escapeHtml(s.founderSales || "")}</div>
    </article>
    <article class="timeline-kpi">
      <div class="kpi-label">Lock-up milestones</div>
      <div class="kpi-value">May &amp; Nov 2027</div>
      <div class="kpi-sub">${escapeHtml(s.founderUnlocks || "")}</div>
    </article>
  </div>`;
}

function renderFounderBox(series) {
  const proceeds = (FOUNDER_SALE_SHARES * FOUNDER_SALE_PRICE).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
  const rows = ANTHROPIC_FOUNDERS.map(
    (name) =>
      `<tr><td>${escapeHtml(name)}</td><td>${FOUNDER_SALE_SHARES.toLocaleString()}</td><td>$${FOUNDER_SALE_PRICE}</td><td>${escapeHtml(proceeds)}</td><td>2026-11-20 (IPO close)</td></tr>`
  ).join("");
  return `<details class="founder-box">
    <summary>${escapeHtml(series?.summary?.founderSales || "All 7 co-founders · Nov 20 IPO-day sales")}</summary>
    <p class="muted" style="margin:0.5rem 0 0;font-size:0.8rem">Verified S-1 / SEC disclosure pattern; calendar overlap with NVDA trough is co-occurrence, not causation.</p>
    <div class="founder-table-wrap">
      <table class="founder-table">
        <thead><tr><th>Co-founder</th><th>Shares sold</th><th>Price</th><th>Gross proceeds (approx.)</th><th>Date</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </details>`;
}

function buildTrajectorySvg(series) {
  const nvda = series?.nvda || [];
  if (!nvda.length) return '<p class="muted">No NVDA series loaded.</p>';
  const antByDate = new Map((series.ant || []).map((p) => [p.date, p]));
  const W = 700;
  const H = 220;
  const pl = 54;
  const pr = 16;
  const pt = 14;
  const pb = 34;
  const iw = W - pl - pr;
  const ih = H - pt - pb;
  const yVals = [];
  for (const p of nvda) {
    yVals.push(p.close);
    const a = antByDate.get(p.date);
    if (a) yVals.push(a.close);
  }
  const minY = Math.min(...yVals) * 0.94;
  const maxY = Math.max(...yVals) * 1.04;
  const xAt = (i) => pl + (i / Math.max(1, nvda.length - 1)) * iw;
  const yAt = (v) => pt + ih - ((v - minY) / (maxY - minY)) * ih;

  let nvdaD = "";
  const markers = [];
  nvda.forEach((p, i) => {
    const x = xAt(i);
    const y = yAt(p.close);
    nvdaD += `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)} `;
    const tip = `${p.date} · NVDA $${p.close.toFixed(2)}${p.marker ? ` · ${p.marker}` : ""}`;
    markers.push({ x, y, tip, kind: "nvda" });
    const ant = antByDate.get(p.date);
    if (ant) {
      const ax = x;
      const ay = yAt(ant.close);
      const atip = `${p.date} · ANT $${ant.close.toFixed(2)}${ant.label ? ` · ${ant.label}` : ""}`;
      markers.push({ x: ax, y: ay, tip: atip, kind: "ant" });
    }
  });

  let antD = "";
  let antStarted = false;
  nvda.forEach((p, i) => {
    const ant = antByDate.get(p.date);
    if (!ant) return;
    const x = xAt(i);
    const y = yAt(ant.close);
    antD += `${antStarted ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)} `;
    antStarted = true;
  });

  const yTicks = 4;
  let grid = "";
  for (let t = 0; t <= yTicks; t++) {
    const v = minY + ((maxY - minY) * t) / yTicks;
    const y = yAt(v);
    grid += `<line x1="${pl}" y1="${y.toFixed(1)}" x2="${W - pr}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>`;
    grid += `<text x="${pl - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="9" fill="rgba(255,255,255,0.45)">$${v.toFixed(0)}</text>`;
  }

  const step = Math.max(1, Math.floor(nvda.length / 5));
  let xLabels = "";
  nvda.forEach((p, i) => {
    if (i % step !== 0 && i !== nvda.length - 1) return;
    const x = xAt(i);
    xLabels += `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="9" fill="rgba(255,255,255,0.45)">${escapeHtml(p.date.slice(5))}</text>`;
  });

  const dots = markers
    .map((m, idx) => {
      const fill = m.kind === "ant" ? "#d6af63" : "#5ebdad";
      return `<circle class="traj-dot" data-traj-idx="${idx}" cx="${m.x.toFixed(1)}" cy="${m.y.toFixed(1)}" r="3.5" fill="${fill}" stroke="#091423" stroke-width="1.5" tabindex="0"><title>${escapeHtml(m.tip)}</title></circle>`;
    })
    .join("");

  return `<svg class="trajectory-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="NVDA and ANT daily closes, Nov–Dec 2026">
    ${grid}
  <path d="${nvdaD.trim()}" fill="none" stroke="#5ebdad" stroke-width="2.25"/>
  <path d="${antD.trim()}" fill="none" stroke="#d6af63" stroke-width="2" stroke-dasharray="5 4"/>
  ${dots}
  ${xLabels}
</svg>`;
}

function wireTrajectoryHover(host, series) {
  const hover = host.querySelector("#trajectory-hover");
  const svg = host.querySelector(".trajectory-svg");
  if (!hover || !svg) return;
  const nvda = series?.nvda || [];
  const antByDate = new Map((series?.ant || []).map((p) => [p.date, p]));
  const tips = [];
  nvda.forEach((p) => {
    tips.push(`${p.date} · NVDA $${p.close.toFixed(2)}${p.marker ? ` — ${p.marker}` : ""}`);
    const a = antByDate.get(p.date);
    if (a) tips.push(`${p.date} · ANT $${a.close.toFixed(2)}${a.label ? ` — ${a.label}` : ""}`);
  });
  const defaultTip = series?.note || "Hover a point for verified closing prices.";
  hover.textContent = defaultTip;
  host.querySelectorAll(".traj-dot").forEach((dot) => {
    const idx = Number(dot.getAttribute("data-traj-idx"));
    const show = () => {
      hover.textContent = tips[idx] || defaultTip;
    };
    dot.addEventListener("mouseenter", show);
    dot.addEventListener("focus", show);
  });
}

function renderTimelineFilters(phases, tracks, phaseFilter, trackFilter) {
  const phaseChips = ["All", ...phases]
    .map(
      (p) =>
        `<button type="button" class="filter-chip" data-tl-phase="${escapeHtml(p)}" aria-pressed="${p === phaseFilter ? "true" : "false"}">${escapeHtml(p)}</button>`
    )
    .join("");
  const trackChips = ["All", ...tracks]
    .map(
      (t) =>
        `<button type="button" class="filter-chip" data-tl-track="${escapeHtml(t)}" aria-pressed="${t === trackFilter ? "true" : "false"}">${escapeHtml(t)}</button>`
    )
    .join("");
  return `<div class="timeline-filters">
    <div class="filter-row"><span class="filter-label">Phase</span>${phaseChips}</div>
    <div class="filter-row"><span class="filter-label">Track</span>${trackChips}</div>
  </div>`;
}

function wireTimelineFilters(host) {
  host.querySelectorAll("[data-tl-phase]").forEach((btn) => {
    btn.onclick = () => {
      state.timelinePhaseFilter = btn.getAttribute("data-tl-phase") || "All";
      if (state.issue) renderReading(state.issue);
    };
  });
  host.querySelectorAll("[data-tl-track]").forEach((btn) => {
    btn.onclick = () => {
      state.timelineTrackFilter = btn.getAttribute("data-tl-track") || "All";
      if (state.issue) renderReading(state.issue);
    };
  });
}

function timelineItemHtml(r, frozenAttr) {
  const slug = trackSlug(r.track);
  const rid = escapeHtml(r.id || r.tag);
  const rtag = escapeHtml(r.tag || "");
  const tags = (r.evidenceTags || [])
    .map(
      (ev) =>
        `<button type="button" class="ev-jump-btn" data-ev-jump="${escapeHtml(ev)}" title="Open ${escapeHtml(ev)} in Evidence tab">${escapeHtml(ev)}</button>`
    )
    .join(" ");
  const extras = Array.isArray(r.additionalUrls) ? r.additionalUrls : [];
  const extraUrls = extras
    .map((item) => {
      const label = item?.label ? `${escapeHtml(item.label)}: ` : "";
      return `${label}${safeUrlHtml(item?.url)}`;
    })
    .join("<br/>");
  return `<article class="timeline-item track-${slug}">
    <div class="reading-card-head">
      <div>
        <span class="timeline-date">${escapeHtml(r.date || "—")}</span>
        <span class="tag">${escapeHtml(r.tag)}</span>
        <span class="${statusBadgeClass(r.status)}">${escapeHtml(r.status || "Unverified")}</span>
        <span class="tag track-pill track-${slug}">${escapeHtml(r.track || "—")}</span>
      </div>
      <div class="reading-card-actions">
        <button type="button" class="btn tiny" data-edit-reading="${rid}"${frozenAttr}>Edit</button>
        <button type="button" class="btn tiny danger" data-delete-reading="${rid}" data-reading-tag="${rtag}"${frozenAttr}>Delete</button>
      </div>
    </div>
    <h4>${escapeHtml(r.title)}</h4>
    <p class="timeline-summary">${escapeHtml(r.summary || "")}</p>
    ${r.marketNote ? `<div class="timeline-market-note">${escapeHtml(r.marketNote)}</div>` : ""}
    ${r.epistemicNote ? `<p class="timeline-epistemic">${escapeHtml(r.epistemicNote)}</p>` : ""}
    <div class="timeline-meta">
      ${r.source ? `<span>Source: ${escapeHtml(r.source)}</span>` : ""}
      ${r.url ? `<span>${safeUrlHtml(r.url)}</span>` : ""}
      ${extraUrls ? `<span>${extraUrls}</span>` : ""}
      ${tags ? `<span>Evidence: ${tags}</span>` : ""}
    </div>
  </article>`;
}

function renderTimelinePanel(issue, reading, host) {
  const frozenAttr = issue.graph_frozen ? ' disabled title="Unfreeze graph to edit"' : "";
  const market = reading.marketSeries || null;
  const phases = state.meta?.timelinePhases || ["Precursors", "Core event", "Aftermath"];
  const tracks = state.meta?.timelineTracks || [
    "Nvidia / Jensen",
    "Anthropic IPO & Shares",
    "Policy & Investigations",
    "Market & Price",
    "Media & Commentary",
  ];
  const allRows = [...(reading.timeline || [])];
  if (!allRows.length) {
    host.innerHTML = `<div class="reading-empty"><h4>Map the case in time.</h4><p>Load the Jensen/Nvidia fixture or use + Add timeline event to place precursors, the core window, and aftermath alongside co-events (Anthropic IPO, founder sales, NVDA/ANT prices).</p></div>`;
    return;
  }

  let items = [...allRows];
  items.sort(
    (a, b) =>
      parseTimelineSortKey(a.date).localeCompare(parseTimelineSortKey(b.date)) ||
      String(a.tag || "").localeCompare(String(b.tag || ""))
  );
  const phaseFilter = state.timelinePhaseFilter || "All";
  const trackFilter = state.timelineTrackFilter || "All";
  if (phaseFilter !== "All") items = items.filter((t) => t.phase === phaseFilter);
  if (trackFilter !== "All") items = items.filter((t) => t.track === trackFilter);

  const kpis = market ? renderMarketKpis(market) : "";
  const trajectory = market
    ? `<section class="trajectory-card">
    <div class="trajectory-head">
      <h5>Share-price trajectory (verified closes)</h5>
      <div class="trajectory-legend">
        <span class="legend-item"><span class="legend-swatch nvda"></span> NVDA</span>
        <span class="legend-item"><span class="legend-swatch ant"></span> ANT (IPO window)</span>
      </div>
    </div>
    <div class="trajectory-svg-wrap">${buildTrajectorySvg(market)}</div>
    <div class="trajectory-hover" id="trajectory-hover"></div>
    <p class="trajectory-caption">${escapeHtml(market.note || "Co-occurrence on the calendar does not imply causation.")}</p>
  </section>`
    : "";
  const founders = market ? renderFounderBox(market) : "";
  const filters = renderTimelineFilters(phases, tracks, phaseFilter, trackFilter);

  const grouped = Object.fromEntries(phases.map((p) => [p, []]));
  for (const t of items) {
    const ph = phases.includes(t.phase) ? t.phase : "Core event";
    if (!grouped[ph]) grouped[ph] = [];
    grouped[ph].push(t);
  }

  let spine = "";
  for (const ph of phases) {
    const list = grouped[ph] || [];
    if (!list.length) continue;
    spine += `<section class="timeline-phase-group">
      <div class="timeline-phase-heading"><h5>${escapeHtml(ph)}</h5><span>${list.length} event${list.length === 1 ? "" : "s"}</span></div>
      <div class="timeline-spine">${list.map((r) => timelineItemHtml(r, frozenAttr)).join("")}</div>
    </section>`;
  }

  if (!spine) {
    host.innerHTML = `${kpis}${trajectory}${founders}${filters}<p class="muted">No events match the current filters (${allRows.length} total on this case).</p>`;
  } else {
    host.innerHTML = `${kpis}${trajectory}${founders}${filters}${spine}`;
  }

  wireTimelineFilters(host);
  if (market) wireTrajectoryHover(host, market);
  host.querySelectorAll("[data-ev-jump]").forEach((btn) => {
    btn.onclick = () => jumpToEvidence(btn.getAttribute("data-ev-jump"));
  });
  host.querySelectorAll("[data-edit-reading]").forEach((btn) => {
    btn.onclick = () => openReadingEditor("timeline", "edit", btn.getAttribute("data-edit-reading"));
  });
  host.querySelectorAll("[data-delete-reading]").forEach((btn) => {
    btn.onclick = () =>
      deleteReadingItem(
        "timeline",
        btn.getAttribute("data-delete-reading"),
        btn.getAttribute("data-reading-tag")
      );
  });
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
    timeline: [],
    marketSeries: null,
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
  if (requireSignIn()) return;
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
  if (!state.issue || requireSignIn()) return;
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
    timeline: isEdit ? `Edit timeline ${existing.tag}` : "Add timeline event",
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
  } else if (ed.kind === "timeline") {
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
    const phases = state.meta?.timelinePhases || ["Precursors", "Core event", "Aftermath"];
    const tracks = state.meta?.timelineTracks || [
      "Nvidia / Jensen",
      "Anthropic IPO & Shares",
      "Policy & Investigations",
      "Market & Price",
      "Media & Commentary",
    ];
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
        <label>Event date *
          <input name="date" required value="${escapeHtml(existing?.date || "")}" placeholder="e.g. 2026-11-20" />
        </label>
        <label>Phase
          <select name="phase">${selectOptionsHtml(phases, existing?.phase || "Core event")}</select>
        </label>
        <label>Track
          <select name="track">${selectOptionsHtml(tracks, existing?.track || "Nvidia / Jensen")}</select>
        </label>
        <label>Verification status
          <select name="status">${selectOptionsHtml(statuses, existing?.status || "Unverified")}</select>
        </label>
        <label class="span-2">Headline *
          <textarea name="title" required rows="2" placeholder="What happened (fact-first headline)">${escapeHtml(existing?.title || "")}</textarea>
        </label>
        <label class="span-2">Summary (facts vs commentary)
          <textarea name="summary" rows="4" placeholder="Verified actions, filings, prices; separate unverified commentary…">${escapeHtml(existing?.summary || "")}</textarea>
        </label>
        <label>Source label
          <input name="source" value="${escapeHtml(existing?.source || "")}" placeholder="Outlet, filing, or speaker" />
        </label>
        <label class="span-2">Primary URL
          <input name="url" value="${escapeHtml(existing?.url || "")}" placeholder="https://…" />
        </label>
        <label class="span-2">Market / price note (optional)
          <textarea name="marketNote" rows="2" placeholder="NVDA/ANT move on this date, volumes…">${escapeHtml(existing?.marketNote || "")}</textarea>
        </label>
        <label class="span-2">Epistemic note (optional)
          <textarea name="epistemicNote" rows="2" placeholder="Co-occurrence ≠ causation; what remains unverified…">${escapeHtml(existing?.epistemicNote || "")}</textarea>
        </label>
        <div class="span-2">
          <label>Linked evidence tags</label>
          <div class="checkbox-group">${evChecks}</div>
        </div>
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
    } else if (ed.kind === "timeline") {
      payload = {
        date: fd.get("date"),
        phase: fd.get("phase"),
        track: fd.get("track"),
        title: fd.get("title"),
        summary: fd.get("summary"),
        status: fd.get("status"),
        source: fd.get("source"),
        url: fd.get("url"),
        marketNote: fd.get("marketNote"),
        epistemicNote: fd.get("epistemicNote"),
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
    timeline: "Case timeline (Precursors → Core event → Aftermath)",
    perspectives: "Competing perspectives",
    questions: "Open questions",
  };
  const addLabels = {
    evidence: "+ Add evidence",
    timeline: "+ Add timeline event",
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
    counts.textContent = `E ${(reading.evidence || []).length} · T ${(reading.timeline || []).length} · P ${(reading.perspectives || []).length} · Q ${(reading.questions || []).length}`;
  }
  $$("#reading-tabs [data-reading-tab]").forEach((btn) => {
    btn.setAttribute("aria-pressed", btn.dataset.readingTab === tab ? "true" : "false");
  });

  renderReadingEditor(issue, reading);

  const host = $("#reading-records");
  if (tab === "timeline") {
    renderTimelinePanel(issue, reading, host);
    return;
  }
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
        (r) => `<article class="reading-record" data-evidence-tag="${escapeHtml(r.tag)}">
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
  applyAccess(state.workspace);
  setLlmPill(state.workspace.llmMode);
  if (state.workspace.store) setStorePill(state.workspace.store);
}

async function loadIssue(id) {
  state.readingEditor = null;
  const data = await api(`/api/issue/${id || ""}`);
  state.issue = data.issue;
  applyAccess(data.readOnly ? data : state.workspace);
  if (data.trustBanner) $("#trust-banner").textContent = data.trustBanner;
  setLlmPill(data.llmMode);
  $("#mode-strip").innerHTML = state.readOnly
    ? "<strong>Signed out</strong> — seeded Jensen case is read-only. Sign in to edit. Collect, Compare, and Challenge send this case to the configured model."
    : `<strong>${escapeHtml(
        data.llmMode === "live" ? "Live model" : "SAMPLE / offline"
      )}</strong> — intelligence runs server-side. Collect, Compare, and Challenge send this case to the configured model.`;
  renderIssue();
}

async function selectIssue(id) {
  if (requireSignIn()) return;
  await api(`/api/issue/${id}/select`, { method: "POST", body: "{}" });
  await refreshWorkspace();
  await loadIssue(id);
}

async function acceptProposal(propId) {
  if (requireSignIn()) return;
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
  if (requireSignIn()) return;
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
  if (requireSignIn()) return;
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
  if (requireSignIn()) return;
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
  if (requireSignIn()) return;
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
  if (!state.issue || requireSignIn()) return;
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
  if (requireSignIn()) return;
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
  if (requireSignIn()) return;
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
  if (requireSignIn()) return;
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
  if (requireSignIn()) return;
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
