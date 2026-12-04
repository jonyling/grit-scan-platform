/**
 * Synthetic / hypothetical teaching fixtures for UPD.
 * Every fixture sets is_synthetic=true — NOT verified intelligence.
 *
 * Sources:
 * - Nvidia–supply multi-thread teaching graph
 * - Codex offline HTML "Fictional example · Delivery delays"
 */

import { randomUUID } from "crypto";
import {
  buildCodexHtmlJensenFixture,
  CODEX_HTML_TRUST_BANNER,
  CODEX_HTML_FIXTURE_VERSION,
} from "./fixtureCodexHtml.js";

function id(prefix) {
  return `${prefix}_${randomUUID().slice(0, 8)}`;
}

export const TRUST_BANNER =
  "HYPOTHETICAL / SYNTHETIC DEMO — not verified intelligence. Evidence grades and typed edges are teaching aids.";

export const CODEX_TRUST_BANNER =
  "FICTIONAL CODEX TRAINING CASE — entirely synthetic. Keep what a source says separate from your proposed explanation.";

export { buildCodexHtmlJensenFixture, CODEX_HTML_TRUST_BANNER, CODEX_HTML_FIXTURE_VERSION };

export function buildSyntheticFixture() {
  const issueId = id("issue");
  const now = new Date().toISOString();

  const entities = [
    {
      id: "ent_exec",
      kind: "entity",
      type: "Person",
      label: "Executive Alpha (synthetic)",
      notes: "Illustrative CEO-class actor for teaching ontology — not a real claim.",
      is_synthetic: true,
    },
    {
      id: "ent_assoc",
      kind: "entity",
      type: "Person",
      label: "Associate Beta (synthetic)",
      notes: "Illustrative associate used only to teach Trade / timing edges.",
      is_synthetic: true,
    },
    {
      id: "ent_chipco",
      kind: "entity",
      type: "Organization",
      label: "ChipCo North (synthetic)",
      notes: "Hypothetical accelerator vendor.",
      is_synthetic: true,
    },
    {
      id: "ent_rival",
      kind: "entity",
      type: "Organization",
      label: "AscendRival Domestic (synthetic)",
      notes: "Hypothetical domestic accelerator program.",
      is_synthetic: true,
    },
    {
      id: "ent_h100",
      kind: "entity",
      type: "Asset",
      label: "H-class accelerators (synthetic SKU class)",
      notes: "Teaching asset for supply_constraint.",
      is_synthetic: true,
    },
    {
      id: "ent_hk",
      kind: "entity",
      type: "Jurisdiction",
      label: "Jurisdiction HK (synthetic label)",
      is_synthetic: true,
    },
    {
      id: "ent_cn",
      kind: "entity",
      type: "Jurisdiction",
      label: "Jurisdiction CN (synthetic label)",
      is_synthetic: true,
    },
    {
      id: "ent_market",
      kind: "entity",
      type: "Market",
      label: "Accelerator equity narrative cluster (synthetic)",
      is_synthetic: true,
    },
    {
      id: "doc_wire",
      kind: "entity",
      type: "Document",
      label: "Synthetic wire cluster digest",
      notes: "Allowlisted demo document only.",
      is_synthetic: true,
      url: "synthetic://demo/wire-cluster",
    },
    {
      id: "claim_motive",
      kind: "entity",
      type: "Claim",
      label: "Claim: absence timed to market optics (unverified)",
      notes: "First-class Claim — never silently promoted to fact.",
      is_synthetic: true,
    },
  ];

  const events = [
    {
      id: "ev_absence",
      kind: "event",
      type: "AbsenceOrTravel",
      label: "Executive Alpha public absence window",
      date: "2024-10-12",
      notes: "Synthetic timing thread.",
      is_synthetic: true,
    },
    {
      id: "ev_midterms",
      kind: "event",
      type: "ElectionOrPolitical",
      label: "Political calendar marker (midterms-style)",
      date: "2024-11-05",
      notes: "Calendar anchor only.",
      is_synthetic: true,
    },
    {
      id: "ev_trade",
      kind: "event",
      type: "Trade",
      label: "Associate Beta share transaction window",
      date: "2024-10-28",
      notes: "Illustrative buy/sell timing vs political calendar.",
      is_synthetic: true,
    },
    {
      id: "ev_disappear",
      kind: "event",
      type: "DisappearanceOrUnknownStatus",
      label: "Separate personal disappearance enters media cluster",
      date: "2024-10-20",
      notes: "Label carefully; Claim-backed in real work. Here synthetic.",
      is_synthetic: true,
    },
    {
      id: "ev_stuck",
      kind: "event",
      type: "SupplyMovement",
      label: "H-class units delayed in Jurisdiction HK",
      date: "2024-09-15",
      notes: "Supply / export constraint teaching event.",
      is_synthetic: true,
    },
    {
      id: "ev_ascend",
      kind: "event",
      type: "ProductRelease",
      label: "AscendRival release schedule announcement",
      date: "2024-10-01",
      notes: "Competing domestic schedule vs chips not entering CN.",
      is_synthetic: true,
    },
    {
      id: "ev_announce",
      kind: "event",
      type: "Announcement",
      label: "Market narrative spike on ChipCo North",
      date: "2024-10-22",
      is_synthetic: true,
    },
  ];

  const relations = [
    {
      id: "rel_1",
      type: "participates_in",
      from: "ent_exec",
      to: "ev_absence",
      grade: "B",
      evidence: "Synthetic digest §A — role attribution for teaching.",
      is_synthetic: true,
    },
    {
      id: "rel_2",
      type: "co_occurs",
      from: "ev_absence",
      to: "ev_announce",
      grade: "B",
      evidence: "Same media window in synthetic wire cluster — NOT causal.",
      is_synthetic: true,
    },
    {
      id: "rel_3",
      type: "precedes",
      from: "ev_absence",
      to: "ev_midterms",
      grade: "A",
      evidence: "Dated calendar ordering in fixture.",
      is_synthetic: true,
    },
    {
      id: "rel_4",
      type: "precedes",
      from: "ev_trade",
      to: "ev_midterms",
      grade: "A",
      evidence: "Transaction window dated before political marker.",
      is_synthetic: true,
    },
    {
      id: "rel_5",
      type: "co_occurs",
      from: "ev_disappear",
      to: "ev_announce",
      grade: "C",
      evidence: "Media cluster co-mention only. co_occurs ≠ caused.",
      is_synthetic: true,
    },
    {
      id: "rel_6",
      type: "supply_constraint",
      from: "ent_h100",
      to: "ent_hk",
      grade: "B",
      evidence: "Synthetic logistics note: units delayed in HK jurisdiction.",
      is_synthetic: true,
    },
    {
      id: "rel_7",
      type: "regulatory_block",
      from: "ent_h100",
      to: "ent_cn",
      grade: "B",
      evidence: "Illustrative export-license style constraint (demo).",
      is_synthetic: true,
    },
    {
      id: "rel_8",
      type: "competes_with",
      from: "ent_chipco",
      to: "ent_rival",
      grade: "B",
      evidence: "Market rivalry framing in synthetic digest.",
      is_synthetic: true,
    },
    {
      id: "rel_9",
      type: "precedes",
      from: "ev_ascend",
      to: "ev_stuck",
      grade: "P",
      evidence: "Schedule vs stuck inventory — proposal only until bound.",
      is_synthetic: true,
    },
    {
      id: "rel_10",
      type: "alleged_motive",
      from: "claim_motive",
      to: "ev_absence",
      grade: "C",
      evidence: "Third-party attribution in synthetic commentary. Max C; never auto-promote.",
      is_synthetic: true,
    },
    {
      id: "rel_11",
      type: "participates_in",
      from: "ent_assoc",
      to: "ev_trade",
      grade: "B",
      evidence: "Synthetic filing-style role.",
      is_synthetic: true,
    },
    {
      id: "rel_12",
      type: "co_occurs",
      from: "ev_trade",
      to: "ev_absence",
      grade: "B",
      evidence: "Overlapping narrative window — coincidence-aware default.",
      is_synthetic: true,
    },
  ];

  return {
    id: issueId,
    title: "Synthetic supply–narrative cluster (Nvidia-style teaching fixture)",
    brief:
      "Illustrative multi-thread puzzle: executive absence timing, associate trade vs political calendar, a separate disappearance entering the same media cluster, H-class units delayed in HK, and a domestic Ascend-style schedule while chips are not moving into CN. Teaching graph only — hypothetical / synthetic. Do not treat as verified intelligence.",
    seedNotes:
      "Prefer precedes / co_occurs. Refuse collapsing threads into one caused story without human-upgraded edges.",
    createdAt: now,
    updatedAt: now,
    is_synthetic: true,
    fixture_key: "nvidia_supply",
    graph_frozen: false,
    entities,
    events,
    relations,
    proposals: [],
    views: {},
    drafts: [],
    reviewPackages: [],
    reading: null,
    history: [{ at: now, action: "fixture_loaded", detail: "Synthetic Nvidia–supply teaching graph" }],
  };
}

