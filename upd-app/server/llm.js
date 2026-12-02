/**
 * Server-side LLM client. Uses OPENAI_API_KEY when set.
 * Otherwise returns a clearly labeled SAMPLE / offline deterministic mock.
 */

import { VIEW_FRAMES } from "./ontology.js";

const MAX_CALLS_PER_HOUR = Number(process.env.UPD_LLM_HOURLY_CAP || 40);

let windowStart = Date.now();
let windowCount = 0;

export function llmMode() {
  if ((process.env.OPENAI_API_KEY || "").trim()) return "live";
  return "sample";
}

export function checkRateLimit() {
  const now = Date.now();
  if (now - windowStart > 60 * 60 * 1000) {
    windowStart = now;
    windowCount = 0;
  }
  if (windowCount >= MAX_CALLS_PER_HOUR) {
    return { ok: false, remaining: 0, limit: MAX_CALLS_PER_HOUR };
  }
  windowCount += 1;
  return {
    ok: true,
    remaining: MAX_CALLS_PER_HOUR - windowCount,
    limit: MAX_CALLS_PER_HOUR,
  };
}

function graphSummary(issue) {
  const reading = issue.reading || {};
  return {
    title: issue.title,
    brief: issue.brief,
    is_synthetic: issue.is_synthetic,
    evidence: (reading.evidence || []).slice(0, 30).map((e) => ({
      tag: e.tag,
      status: e.status,
      claim: e.claim,
      passage: e.passage ? e.passage.slice(0, 400) : "",
      source: e.source || "",
      eventDate: e.eventDate || "",
      notes: e.notes ? e.notes.slice(0, 250) : "",
    })),
    perspectives: (reading.perspectives || []).slice(0, 20).map((p) => ({
      tag: p.tag,
      lens: p.lens,
      title: p.title,
      mechanism: p.mechanism ? p.mechanism.slice(0, 300) : "",
      assumptions: p.assumptions ? p.assumptions.slice(0, 250) : "",
      evidenceTags: p.evidenceTags || [],
    })),
    openQuestions: (reading.questions || []).slice(0, 20).map((q) => ({
      tag: q.tag,
      status: q.status,
      priority: q.priority,
      question: q.question,
      answer: q.answer ? q.answer.slice(0, 250) : "",
    })),
    timeline: (reading.timeline || []).slice(0, 30).map((t) => ({
      tag: t.tag,
      date: t.date,
      phase: t.phase,
      track: t.track,
      status: t.status,
      title: t.title,
      marketNote: t.marketNote ? t.marketNote.slice(0, 180) : "",
    })),
    entities: (issue.entities || []).map((e) => ({
      id: e.id,
      type: e.type,
      label: e.label,
    })),
    events: (issue.events || []).map((e) => ({
      id: e.id,
      type: e.type,
      label: e.label,
      date: e.date,
    })),
    relations: (issue.relations || []).map((r) => ({
      id: r.id,
      type: r.type,
      from: r.from,
      to: r.to,
      grade: r.grade,
    })),
  };
}

