/**
 * Synthetic / hypothetical Nvidia–supply teaching graph.
 * is_synthetic=true — NOT verified intelligence.
 */

import { randomUUID } from "crypto";

function id(prefix) {
  return `${prefix}_${randomUUID().slice(0, 8)}`;
}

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
    graph_frozen: false,
    entities,
    events,
    relations,
    proposals: [],
    views: {},
    drafts: [],
    reviewPackages: [],
    history: [{ at: now, action: "fixture_loaded", detail: "Synthetic Nvidia–supply teaching graph" }],
  };
}

export const TRUST_BANNER =
  "HYPOTHETICAL / SYNTHETIC DEMO — not verified intelligence. Evidence grades and typed edges are teaching aids.";