/**
 * Codex HTML fictional example mapped into UPD ontology.
 * Evidence ledger → Claim + Document + Announcement + non-causal edges.
 * Competing perspectives → explanation Claims + drafts (not caused/explains).
 * Open questions → Counterfactual / Audience view cards.
 */
export function buildCodexDeliveryDelaysFixture() {
  const issueId = id("issue");
  const now = new Date().toISOString();

  const entities = [
    {
      id: "codex_org_a",
      kind: "entity",
      type: "Organization",
      label: "Supplier A (fictional)",
      notes: "Illustrative independent supplier. Entirely fictional.",
      is_synthetic: true,
      reading_role: "actor",
    },
    {
      id: "codex_org_b",
      kind: "entity",
      type: "Organization",
      label: "Supplier B (fictional)",
      notes: "Illustrative independent supplier. Entirely fictional.",
      is_synthetic: true,
      reading_role: "actor",
    },
    {
      id: "codex_doc_a",
      kind: "entity",
      type: "Document",
      label: "Fictional supplier notice A",
      notes: "Source attribution for Evidence E01. No real-world URL.",
      url: "synthetic://codex/supplier-notice-a",
      is_synthetic: true,
      reading_role: "evidence",
      evidence_tag: "E01",
      status: "Unverified",
    },
    {
      id: "codex_doc_b",
      kind: "entity",
      type: "Document",
      label: "Fictional supplier notice B",
      notes: "Source attribution for Evidence E02. No real-world URL.",
      url: "synthetic://codex/supplier-notice-b",
      is_synthetic: true,
      reading_role: "evidence",
      evidence_tag: "E02",
      status: "Unverified",
    },
    {
      id: "codex_claim_a",
      kind: "entity",
      type: "Claim",
      label: "Supplier A announced a two-week delay.",
      notes:
        'Exact passage (illustrative): "our dispatch window has moved by two weeks." Qualifications: Announcement date and dispatch date may differ. No real-world source.',
      is_synthetic: true,
      reading_role: "evidence",
      evidence_tag: "E01",
      passage: "Illustrative passage: our dispatch window has moved by two weeks.",
      source: "Fictional supplier notice A",
      status: "Unverified",
    },
    {
      id: "codex_claim_b",
      kind: "entity",
      type: "Claim",
      label: "Supplier B announced a delay in the same week.",
      notes:
        'Exact passage (illustrative): "deliveries will be rescheduled." Qualifications: Announcement date and dispatch date may differ. No real-world source.',
      is_synthetic: true,
      reading_role: "evidence",
      evidence_tag: "E02",
      passage: "Illustrative passage: deliveries will be rescheduled.",
      source: "Fictional supplier notice B",
      status: "Unverified",
    },
    {
      id: "codex_claim_p1",
      kind: "entity",
      type: "Claim",
      label: "Proposed explanation: a shared transport bottleneck",
      notes:
        "Analytical lens: Industrial constraints. Mechanism: Both suppliers may rely on the same constrained transport route. Assumptions: A shared route exists; the underlying delays overlap. Against: No route information is available. The delays may have unrelated causes. What would change assessment: Records showing different routes or different operational delay dates. Linking to evidence does NOT imply support or causation.",
      is_synthetic: true,
      reading_role: "perspective",
      perspective_tag: "P01",
      lens: "Industrial constraints",
      mechanism: "Both suppliers may rely on the same constrained transport route.",
      assumptions: "A shared route exists; the underlying delays overlap.",
      against: "No route information is available. The delays may have unrelated causes.",
      change: "Records showing different routes or different operational delay dates.",
    },
    {
      id: "codex_claim_p2",
      kind: "entity",
      type: "Claim",
      label: "Proposed explanation: announcement timing creates an apparent connection",
      notes:
        "Analytical lens: Information quality. Mechanism: The notices coincided, while the underlying delays happened at different times. Assumptions: Publication dates differ from operational dates. Against: The actual dispatch timelines have not been established. What would change assessment: Records showing both disruptions began together. Linking to evidence does NOT imply support or causation.",
      is_synthetic: true,
      reading_role: "perspective",
      perspective_tag: "P02",
      lens: "Information quality",
      mechanism: "The notices coincided, while the underlying delays happened at different times.",
      assumptions: "Publication dates differ from operational dates.",
      against: "The actual dispatch timelines have not been established.",
      change: "Records showing both disruptions began together.",
    },
  ];

  const events = [
    {
      id: "codex_ev_ann_a",
      kind: "event",
      type: "Announcement",
      label: "Supplier A delay announcement",
      date: "",
      notes: "Publication/disclosure of fictional notice A. Operational disruption start is NOT established.",
      is_synthetic: true,
      reading_role: "evidence",
      evidence_tag: "E01",
    },
    {
      id: "codex_ev_ann_b",
      kind: "event",
      type: "Announcement",
      label: "Supplier B delay announcement",
      date: "",
      notes: "Publication/disclosure of fictional notice B in the same week as A. Operational disruption start is NOT established.",
      is_synthetic: true,
      reading_role: "evidence",
      evidence_tag: "E02",
    },
  ];

  const relations = [
    {
      id: "codex_rel_doc_claim_a",
      type: "stated_policy",
      from: "codex_doc_a",
      to: "codex_claim_a",
      grade: "C",
      evidence: "Document records the claim text only — not independent verification.",
      is_synthetic: true,
    },
    {
      id: "codex_rel_doc_claim_b",
      type: "stated_policy",
      from: "codex_doc_b",
      to: "codex_claim_b",
      grade: "C",
      evidence: "Document records the claim text only — not independent verification.",
      is_synthetic: true,
    },
    {
      id: "codex_rel_org_ann_a",
      type: "participates_in",
      from: "codex_org_a",
      to: "codex_ev_ann_a",
      grade: "C",
      evidence: "Fictional notice attributes announcement to Supplier A.",
      is_synthetic: true,
    },
    {
      id: "codex_rel_org_ann_b",
      type: "participates_in",
      from: "codex_org_b",
      to: "codex_ev_ann_b",
      grade: "C",
      evidence: "Fictional notice attributes announcement to Supplier B.",
      is_synthetic: true,
    },
    {
      id: "codex_rel_claim_ann_a",
      type: "co_occurs",
      from: "codex_claim_a",
      to: "codex_ev_ann_a",
      grade: "C",
      evidence: "Claim describes the announcement event. co_occurs ≠ caused.",
      is_synthetic: true,
    },
    {
      id: "codex_rel_claim_ann_b",
      type: "co_occurs",
      from: "codex_claim_b",
      to: "codex_ev_ann_b",
      grade: "C",
      evidence: "Claim describes the announcement event. co_occurs ≠ caused.",
      is_synthetic: true,
    },
    {
      id: "codex_rel_ann_co",
      type: "co_occurs",
      from: "codex_ev_ann_a",
      to: "codex_ev_ann_b",
      grade: "C",
      evidence:
        "Both announcements in the same week (per case framing). Coincidence-aware default — not a shared cause.",
      is_synthetic: true,
    },
    {
      id: "codex_rel_p1_e1",
      type: "co_occurs",
      from: "codex_claim_p1",
      to: "codex_claim_a",
      grade: "P",
      evidence:
        "Perspective P01 links to evidence E01 for review. Linking does not imply support or causation.",
      is_synthetic: true,
    },
    {
      id: "codex_rel_p1_e2",
      type: "co_occurs",
      from: "codex_claim_p1",
      to: "codex_claim_b",
      grade: "P",
      evidence:
        "Perspective P01 links to evidence E02 for review. Linking does not imply support or causation.",
      is_synthetic: true,
    },
    {
      id: "codex_rel_p2_e1",
      type: "co_occurs",
      from: "codex_claim_p2",
      to: "codex_claim_a",
      grade: "P",
      evidence:
        "Perspective P02 links to evidence E01 for review. Linking does not imply support or causation.",
      is_synthetic: true,
    },
    {
      id: "codex_rel_p2_e2",
      type: "co_occurs",
      from: "codex_claim_p2",
      to: "codex_claim_b",
      grade: "P",
      evidence:
        "Perspective P02 links to evidence E02 for review. Linking does not imply support or causation.",
      is_synthetic: true,
    },
    {
      id: "codex_rel_perspectives",
      type: "contradicts",
      from: "codex_claim_p1",
      to: "codex_claim_p2",
      grade: "P",
      evidence:
        "Competing explanations of the same observations. Keep both alive until discriminating evidence arrives. Not a causal edge.",
      is_synthetic: true,
    },
  ];

  const reading = {
    frame: {
      title: "Fictional example · Delivery delays",
      question: "Why did two independent suppliers delay deliveries in the same week?",
      notes:
        "Entirely fictional training case. Explore a common constraint, independent responses, and reporting artifacts.",
      helper: "Start with what you know. Keep what a source says separate from your proposed explanation.",
    },
    evidence: [
      {
        tag: "E01",
        claimId: "codex_claim_a",
        documentId: "codex_doc_a",
        eventId: "codex_ev_ann_a",
        claim: "Supplier A announced a two-week delay.",
        passage: "Illustrative passage: our dispatch window has moved by two weeks.",
        source: "Fictional supplier notice A",
        url: "",
        eventDate: "",
        publicationDate: "",
        status: "Unverified",
        notes: "No real-world source. Announcement date and dispatch date may differ.",
      },
      {
        tag: "E02",
        claimId: "codex_claim_b",
        documentId: "codex_doc_b",
        eventId: "codex_ev_ann_b",
        claim: "Supplier B announced a delay in the same week.",
        passage: "Illustrative passage: deliveries will be rescheduled.",
        source: "Fictional supplier notice B",
        url: "",
        eventDate: "",
        publicationDate: "",
        status: "Unverified",
        notes: "No real-world source. Announcement date and dispatch date may differ.",
      },
    ],
    perspectives: [
      {
        tag: "P01",
        claimId: "codex_claim_p1",
        title: "A shared transport bottleneck",
        lens: "Industrial constraints",
        mechanism: "Both suppliers may rely on the same constrained transport route.",
        assumptions: "A shared route exists; the underlying delays overlap.",
        against: "No route information is available. The delays may have unrelated causes.",
        change: "Records showing different routes or different operational delay dates.",
        evidenceTags: ["E01", "E02"],
      },
      {
        tag: "P02",
        claimId: "codex_claim_p2",
        title: "Announcement timing creates an apparent connection",
        lens: "Information quality",
        mechanism: "The notices coincided, while the underlying delays happened at different times.",
        assumptions: "Publication dates differ from operational dates.",
        against: "The actual dispatch timelines have not been established.",
        change: "Records showing both disruptions began together.",
        evidenceTags: ["E01", "E02"],
      },
    ],
    questions: [
      {
        tag: "Q01",
        question: "When did each operational disruption actually begin?",
        why: "It separates shared timing from a reporting artifact.",
        next: "Compare original dispatch schedules and dated supplier notices.",
        priority: "High",
        status: "Open",
        answer: "",
        frames: ["Counterfactual", "Audience", "Timeline"],
      },
    ],
    stages: {
      frame: "01 / Frame the question",
      develop: "02 / Develop and challenge",
      think: "03 / Keep the inquiry moving (server intelligence — not offline ChatGPT prompt handoff)",
      steps: [
        { n: 1, title: "Collect", detail: "Record claims with exact passages and sources." },
        { n: 2, title: "Compare", detail: "Develop several explanations and link their evidence." },
        { n: 3, title: "Challenge", detail: "Ask what would distinguish them or change your assessment." },
      ],
      lead: "What else could explain the same observations?",
      sourceFile:
        "unique-perspective-31c737d2bcf146eba5b3515bbae9c567 (2).html (embedded-data null; fictional example onclick)",
    },
  };

  const views = {
    Actors: {
      questions: [
        "Which actors besides Supplier A and Supplier B would appear if a shared transport lane is involved?",
        "Who published each notice, and are they independent operators?",
      ],
      gaps: [
        "No logistics carrier, port, or route entity is established.",
        "Ownership / control between A and B is not established.",
      ],
      expansions: [],
    },
    Timeline: {
      questions: [
        "When was each notice published vs when did dispatch actually slip?",
        "Do the operational delay windows overlap, or only the announcement week?",
      ],
      gaps: [
        "Event dates for announcements are blank in the fixture (unknown).",
        "Operational disruption start dates are not established.",
      ],
      expansions: [],
    },
    Incentive: {
      questions: [
        "Would either supplier benefit from coordinating (or appearing to coordinate) delay messaging?",
      ],
      gaps: ["Commercial incentives are not evidenced in the case material."],
      expansions: [],
    },
    Constraint: {
      questions: [
        "Is there a shared transport, customs, or capacity constraint that could bind both suppliers?",
      ],
      gaps: [
        "No supply_constraint edge is bound yet — only a proposed industrial-constraints perspective (P01).",
      ],
      expansions: [],
    },
    Counterfactual: {
      questions: [
        "When did each operational disruption actually begin?",
        "If publication dates differ from operational dates, what remains of the 'same week' puzzle?",
      ],
      gaps: [
        "Discriminating records (original dispatch schedules vs dated notices) are missing.",
        "Q01 is open: shared timing vs reporting artifact.",
      ],
      expansions: [],
    },
    Audience: {
      questions: [
        "Who needs to know whether this is a shared bottleneck vs a reporting artifact?",
        "What would change assessment for each audience if dispatch timelines diverge?",
      ],
      gaps: [
        "No audience-facing draft has been ReviewGate-approved; perspectives remain proposed explanations.",
      ],
      expansions: [],
    },
  };

  const drafts = [
    {
      id: "draft_codex_p1",
      title: "Perspective draft · Shared transport bottleneck (P01)",
      mode: "fixture",
      label: "Competing explanation — not approved causal claim",
      stopFlags: [
        "SYNTHETIC / FICTIONAL",
        "explains/caused not used",
        "evidence linked at grade P only",
      ],
      paragraphs: [
        {
          text: "One proposed explanation is industrial: both fictional suppliers may rely on the same constrained transport route, so delays could co-move without collusion. This is a hypothesis, not an established cause.",
          citations: ["codex_claim_p1", "codex_rel_p1_e1", "codex_rel_p1_e2"],
          grades: ["P", "P", "P"],
        },
        {
          text: "Evidence on the board is only announcement claims (E01, E02). Route identity and operational delay dates are not established — so this draft must not collapse co_occurs into caused.",
          citations: ["codex_claim_a", "codex_claim_b", "codex_rel_ann_co"],
          grades: ["C", "C", "C"],
        },
      ],
      createdAt: now,
    },
    {
      id: "draft_codex_p2",
      title: "Perspective draft · Announcement timing artifact (P02)",
      mode: "fixture",
      label: "Competing explanation — not approved causal claim",
      stopFlags: [
        "SYNTHETIC / FICTIONAL",
        "explains/caused not used",
        "information-quality lens",
      ],
      paragraphs: [
        {
          text: "An alternative explanation is informational: the notices coincided in the same week while the underlying disruptions may have begun at different times. Apparent connection can be a reporting artifact.",
          citations: ["codex_claim_p2", "codex_rel_p2_e1", "codex_rel_p2_e2"],
          grades: ["P", "P", "P"],
        },
        {
          text: "What would change the assessment: dated dispatch schedules showing both disruptions began together — or clearly did not. Until then, keep P01 and P02 as competing Claims linked by contradicts at grade P.",
          citations: ["codex_rel_perspectives", "codex_ev_ann_a", "codex_ev_ann_b"],
          grades: ["P", "C", "C"],
        },
      ],
      createdAt: now,
    },
  ];

  return {
    id: issueId,
    title: "Fictional example · Delivery delays",
    brief:
      "Why did two independent suppliers delay deliveries in the same week? Entirely fictional Codex training case mapped into UPD: evidence Claims + Documents + Announcement events stay separate from competing explanation Claims and drafts. Prefer co_occurs / precedes / contradicts at C or P — never silent causation.",
    seedNotes:
      "Keep what a source says separate from your proposed explanation. Explore a common constraint, independent responses, and reporting artifacts.",
    createdAt: now,
    updatedAt: now,
    is_synthetic: true,
    fixture_key: "codex_delivery_delays",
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
        detail:
          "Codex shell HTML fictional delivery-delays (unique-perspective-…(2).html; is_synthetic=true)",
      },
    ],
  };
}

export function buildFixture(key = "nvidia_supply") {
  // Primary: unique-perspective.html embedded Jensen/Nvidia case
  if (key === "codex_html_jensen" || key === "codex_html" || key === "jensen" || key === "codex") {
    return buildCodexHtmlJensenFixture();
  }
  if (key === "codex_delivery_delays" || key === "delivery_delays") {
    return buildCodexDeliveryDelaysFixture();
  }
  return buildSyntheticFixture();
}