/** High-quality deterministic mock — never pretends to be a live model. */
export function mockIntelligence(task, issue) {
  const summary = graphSummary(issue);
  const syntheticNote = issue.is_synthetic
    ? "All content below is SAMPLE / offline mock over a HYPOTHETICAL synthetic fixture — not live model output, not verified intelligence."
    : "SAMPLE / offline mock — OPENAI_API_KEY unset. Proposals stay grade P until evidence-bound.";

  if (task === "views") {
    const views = {};
    for (const frame of VIEW_FRAMES) {
      views[frame] = mockView(frame, summary, syntheticNote);
    }
    return {
      mode: "sample",
      label: "SAMPLE / offline mode",
      syntheticNote,
      views,
    };
  }

  if (task === "expand") {
    return {
      mode: "sample",
      label: "SAMPLE / offline mode",
      syntheticNote,
      proposals: [
        {
          kind: "relation",
          type: "co_occurs",
          from: summary.events[0]?.id || "ev_unknown",
          to: summary.events[1]?.id || "ev_unknown",
          grade: "P",
          rationale:
            "Mock expansion prefers co_occurs over causal language when two dated events share a narrative window.",
          requiresHuman: false,
        },
        {
          kind: "relation",
          type: "alleged_motive",
          from: summary.entities.find((e) => e.type === "Claim")?.id || "claim_motive",
          to: summary.events[0]?.id || "ev_unknown",
          grade: "P",
          rationale:
            "Motive attributions remain proposals (P). ReviewGate must approve any stronger reading.",
          requiresHuman: true,
        },
        {
          kind: "entity",
          type: "Document",
          label: "Proposed allowlisted filing extract (mock)",
          grade: "P",
          rationale: "Would need a real primary URL/hash before grade A/B.",
          requiresHuman: false,
        },
      ],
    };
  }

  if (task === "compose") {
    const cites = (summary.relations || []).slice(0, 5);
    const paragraphs = [
      {
        text: `Working perspective on “${summary.title}”: the graph currently separates supply constraints from media co-occurrence. Absence timing and associate trade timing precede a political calendar marker, but that ordering alone does not establish motive.`,
        citations: cites.filter((r) => r.type === "precedes").map((r) => r.id),
        grades: ["A", "B"],
      },
      {
        text: `A separate disappearance event enters the same media cluster as a market announcement. Default typing stays co_occurs (grade C/B). Collapsing this into caused would be coincidence-as-causation and must be rejected or held at ReviewGate.`,
        citations: cites.filter((r) => r.type === "co_occurs").map((r) => r.id),
        grades: ["B", "C"],
      },
      {
        text: `Physical/logistics threads (H-class delayed in HK; regulatory-style block into CN; domestic rival schedule) are constraint apertures — useful for Thought Leaders watching what cannot move — and should not be narratively fused with personal-status claims without A-grade sources.`,
        citations: cites
          .filter((r) => r.type === "supply_constraint" || r.type === "regulatory_block")
          .map((r) => r.id),
        grades: ["B"],
      },
      {
        text: `Not established: a single orchestrating motive linking all threads. Alleged_motive edges remain capped and proposal-graded until a named human upgrades them.`,
        citations: cites.filter((r) => r.type === "alleged_motive").map((r) => r.id),
        grades: ["C", "P"],
      },
    ];
    return {
      mode: "sample",
      label: "SAMPLE / offline mode",
      syntheticNote,
      draft: {
        title: `Perspective draft — ${summary.title}`,
        status: "proposal",
        paragraphs,
        stopFlags: [
          "Causal verbs locked; no co_occurs → caused auto-promotion",
          issue.is_synthetic ? "Fixture is_synthetic=true" : null,
        ].filter(Boolean),
      },
    };
  }

  return { mode: "sample", label: "SAMPLE / offline mode", syntheticNote, error: "Unknown task" };
}

function mockView(frame, summary, syntheticNote) {
  const base = { frame, mode: "sample", syntheticNote, questions: [], gaps: [], expansions: [] };
  switch (frame) {
    case "Actors":
      return {
        ...base,
        questions: [
          "Which Person/Org must act for the supply constraint to matter commercially?",
          "Who gains or loses if H-class units remain delayed in HK?",
          "Is Associate Beta a decision-maker or a timing confounder only?",
        ],
        gaps: ["No A-grade ownership edge for Associate Beta beyond synthetic role."],
        expansions: ["Propose participates_in edges only where role is documented."],
      };
    case "Timeline":
      return {
        ...base,
        questions: [
          "What strictly precedes what with dated primary sources?",
          "Which pairs are only co_occurs in the same media window?",
          "Does announcement timing create an apparent connection the ops dates do not support?",
        ],
        gaps: ["Operational delay start vs announcement date not separately evidenced in fixture."],
        expansions: ["Keep new temporal edges as precedes or co_occurs; never caused from the LLM."],
      };
    case "Incentive":
      return {
        ...base,
        questions: [
          "Which motives are alleged vs stated_policy with primary quotes?",
          "What would a Thought Leader confuse if alleged_motive is read as fact?",
        ],
        gaps: ["No stated_policy primary quote in the synthetic graph."],
        expansions: ["Any motive edge stays ≤C / P until human ReviewGate."],
      };
    case "Constraint":
      return {
        ...base,
        questions: [
          "What physically cannot move (supply_constraint)?",
          "What legally cannot move (regulatory_block)?",
          "Does the AscendRival schedule change the constraint or only the narrative?",
        ],
        gaps: ["Export-license text is illustrative only in the fixture."],
        expansions: ["Bind constraint edges to Document nodes before upgrading grades."],
      };
    case "Counterfactual":
      return {
        ...base,
        questions: [
          "What single dated record would falsify a unified causal story?",
          "If disappearance timing is removed, does the supply story still stand?",
          "What rival explanation remains after dropping alleged_motive?",
        ],
        gaps: ["Rival independent-cause account not yet lodged as contradicts edges."],
        expansions: ["Propose contradicts edges as grade P for human review."],
      };
    case "Audience":
      return {
        ...base,
        questions: [
          "What should a Thought Leader watch next week vs decide this quarter?",
          "Which claims must stay labeled ‘not established’ in any external brief?",
        ],
        gaps: ["No client engagement link yet (SIOS bridge is later)."],
        expansions: ["Composer must cite relation ids on every assertive paragraph."],
      };
    default:
      return base;
  }
}

