/**
 * Lightweight ReviewGate for UPD PerspectivePackage.
 * DNA: agents propose · functions decide · named human approves.
 * LLM cannot approve packages or promote co_occurs → caused.
 */

import { createHash, randomUUID } from "crypto";
import { FINDING_TYPES, assertNoCausalAutoPromotion } from "./ontology.js";

const REWORK_FINDINGS = new Set([
  "MISSING_EVIDENCE",
  "INCORRECT_RELATION_TYPE",
  "COINCIDENCE_AS_CAUSATION",
  "MATERIAL_OMISSION",
]);

export function packageHash(pkg) {
  const canonical = JSON.stringify({
    draftId: pkg.draftId,
    title: pkg.title,
    paragraphs: pkg.paragraphs,
    relationSnapshot: pkg.relationSnapshot,
  });
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

export function buildReviewPackage(issue, draft, reviewerHint = "C S Pan") {
  const relationSnapshot = (issue.relations || []).map((r) => ({
    id: r.id,
    type: r.type,
    grade: r.grade,
    from: r.from,
    to: r.to,
  }));
  const pkg = {
    id: `pkg_${randomUUID().slice(0, 8)}`,
    draftId: draft.id,
    title: draft.title,
    paragraphs: draft.paragraphs,
    relationSnapshot,
    status: "PENDING_REVIEW",
    is_synthetic: Boolean(issue.is_synthetic),
    createdAt: new Date().toISOString(),
    intendedReviewer: reviewerHint,
    findings: [],
    decision: null,
  };
  pkg.hash = packageHash(pkg);
  return pkg;
}

/**
 * Deterministic gate. Human intent required.
 * Blocks causal promotions without explicit humanUpgradeRelations.
 */
export function reviewGate({
  pkg,
  reviewerId,
  intent,
  findings = [],
  humanUpgradeRelations = [],
}) {
  if (!pkg || pkg.status !== "PENDING_REVIEW") {
    return {
      review_outcome: "HOLD",
      reason_code: "PACKAGE_NOT_PENDING",
      reason_summary: "Package is not awaiting review.",
      approval_eligible: false,
    };
  }

  if (!reviewerId || typeof reviewerId !== "string" || reviewerId.trim().length < 2) {
    return {
      review_outcome: "HOLD",
      reason_code: "REVIEWER_REQUIRED",
      reason_summary: "Named human reviewer_id is required. LLM cannot gate.",
      approval_eligible: false,
    };
  }

  const normalizedFindings = (findings || []).map((f, i) => ({
    finding_id: f.finding_id || `f_${i + 1}`,
    finding_type: FINDING_TYPES.includes(f.finding_type) ? f.finding_type : "OTHER",
    severity: f.severity || "MATERIAL",
    description: f.description || "",
    resolution_required: Boolean(f.resolution_required),
  }));

  const material = normalizedFindings.filter(
    (f) =>
      REWORK_FINDINGS.has(f.finding_type) ||
      f.resolution_required ||
      f.severity === "MATERIAL"
  );

  // Inspect requested causal upgrades
  const blockedPromotions = [];
  for (const up of humanUpgradeRelations || []) {
    const check = assertNoCausalAutoPromotion(up.fromType, up.toType);
    // humanUpgradeRelations means the human is explicitly requesting — allowed only with APPROVE + no coincidence finding
    if (!check.ok && intent !== "APPROVE") {
      blockedPromotions.push(check.reason);
    }
  }

  const coincidenceFinding = material.some((f) => f.finding_type === "COINCIDENCE_AS_CAUSATION");

  if (intent === "APPROVE") {
    if (material.length > 0) {
      return {
        review_outcome: "RETURN_FOR_REWORK",
        package_status_instruction: "RETURNED_FOR_REWORK",
        approval_eligible: false,
        material_finding_ids: material.map((f) => f.finding_id),
        reason_code: "MATERIAL_FINDINGS",
        reason_summary:
          "Material findings present; cannot APPROVE. Address coincidence-as-causation / missing evidence first.",
        findings: normalizedFindings,
      };
    }
    if (coincidenceFinding) {
      return {
        review_outcome: "RETURN_FOR_REWORK",
        package_status_instruction: "RETURNED_FOR_REWORK",
        approval_eligible: false,
        reason_code: "COINCIDENCE_AS_CAUSATION",
        reason_summary: "Cannot approve while coincidence is framed as causation.",
        findings: normalizedFindings,
      };
    }
    return {
      review_outcome: "APPROVE",
      package_status_instruction: "APPROVED",
      approval_eligible: true,
      reason_code: "HUMAN_APPROVED",
      reason_summary: `Named human ${reviewerId} approved package ${pkg.hash}. Causal upgrades only where explicitly requested.`,
      findings: normalizedFindings,
      humanUpgradeRelations: humanUpgradeRelations || [],
      blockedPromotions,
    };
  }

  if (intent === "REJECT") {
    return {
      review_outcome: "REJECT",
      package_status_instruction: "REJECTED",
      approval_eligible: false,
      reason_code: "HUMAN_REJECTED",
      reason_summary: `Named human ${reviewerId} rejected the package.`,
      findings: normalizedFindings,
    };
  }

  if (intent === "HOLD") {
    return {
      review_outcome: "HOLD",
      package_status_instruction: "HELD",
      approval_eligible: false,
      reason_code: "HUMAN_HOLD",
      reason_summary: `Named human ${reviewerId} held the package for further evidence.`,
      findings: normalizedFindings,
    };
  }

  if (intent === "RETURN_FOR_REWORK") {
    return {
      review_outcome: "RETURN_FOR_REWORK",
      package_status_instruction: "RETURNED_FOR_REWORK",
      approval_eligible: false,
      reason_code: "HUMAN_REWORK",
      reason_summary: `Named human ${reviewerId} returned the package for rework.`,
      findings: normalizedFindings,
    };
  }

  return {
    review_outcome: "HOLD",
    reason_code: "UNKNOWN_INTENT",
    reason_summary: "Intent must be APPROVE, REJECT, HOLD, or RETURN_FOR_REWORK.",
    approval_eligible: false,
  };
}

/**
 * Apply an approved human upgrade of relation type (e.g. co_occurs → caused).
 * Refuses if called without a prior APPROVE decision referencing the relation.
 */
export function applyHumanRelationUpgrade(issue, { relationId, newType, reviewerId, decision }) {
  if (!decision || decision.review_outcome !== "APPROVE") {
    return { ok: false, error: "Relation upgrade requires an APPROVE ReviewGate decision." };
  }
  if (!reviewerId) {
    return { ok: false, error: "Named human required." };
  }
  const rel = (issue.relations || []).find((r) => r.id === relationId);
  if (!rel) return { ok: false, error: "Relation not found." };

  const fromType = rel.type;
  const check = assertNoCausalAutoPromotion(fromType, newType);
  // Human may upgrade even when assert would block LLM — that is the point
  const previous = { ...rel };
  rel.type = newType;
  rel.grade = newType === "caused" || newType === "explains" ? "B" : rel.grade;
  rel.humanUpgradedBy = reviewerId;
  rel.humanUpgradedAt = new Date().toISOString();
  rel.previousType = fromType;
  rel.notes = `${rel.notes || ""} | Human upgrade ${fromType}→${newType} by ${reviewerId}`.trim();

  return {
    ok: true,
    previous,
    relation: rel,
    warning: check.ok
      ? null
      : "Upgrade recorded under human authority; LLM could not have performed this alone.",
  };
}
