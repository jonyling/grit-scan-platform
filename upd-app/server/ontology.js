/** Typed ontology seed + deterministic validators for UPD. */

export const ENTITY_TYPES = [
  "Person",
  "Organization",
  "GovernmentBody",
  "Asset",
  "Market",
  "Jurisdiction",
  "Document",
  "Dataset",
  "Claim",
];

export const EVENT_TYPES = [
  "Announcement",
  "Trade",
  "AbsenceOrTravel",
  "RegulatoryAction",
  "SupplyMovement",
  "ProductRelease",
  "ElectionOrPolitical",
  "DisappearanceOrUnknownStatus",
  "Meeting",
  "Filing",
];

export const RELATION_TYPES = [
  "co_occurs",
  "precedes",
  "participates_in",
  "owns_or_controls",
  "supply_constraint",
  "regulatory_block",
  "competes_with",
  "stated_policy",
  "alleged_motive",
  "explains",
  "caused",
  "contradicts",
  "same_as",
  "alias_of",
];

export const EVIDENCE_GRADES = ["A", "B", "C", "P", "X"];

/** Default max auto-grade; causal types are human-only. */
export const RELATION_POLICY = {
  co_occurs: { maxAutoGrade: "B", humanOnly: false },
  precedes: { maxAutoGrade: "A", humanOnly: false },
  participates_in: { maxAutoGrade: "B", humanOnly: false },
  owns_or_controls: { maxAutoGrade: "A", humanOnly: false },
  supply_constraint: { maxAutoGrade: "B", humanOnly: false },
  regulatory_block: { maxAutoGrade: "A", humanOnly: false },
  competes_with: { maxAutoGrade: "C", humanOnly: false },
  stated_policy: { maxAutoGrade: "A", humanOnly: false },
  alleged_motive: { maxAutoGrade: "C", humanOnly: false, neverAutoPromote: true },
  explains: { maxAutoGrade: "P", humanOnly: true },
  caused: { maxAutoGrade: "P", humanOnly: true },
  contradicts: { maxAutoGrade: "B", humanOnly: false },
  same_as: { maxAutoGrade: "A", humanOnly: false },
  alias_of: { maxAutoGrade: "A", humanOnly: false },
};

export const VIEW_FRAMES = [
  "Actors",
  "Timeline",
  "Incentive",
  "Constraint",
  "Counterfactual",
  "Audience",
];

export const FINDING_TYPES = [
  "MISSING_EVIDENCE",
  "INCORRECT_RELATION_TYPE",
  "COINCIDENCE_AS_CAUSATION",
  "MATERIAL_OMISSION",
  "OTHER",
];

const GRADE_RANK = { A: 4, B: 3, C: 2, P: 1, X: 0 };

export function gradeAtMost(grade, ceiling) {
  return (GRADE_RANK[grade] ?? 0) <= (GRADE_RANK[ceiling] ?? 0);
}

/**
 * Deterministic edge validation. LLM cannot promote co_occurs → caused.
 */
export function validateEdgeProposal(edge, { humanUpgrade = false } = {}) {
  const errors = [];
  if (!RELATION_TYPES.includes(edge.type)) {
    errors.push(`Unknown relation type: ${edge.type}`);
  }
  if (!EVIDENCE_GRADES.includes(edge.grade)) {
    errors.push(`Unknown evidence grade: ${edge.grade}`);
  }
  const policy = RELATION_POLICY[edge.type];
  if (!policy) {
    return { ok: false, errors, acceptedGrade: "P", requiresHuman: true };
  }

  let acceptedGrade = edge.grade;
  let requiresHuman = Boolean(policy.humanOnly || policy.neverAutoPromote);

  if (policy.humanOnly && !humanUpgrade) {
    acceptedGrade = "P";
    requiresHuman = true;
    if (edge.grade !== "P") {
      errors.push(
        `Relation ${edge.type} is human-only; LLM proposals stay at grade P until ReviewGate upgrade.`
      );
    }
  } else if (!humanUpgrade && !gradeAtMost(edge.grade, policy.maxAutoGrade)) {
    acceptedGrade = policy.maxAutoGrade;
    errors.push(
      `Grade ${edge.grade} exceeds auto-max ${policy.maxAutoGrade} for ${edge.type}; clamped.`
    );
  }

  // Hard rule: never silently rewrite co_occurs into caused
  if (edge.requestedPromotion === "caused" && edge.type === "co_occurs" && !humanUpgrade) {
    errors.push("Cannot promote co_occurs → caused without named human ReviewGate upgrade.");
    requiresHuman = true;
  }

  return {
    ok: errors.length === 0 || (acceptedGrade === "P" && policy.humanOnly),
    errors,
    acceptedGrade,
    requiresHuman,
    policy,
  };
}

export function assertNoCausalAutoPromotion(fromType, toType) {
  const causal = new Set(["caused", "explains"]);
  if (!causal.has(toType)) return { ok: true };
  if (fromType === "co_occurs" || fromType === "precedes" || fromType === "alleged_motive") {
    return {
      ok: false,
      reason: `Promotion ${fromType} → ${toType} requires named human ReviewGate; LLM cannot lodge this alone.`,
    };
  }
  return { ok: true };
}
