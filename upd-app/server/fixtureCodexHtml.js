/**
 * Seed from uploaded offline Unique Perspective HTML
 * (`uploads/unique-perspective.html` embedded workspace).
 *
 * Active case: Jensen Huang / Nvidia / China GPU ecosystem controversy.
 * All evidence in the source is Unverified; perspectives have empty evidenceIds.
 * Map into UPD Claims / Documents / Announcements + non-causal edges only.
 * Recorded claims ≠ verified intelligence.
 */

import { randomUUID } from "crypto";

function id(prefix) {
  return `${prefix}_${randomUUID().slice(0, 8)}`;
}

export const CODEX_HTML_TRUST_BANNER =
  "Imported from offline Unique Perspective HTML — recorded claims and proposed explanations, not independent verification. Unverified evidence stays unverified.";

const QUESTION =
  "Why did the controversy surrounding Jensen Huang’s engagement with China develop in the way it did?\n\nSpecifically, I want to understand which combination of US national-security policy, commercial competition, political messaging, media incentives, Chinese industrial policy, and Jensen Huang’s own public statements shaped the criticism of him and Nvidia.\n\nThe inquiry should distinguish documented coordination from ordinary similarity in viewpoints. It should also separate criticism of Nvidia’s commercial strategy from claims that Jensen Huang personally acted against US interests.";

const NOTES = `Initial hypothesis: Some criticism may have been promoted by US national-security advocates who believe Nvidia’s commercial engagement with China weakens export controls or accelerates Chinese technological development.

However, describing this as a coordinated “psywar” goes beyond the evidence currently recorded. Similar criticism could arise independently because policymakers, security researchers, competitors, commentators, and media organisations have overlapping incentives.

Key uncertainties:
1. What specific event or statement triggered the controversy?
2. Which individuals or organisations first advanced the criticism?
3. Was there evidence of coordination, or only repeated framing?
4. Which claims were factual, which were opinion, and which were speculation?
5. Did Nvidia’s competitors or commercial beneficiaries influence the narrative?
6. How did Chinese state and commercial messaging respond?
7. Did coverage omit context concerning export-control compliance or Nvidia’s legal obligations?

Correction rule: Replace the initial hypothesis if reliable evidence better supports a regulatory, commercial, political, or media-driven explanation.`;

const E01_CLAIM = "China hawks are behind the psywar against Jensen.";

const E02_CLAIM = `E01 — Unverified hypothesis

Claim:
Some US national-security advocates may have amplified criticism of Jensen Huang and Nvidia because they regard Nvidia’s China strategy as conflicting with US technology-containment objectives.

Current support:
No direct evidence of central coordination has yet been documented in this case.

What would support the claim:
Contemporaneous communications, campaign documents, coordinated briefing materials, funding disclosures, identical non-public talking points, or credible on-record testimony showing organised activity.

What would weaken the claim:
Evidence that criticism arose independently from public statements, established export-control positions, normal reporting, or unrelated commercial and political incentives.

Status:
Open and unverified. Do not present as a finding.`;