export async function runIntelligence(task, issue) {
  const mode = llmMode();
  if (mode === "sample") {
    return mockIntelligence(task, issue);
  }

  const limit = checkRateLimit();
  if (!limit.ok) {
    return {
      ...mockIntelligence(task, issue),
      mode: "sample",
      label: "SAMPLE / rate-limited fallback",
      syntheticNote: `Live LLM capped at ${limit.limit}/hour. Serving deterministic SAMPLE mock.`,
      rateLimited: true,
    };
  }

  try {
    const live = await callOpenAI(task, issue);
    return { ...live, mode: "live", label: "Live model", rateRemaining: limit.remaining };
  } catch (err) {
    const fallback = mockIntelligence(task, issue);
    return {
      ...fallback,
      mode: "sample",
      label: "SAMPLE / offline mode (live call failed)",
      syntheticNote: `${fallback.syntheticNote} Live error: ${err.message}`,
      liveError: err.message,
    };
  }
}

async function callOpenAI(task, issue) {
  const summary = graphSummary(issue);
  const system = `You are the Unique Perspective Developer extract/view assistant for Bradbury Consulting.
Rules:
- Propose only typed ontology edges from: co_occurs, precedes, participates_in, owns_or_controls, supply_constraint, regulatory_block, competes_with, stated_policy, alleged_motive, explains, caused, contradicts, same_as, alias_of.
- Prefer co_occurs/precedes over alleged_motive/caused.
- All LLM output is proposal grade P until evidence-bound. Never claim you verified sources.
- Never promote co_occurs to caused. Causal language is human-only.
- If issue.is_synthetic is true, remind that the graph is hypothetical.
- Return compact JSON only.`;

  let user;
  if (task === "views") {
    user = `Given this IssueGraph JSON, produce parallel Socratic frames for Actors, Timeline, Incentive, Constraint, Counterfactual, Audience.
Return JSON: { "views": { "<Frame>": { "questions": string[], "gaps": string[], "expansions": string[] } } }
Graph: ${JSON.stringify(summary)}`;
  } else if (task === "expand") {
    user = `Propose up to 5 typed ontology expansions (entities/events/relations) as grade P proposals. Prefer non-causal types.
Return JSON: { "proposals": [ { "kind": "entity"|"event"|"relation", "type": string, "from"?: string, "to"?: string, "label"?: string, "grade": "P", "rationale": string, "requiresHuman": boolean } ] }
Graph: ${JSON.stringify(summary)}`;
  } else if (task === "compose") {
    user = `Compose a perspective draft with citation relation ids from the graph. Mark what is not established. Do not invent A-grade facts. No causal collapse of co_occurs.
Return JSON: { "draft": { "title": string, "status": "proposal", "paragraphs": [ { "text": string, "citations": string[], "grades": string[] } ], "stopFlags": string[] } }
Graph: ${JSON.stringify(summary)}
Brief: ${issue.brief}`;
  } else {
    throw new Error(`Unknown task ${task}`);
  }

  const apiKey = (process.env.OPENAI_API_KEY || "").trim();
  const model = (process.env.OPENAI_MODEL || "gpt-4o-mini").trim() || "gpt-4o-mini";
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(45_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`OpenAI HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content || "{}";
  const parsed = JSON.parse(content);

  if (task === "views") {
    return {
      views: parsed.views || {},
      syntheticNote: issue.is_synthetic
        ? "Live model over synthetic fixture — still hypothetical, not verified intelligence."
        : undefined,
    };
  }
  if (task === "expand") {
    const proposals = (parsed.proposals || []).map((p) => ({
      ...p,
      grade: "P",
    }));
    return { proposals };
  }
  if (task === "compose") {
    return { draft: parsed.draft };
  }
  return parsed;
}