const PERSPECTIVES = [
  {
    tag: "P01",
    title: "China hawks want to get rid of Jensen to stop him selling GPUs to China.",
    lens: "Regulation",
    mechanism: "Hawks worked with NYT and Anthropic on the campaign.",
    assumptions: "Assumes organised campaign activity; source HTML linked no evidence ids.",
    against: "No contemporaneous coordination evidence recorded in the offline case.",
    change: "Primary documents or credible testimony establishing organised activity — or clear independent-origin evidence.",
  },
  {
    tag: "P02",
    title:
      "The criticism was primarily a genuine policy response. Nvidia’s products are strategically important, and Jensen Huang’s public advocacy may have conflicted with the preferences of officials and analysts who favour tighter controls on advanced computing technology.",
    lens: "Industrial constraints",
    mechanism:
      "The criticism was primarily a genuine policy response. Nvidia’s products are strategically important, and Jensen Huang’s public advocacy may have conflicted with the preferences of officials and analysts who favour tighter controls on advanced computing technology.",
    assumptions: "",
    against: "",
    change: "",
  },
  {
    tag: "P03",
    title:
      "Competitors, investors, customers, or other affected industries may have benefited from weakening Nvidia’s position, changing export rules, or shaping expectations about Nvidia’s access to the Chinese market.",
    lens: "Commercial incentives",
    mechanism:
      "Competitors, investors, customers, or other affected industries may have benefited from weakening Nvidia’s position, changing export rules, or shaping expectations about Nvidia’s access to the Chinese market.",
    assumptions: "",
    against: "",
    change: "",
  },
  {
    tag: "P04",
    title:
      "The dispute may have been intensified by attention-driven reporting. Personal conflict centred on a prominent chief executive is easier to communicate than the technical details of semiconductor controls, product thresholds, and supply-chain policy.",
    lens: "Information quality",
    mechanism:
      "The dispute may have been intensified by attention-driven reporting. Personal conflict centred on a prominent chief executive is easier to communicate than the technical details of semiconductor controls, product thresholds, and supply-chain policy.",
    assumptions: "",
    against: "",
    change: "",
  },
  {
    tag: "P05",
    title:
      "Politicians and policy advocates may have used Jensen Huang as a visible symbol in a broader contest over China policy, even without any centrally organised campaign against him.",
    lens: "Political incentives",
    mechanism:
      "Politicians and policy advocates may have used Jensen Huang as a visible symbol in a broader contest over China policy, even without any centrally organised campaign against him.",
    assumptions: "",
    against: "",
    change: "",
  },
  {
    tag: "P06",
    title:
      "Jensen Huang’s statements may have been interpreted more negatively because Nvidia did not clearly separate its commercial interests, legal compliance obligations, and wider arguments about the effectiveness of export controls.",
    lens: "Information quality",
    mechanism:
      "Jensen Huang’s statements may have been interpreted more negatively because Nvidia did not clearly separate its commercial interests, legal compliance obligations, and wider arguments about the effectiveness of export controls.",
    assumptions: "",
    against: "",
    change: "",
  },
  {
    tag: "P07",
    title:
      "Chinese official or commercial actors may also have selectively amplified Jensen Huang’s comments to argue that US export controls are ineffective or economically self-defeating.",
    lens: "Political incentives",
    mechanism:
      "Chinese official or commercial actors may also have selectively amplified Jensen Huang’s comments to argue that US export controls are ineffective or economically self-defeating.",
    assumptions: "",
    against: "",
    change: "",
  },
];

const OPEN_QUESTIONS = [
  {
    tag: "Q01",
    question: "What exact incident is being called the “Jensen affair,” and when did it begin?",
    frames: ["Timeline", "Actors"],
  },
  {
    tag: "Q02",
    question: "What did Jensen Huang say in full, rather than in isolated quotations?",
    frames: ["Timeline", "Information quality"],
  },
  {
    tag: "Q03",
    question: "Who first framed the incident as a national-security or loyalty issue?",
    frames: ["Actors", "Audience"],
  },
  {
    tag: "Q04",
    question: "Which organisations repeated that framing, and did they cite one another?",
    frames: ["Actors", "Timeline"],
  },
  {
    tag: "Q05",
    question:
      "Is there direct evidence of coordination between commentators, officials, lobbying organisations, or competitors?",
    frames: ["Counterfactual", "Actors"],
  },
  {
    tag: "Q06",
    question: "Who had a commercial, political, or institutional interest in each interpretation?",
    frames: ["Incentive", "Audience"],
  },
  {
    tag: "Q07",
    question: "Which predictions made by the critics were subsequently confirmed or disproved?",
    frames: ["Counterfactual", "Timeline"],
  },
  {
    tag: "Q08",
    question:
      "What evidence would distinguish an organised campaign from independent actors responding to the same event?",
    frames: ["Counterfactual", "Constraint"],
  },
  {
    tag: "Q09",
    question:
      "How did Nvidia’s disclosure obligations, export-control compliance, and China revenue exposure constrain its conduct?",
    frames: ["Constraint", "Incentive"],
  },
  {
    tag: "Q10",
    question: "What information, if discovered, would cause me to abandon my current hypothesis?",
    frames: ["Counterfactual", "Audience"],
  },
];

/** Build issue from unique-perspective.html embedded active case. */
export function buildCodexHtmlJensenFixture() {
  const issueId = id("issue");
  const now = new Date().toISOString();

  const entities = [
    {
      id: "html_ent_jensen",
      kind: "entity",
      type: "Person",
      label: "Jensen Huang",
      notes: "Nvidia CEO — actor in the controversy under inquiry. Not a verified judgment.",
      reading_role: "actor",
    },
    {
      id: "html_ent_nvidia",
      kind: "entity",
      type: "Organization",
      label: "Nvidia",
      notes: "GPU vendor with China commercial exposure under inquiry.",
      reading_role: "actor",
    },
    {
      id: "html_ent_anthropic",
      kind: "entity",
      type: "Organization",
      label: "Anthropic (named in P01 mechanism only)",
      notes:
        "Named only inside an unverified proposed mechanism in the offline HTML. Not established as a participant.",
      reading_role: "actor",
    },
    {
      id: "html_ent_nyt",
      kind: "entity",
      type: "Organization",
      label: "New York Times (named in P01 mechanism only)",
      notes:
        "Named only inside an unverified proposed mechanism in the offline HTML. Not established as a participant.",
      reading_role: "actor",
    },
    {
      id: "html_doc_workspace",
      kind: "entity",
      type: "Document",
      label: "Offline Unique Perspective HTML workspace export",
      notes: "Source: unique-perspective.html embedded case (exported 2026-12-01).",
      url: "synthetic://codex-html/unique-perspective.html",
      reading_role: "evidence",
    },
    {
      id: "html_claim_e01",
      kind: "entity",
      type: "Claim",
      label: E01_CLAIM,
      notes:
        "Imported evidence E01. Status Unverified. No passage, source, URL, or event/publication dates in the offline case.",
      reading_role: "evidence",
      evidence_tag: "E01",
      passage: "",
      source: "",
      status: "Unverified",
    },
    {
      id: "html_claim_e02",
      kind: "entity",
      type: "Claim",
      label: "Unverified hypothesis: national-security advocates may have amplified criticism",
      notes: E02_CLAIM,
      reading_role: "evidence",
      evidence_tag: "E02",
      passage: "",
      source: "",
      status: "Unverified",
    },
  ];

  for (const p of PERSPECTIVES) {
    entities.push({
      id: `html_claim_${p.tag.toLowerCase()}`,
      kind: "entity",
      type: "Claim",
      label: `Proposed explanation: ${p.title.slice(0, 160)}`,
      notes: [
        `Lens: ${p.lens}`,
        `Mechanism: ${p.mechanism}`,
        p.assumptions ? `Assumptions: ${p.assumptions}` : "",
        p.against ? `Against: ${p.against}` : "",
        p.change ? `What would change assessment: ${p.change}` : "",
        "Source HTML: evidenceIds empty — linking does not imply support.",
      ]
        .filter(Boolean)
        .join("\n"),
      reading_role: "perspective",
      perspective_tag: p.tag,
      lens: p.lens,
      mechanism: p.mechanism,
      assumptions: p.assumptions,
      against: p.against,
      change: p.change,
      evidenceTags: [],
    });
  }

  const events = [
    {
      id: "html_ev_controversy",
      kind: "event",
      type: "Announcement",
      label: "Public controversy / criticism cluster around Jensen Huang & Nvidia–China (undated)",
      date: "",
      notes:
        "Placeholder Announcement-class event. Exact incident and start date are NOT established (see Q01).",
      reading_role: "evidence",
    },
    {
      id: "html_ev_statements",
      kind: "event",
      type: "Announcement",
      label: "Jensen Huang public statements on China / export controls (full text not established)",
      date: "",
      notes: "Full quotations not recorded in offline case (see Q02). Do not invent passages.",
      reading_role: "evidence",
    },
  ];

  const relations = [
    {
      id: "html_rel_jensen_nvidia",
      type: "owns_or_controls",
      from: "html_ent_jensen",
      to: "html_ent_nvidia",
      grade: "B",
      evidence: "Public role attribution (CEO) — not a claim about the controversy’s cause.",
    },
    {
      id: "html_rel_jensen_controversy",
      type: "participates_in",
      from: "html_ent_jensen",
      to: "html_ev_controversy",
      grade: "C",
      evidence: "Named subject of the controversy in the offline case frame.",
    },
    {
      id: "html_rel_nvidia_controversy",
      type: "participates_in",
      from: "html_ent_nvidia",
      to: "html_ev_controversy",
      grade: "C",
      evidence: "Named subject of the controversy in the offline case frame.",
    },
    {
      id: "html_rel_jensen_statements",
      type: "participates_in",
      from: "html_ent_jensen",
      to: "html_ev_statements",
      grade: "C",
      evidence: "Case asks what he said in full; statements event is a placeholder until sourced.",
    },
    {
      id: "html_rel_doc_e01",
      type: "stated_policy",
      from: "html_doc_workspace",
      to: "html_claim_e01",
      grade: "C",
      evidence: "Document records the claim text only — not independent verification.",
    },
    {
      id: "html_rel_doc_e02",
      type: "stated_policy",
      from: "html_doc_workspace",
      to: "html_claim_e02",
      grade: "C",
      evidence: "Document records the hypothesis text; status remains open and unverified.",
    },
    {
      id: "html_rel_e01_controversy",
      type: "co_occurs",
      from: "html_claim_e01",
      to: "html_ev_controversy",
      grade: "C",
      evidence: "Unverified claim about the controversy. co_occurs ≠ caused. No source passage.",
    },
    {
      id: "html_rel_e02_controversy",
      type: "co_occurs",
      from: "html_claim_e02",
      to: "html_ev_controversy",
      grade: "C",
      evidence: "Unverified hypothesis co-located with the case frame. Not a finding.",
    },
    {
      id: "html_rel_e01_motive",
      type: "alleged_motive",
      from: "html_claim_e01",
      to: "html_ev_controversy",
      grade: "C",
      evidence:
        "Psywar/hawk attribution is alleged in E01. Max C; never auto-promote. Source case marks Unverified.",
    },
    {
      id: "html_rel_p01_e01",
      type: "co_occurs",
      from: "html_claim_p01",
      to: "html_claim_e01",
      grade: "P",
      evidence:
        "P01 thematically relates to E01. Source HTML evidenceIds were empty — link is for review only.",
    },
    {
      id: "html_rel_p01_e02",
      type: "co_occurs",
      from: "html_claim_p01",
      to: "html_claim_e02",
      grade: "P",
      evidence: "P01 vs refined E02 hypothesis. Linking does not imply support or causation.",
    },
    {
      id: "html_rel_p01_nyt",
      type: "co_occurs",
      from: "html_claim_p01",
      to: "html_ent_nyt",
      grade: "P",
      evidence: "P01 mechanism names NYT — unestablished participation. Grade P proposal only.",
    },
    {
      id: "html_rel_p01_anthropic",
      type: "co_occurs",
      from: "html_claim_p01",
      to: "html_ent_anthropic",
      grade: "P",
      evidence: "P01 mechanism names Anthropic — unestablished participation. Grade P proposal only.",
    },
    // Competing perspectives: pairwise contradicts at P among lead alternatives (not causal).
    {
      id: "html_rel_p01_p02",
      type: "contradicts",
      from: "html_claim_p01",
      to: "html_claim_p02",
      grade: "P",
      evidence: "Organised-campaign framing vs genuine-policy-response framing. Keep both alive.",
    },
    {
      id: "html_rel_p02_p03",
      type: "contradicts",
      from: "html_claim_p02",
      to: "html_claim_p03",
      grade: "P",
      evidence: "Policy-response vs commercial-incentive framings can diverge.",
    },
    {
      id: "html_rel_p01_p04",
      type: "contradicts",
      from: "html_claim_p01",
      to: "html_claim_p04",
      grade: "P",
      evidence: "Coordinated-campaign claim vs attention-driven reporting artifact.",
    },
    {
      id: "html_rel_p05_p01",
      type: "contradicts",
      from: "html_claim_p05",
      to: "html_claim_p01",
      grade: "P",
      evidence: "Symbolic politics without central campaign vs organised campaign.",
    },
    {
      id: "html_rel_statements_controversy",
      type: "co_occurs",
      from: "html_ev_statements",
      to: "html_ev_controversy",
      grade: "C",
      evidence: "Statements and controversy are co-present in the frame; timing not established.",
    },
  ];

  const reading = {
    frame: {
      title: "Jensen Huang, Nvidia, China and the GPU ecosystem controversy",
      question: QUESTION,
      notes: NOTES,
      helper: "Start with what you know. Keep what a source says separate from your proposed explanation.",
    },
    evidence: [
      {
        tag: "E01",
        claimId: "html_claim_e01",
        documentId: "html_doc_workspace",
        eventId: "html_ev_controversy",
        claim: E01_CLAIM,
        passage: "",
        source: "",
        status: "Unverified",
        notes: "No passage/source/dates in offline HTML. Do not present as a finding.",
      },
      {
        tag: "E02",
        claimId: "html_claim_e02",
        documentId: "html_doc_workspace",
        eventId: "html_ev_controversy",
        claim: E02_CLAIM,
        passage: "",
        source: "",
        status: "Unverified",
        notes: "Open and unverified hypothesis card from the offline case. Do not present as a finding.",
      },
    ],
    perspectives: PERSPECTIVES.map((p) => ({
      ...p,
      claimId: `html_claim_${p.tag.toLowerCase()}`,
      evidenceTags: [],
    })),
    questions: OPEN_QUESTIONS.map((q) => ({
      ...q,
      why: "Distinguishes organised coordination from independent similar viewpoints, and commercial-strategy criticism from personal-loyalty claims.",
      next: "Source primary statements, first-framing actors, and any coordination artefacts — or evidence of independent origin.",
      priority: "High",
      status: "Open",
    })),
  };

  const views = {
    Actors: {
      questions: [
        OPEN_QUESTIONS[2].question,
        OPEN_QUESTIONS[3].question,
        "Which actors besides national-security advocates appear if commercial or media incentives dominate?",
      ],
      gaps: [
        "First-framing individuals/organisations not identified.",
        "NYT and Anthropic appear only inside an unverified P01 mechanism.",
      ],
      expansions: [],
    },
    Timeline: {
      questions: [OPEN_QUESTIONS[0].question, OPEN_QUESTIONS[1].question, OPEN_QUESTIONS[6].question],
      gaps: [
        "Exact incident and start date not established.",
        "Full statements vs isolated quotations not recorded.",
      ],
      expansions: [],
    },
    Incentive: {
      questions: [OPEN_QUESTIONS[5].question, OPEN_QUESTIONS[8].question],
      gaps: [
        "Commercial, political, and institutional interests per interpretation are not evidenced yet.",
      ],
      expansions: [],
    },
    Constraint: {
      questions: [
        OPEN_QUESTIONS[8].question,
        "What export-control / disclosure constraints bound Nvidia’s and Huang’s public options?",
      ],
      gaps: ["Compliance and China-revenue constraints not bound as graded edges yet."],
      expansions: [],
    },
    Counterfactual: {
      questions: [
        OPEN_QUESTIONS[4].question,
        OPEN_QUESTIONS[7].question,
        OPEN_QUESTIONS[9].question,
      ],
      gaps: [
        "No direct coordination evidence recorded; psywar framing goes beyond current evidence (per working notes).",
        "Discriminating artefacts for organised campaign vs independent similarity are missing.",
      ],
      expansions: [],
    },
    Audience: {
      questions: [
        OPEN_QUESTIONS[5].question,
        "Who needs the distinction between documented coordination and ordinary viewpoint similarity?",
        OPEN_QUESTIONS[9].question,
      ],
      gaps: ["No ReviewGate-approved audience draft; perspectives remain proposed explanations."],
      expansions: [],
    },
  };

  const drafts = [
    {
      id: "draft_html_guardrail",
      title: "Perspective draft · Guardrail (from working notes)",
      mode: "fixture",
      label: "Imported case discipline — not an approved finding",
      stopFlags: [
        "UNVERIFIED EVIDENCE",
        "psywar framing exceeds recorded evidence",
        "caused/explains unused",
      ],
      paragraphs: [
        {
          text: "Working notes warn that describing criticism as a coordinated “psywar” goes beyond evidence currently recorded. Similar criticism could arise independently from overlapping incentives among policymakers, security researchers, competitors, commentators, and media organisations.",
          citations: ["html_claim_e02", "html_rel_e01_motive"],
          grades: ["C", "C"],
        },
        {
          text: "Correction rule from the offline case: replace the initial hypothesis if reliable evidence better supports a regulatory, commercial, political, or media-driven explanation. Keep competing perspectives alive until discriminating evidence arrives.",
          citations: ["html_claim_p02", "html_claim_p03", "html_claim_p04", "html_rel_p01_p02"],
          grades: ["P", "P", "P", "P"],
        },
      ],
      createdAt: now,
    },
    {
      id: "draft_html_p01_p02",
      title: "Perspective draft · Campaign allegation vs policy response",
      mode: "fixture",
      label: "Competing explanations — not approved causal claims",
      stopFlags: ["P01 names NYT/Anthropic without established participation", "evidenceIds empty in source"],
      paragraphs: [
        {
          text: "P01 proposes an organised campaign by China hawks (mechanism names NYT and Anthropic). That mechanism is unestablished; E01/E02 remain Unverified with no passages or sources.",
          citations: ["html_claim_p01", "html_claim_e01", "html_rel_p01_nyt", "html_rel_p01_anthropic"],
          grades: ["P", "C", "P", "P"],
        },
        {
          text: "P02 offers a non-campaign alternative: genuine policy response driven by strategic importance of Nvidia products and conflict with preferences for tighter controls. Distinguishing these is exactly Q05/Q08.",
          citations: ["html_claim_p02", "html_rel_p01_p02"],
          grades: ["P", "P"],
        },
      ],
      createdAt: now,
    },
  ];

  return {
    id: issueId,
    title: "Jensen Huang, Nvidia, China and the GPU ecosystem controversy",
    brief: QUESTION,
    seedNotes: NOTES,
    createdAt: now,
    updatedAt: now,
    is_synthetic: false,
    fixture_key: "codex_html_jensen",
    graph_frozen: false,
    entities,
    events,
    relations,
    proposals: [],
    views,
    drafts,
    reviewPackages: [],
    reading,
    history: [
      {
        at: now,
        action: "fixture_loaded",
        detail: "Imported unique-perspective.html embedded Jensen/Nvidia case (unverified evidence preserved)",
      },
    ],
  };
}
