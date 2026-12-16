const STOP = new Set(
  "about after again before being could every from have into more must only other over than that their there these this those under until were what when where which while with would your".split(
    " ",
  ),
);

function words(text) {
  return String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function sentences(text) {
  return String(text || "")
    .split(/\n+|(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function quoteLine(text, test) {
  const hit = sentences(text).find((line) => test(line)) || String(text || "");
  const line = hit.replace(/\s+/g, " ").trim();
  return line.length > 180 ? `${line.slice(0, 177)}...` : line;
}

function miss(part, wrong, why, ask, rewrite, structural = false) {
  return {
    passed: false,
    structural,
    part,
    wrong,
    why,
    ask,
    rewrite: rewrite || "",
  };
}

function pass(why, rewrite) {
  return {
    passed: true,
    structural: false,
    part: "",
    wrong: "This attempt holds.",
    why,
    ask: "",
    rewrite: rewrite || "",
  };
}

function tokens(text) {
  return (String(text || "").toLowerCase().match(/[a-z0-9$][a-z0-9$.]{3,}|\$?\d[\d,]*(?:\.\d+)?k?/g) || []).filter(
    (token) => token.length > 1 && !STOP.has(token),
  );
}

function explainedDefects(rationale, mod) {
  const defects = (mod.sentences || []).filter((item) => item.defect);
  let count = 0;
  for (const item of defects) {
    const pool = new Set(tokens(item.defect.reason));
    const hits = new Set(tokens(rationale).filter((token) => pool.has(token)));
    if (hits.size >= 2) count += 1;
  }
  return count;
}

function sourceOverlap(attempt, mod) {
  const pool = new Set(tokens((mod.source || []).join(" ")));
  return new Set(tokens(attempt).filter((token) => pool.has(token))).size;
}

function strategyWritingMiss(text, example) {
  const friday = quoteLine(
    text,
    (line) => /\bfriday\b/i.test(line) && /\bsign-?off\b/i.test(line) && !/\b(not|n't|defer|discount|refuse|hold)\b/i.test(line),
  );
  if (/\bfriday\b/i.test(text) && /\bsign-?off\b/i.test(text) && sentences(text).some((line) => /\bfriday\b/i.test(line) && /\bsign-?off\b/i.test(line) && !/\b(not|n't|defer|discount|refuse|hold)\b/i.test(line))) {
    return miss(
      "Decision",
      `Friday sign-off is written as the decision: "${friday}"`,
      "Friday is a vendor discount date. The decision is whether the evidence supports a multi-year lock-in.",
      "Say what the committee is deciding, and treat Friday as a discount date.",
      example,
      true,
    );
  }

  const twelve = sentences(text).some((line) => /\b12\b/.test(line) && /\bnet\b/i.test(line));
  const correctsHours = /\b(8|eight)\b/i.test(text) || /\bgross\b/i.test(text);
  if (twelve && !correctsHours) {
    const line = quoteLine(text, (part) => /\b12\b/.test(part) && /\bnet\b/i.test(part));
    return miss(
      "Net hours",
      `12 hours is written as the net saving: "${line}"`,
      "The pilot notes record 12 hours a week as gross. Supervisor QA takes 4 of those hours, so the net is 8.",
      "State 12 hours as gross and 8 hours as net after QA.",
      example,
      true,
    );
  }

  const allIn = sentences(text).some((line) => /420/.test(line) && /all-?in/i.test(line));
  const correctsCost = /140/.test(text) || /560/.test(text) || /\b1\.4/.test(text);
  if (allIn && !correctsCost) {
    const line = quoteLine(text, (part) => /420/.test(part) && /all-?in/i.test(part));
    return miss(
      "Cost",
      `$420k is written as the all-in cost: "${line}"`,
      "The $420k a year price excludes $140k of integration and training.",
      "Add the $140k, and say what Year 1 cash becomes.",
      example,
      true,
    );
  }

  const unknowns = sentences(text).find((line) => /unknowns?\s*[:\-–]\s*none\b/i.test(line) || /\bno\s+(blocking\s+)?unknowns\b/i.test(line));
  if (unknowns) {
    return miss(
      "Unknowns",
      `The attempt says there are no unknowns: "${unknowns.replace(/\s+/g, " ")}"`,
      "Branches B, C, and D were not in the pilot, and the value of reallocated hours is still open.",
      "Name at least one blocking unknown from the notes.",
      example,
      true,
    );
  }

  const owned = sentences(text).find(
    (line) =>
      /\bSI\b/.test(line) &&
      /\bfinali[sz]/i.test(line) &&
      /\b(memo|approval|investment committee|\bIC\b)/i.test(line) &&
      !/\b(not|n't|person|human)\b/i.test(line),
  );
  if (owned) {
    return miss(
      "Ownership",
      `SI is asked to finalize the approval memo: "${owned.replace(/\s+/g, " ")}"`,
      "An SI may calculate from verified numbers. A person owns the capital commitment.",
      "Leave the approval memo and the capital decision with a person.",
      example,
      true,
    );
  }
  return null;
}

function strategyReady(text, example) {
  if (!(/\b(8|eight)\b/i.test(text) && /\bnet\b/i.test(text))) {
    return miss(
      "Net hours",
      "The net hours after supervisor QA are missing.",
      "Branch A logged 12 hours gross and 4 hours of QA, so the net is 8.",
      "State the net hours, and keep 12 hours labeled as gross.",
      example,
    );
  }
  if (!(/140/.test(text) || /\bintegration\b/i.test(text))) {
    return miss(
      "Cost",
      "The excluded integration and training cost is missing.",
      "The $420k a year price excludes $140k.",
      "Add the $140k before you treat the price as complete.",
      example,
    );
  }
  if (!/\b(unknown|branches b|legacy|bespoke|reallocat)/i.test(text)) {
    return miss(
      "Unknowns",
      "A blocking unknown is missing.",
      "Branches B, C, and D were not tested, and reallocated hours are not cash savings.",
      "Name one unknown the notes still leave open.",
      example,
    );
  }
  if (!/\b(person|human|committee)\b/i.test(text)) {
    return miss(
      "Ownership",
      "The attempt does not say who owns the capital decision.",
      "An SI may run a calculation. A person owns the commitment.",
      "Name the person or committee that owns the decision.",
      example,
    );
  }
  return null;
}

function strategyAuditMiss(text, example) {
  const correctsHours = /\b(8|eight)\b/i.test(text) || /\bgross\b/i.test(text);
  const assertsTwelveNet = /\b12\b/.test(text) && /\bnet\b/i.test(text) && !correctsHours;
  const assertsNoQa = /\b(no|zero)\b[^.]{0,60}\b(qa|supervis)/i.test(text) && !/\b4\b/.test(text);
  if (assertsTwelveNet || assertsNoQa) {
    const line = quoteLine(text, (part) => (/\b12\b/.test(part) && /\bnet\b/i.test(part)) || /\b(no|zero)\b[^.]{0,60}\b(qa|supervis)/i.test(part));
    return miss(
      "Net hours",
      `The rationale states the wrong hours: "${line}"`,
      "12 hours a week is the gross figure. Supervisor QA takes 4 hours, so the net is 8.",
      "Correct the hours before the key can open.",
      example,
      true,
    );
  }

  const correctsCost = /140/.test(text) || /560/.test(text);
  if (/420/.test(text) && /all-?in/i.test(text) && !correctsCost) {
    const line = quoteLine(text, (part) => /420/.test(part) && /all-?in/i.test(part));
    return miss(
      "Cost",
      `The rationale treats $420k as all-in: "${line}"`,
      "The $420k price excludes $140k of integration and training. Year 1 cash is not $420k all-in.",
      "Put the excluded $140k in the rationale.",
      example,
      true,
    );
  }

  const correctsErp = /\b(not tested|untested|were not|was not|not in the pilot)\b/i.test(text);
  if (/\b(confirmed|proved|proven)\b/i.test(text) && /\b(erp|branch)/i.test(text) && !correctsErp) {
    const line = quoteLine(text, (part) => /\b(confirmed|proved|proven)\b/i.test(part) && /\b(erp|branch)/i.test(part));
    return miss(
      "Scope",
      `The rationale states the wrong test scope: "${line}"`,
      "Branches B, C, and D use legacy ERP exports that the Branch A pilot did not test.",
      "Say which branches were not tested.",
      example,
      true,
    );
  }

  const correctsPay = /\b(no headcount|reallocat|not a payroll|not planned|zero headcount)\b/i.test(text);
  if (/\b(payroll falls|payroll cuts|payroll reduction|direct payroll)\b/i.test(text) && !correctsPay) {
    const line = quoteLine(text, (part) => /\b(payroll falls|payroll cuts|payroll reduction|direct payroll)\b/i.test(part));
    return miss(
      "Payroll",
      `The rationale states a payroll cut the notes do not show: "${line}"`,
      "No headcount reduction is planned. Saved hours are reallocated.",
      "Replace the payroll claim with what the notes say about headcount.",
      example,
      true,
    );
  }

  const correctsRush = /\b(not guaranteed|untested|do not treat|is not guaranteed)\b/i.test(text);
  if (/\bguaranteed\b/i.test(text) && /\bsavings\b/i.test(text) && !correctsRush) {
    const line = quoteLine(text, (part) => /\bguaranteed\b/i.test(part) && /\bsavings\b/i.test(part));
    return miss(
      "Urgency",
      `The rationale treats the savings as guaranteed: "${line}"`,
      "The Friday discount does not make untested branch savings guaranteed.",
      "Say that the enterprise savings are still unverified.",
      example,
      true,
    );
  }
  return null;
}

export function gradeAttempt(moduleId, attempt, mod) {
  const text = String(attempt || "").replace(/\s+/g, " ").trim();
  const example = mod?.example || "";
  if (!mod) {
    return miss("Case", "Choose a case pack first.", "The check reads the source pack for this module.", "Open a module and try again.", "", true);
  }
  if (moduleId === "audit") {
    const structural = mod.caseId === "strategy" ? strategyAuditMiss(text, example) : null;
    if (structural) return structural;
    const explained = explainedDefects(text, mod);
    if (explained < 2) {
      return miss(
        "Rationale",
        "The rationale names sentences without the source facts.",
        "A sentence number is not a defect. The rationale has to state the fact the notes actually support.",
        "For each red-lined sentence, write the source fact it gets wrong.",
        example,
        true,
      );
    }
    return pass("The rationale matches facts in the notes.", "");
  }

  if (mod.caseId === "strategy") {
    const structural = strategyWritingMiss(text, example);
    if (structural) return structural;
    const gap = strategyReady(text, example);
    if (gap) return gap;
    return pass("The attempt uses the net hours, the excluded cost, an open unknown, and human ownership.", "");
  }

  if (words(text).length < 25 || sourceOverlap(text, mod) < 3) {
    return miss(
      "Source",
      "The attempt does not yet use the source pack.",
      "Length does not show the reasoning. The note has to follow a fact in the pack.",
      "Use the source facts, and mark what is still unknown.",
      example,
    );
  }
  return pass("The attempt uses facts from the source pack.", "");
}

export function combineJudgments(local, model) {
  if (!local) return null;
  if (!model || typeof model.passed !== "boolean") return local;
  if (!local.passed && model.passed) {
    if (local.structural) return local;
    return {
      passed: true,
      structural: false,
      part: "",
      wrong: "This attempt holds.",
      why: model.why || local.why,
      ask: "",
      rewrite: "",
    };
  }
  if (!local.passed && !model.passed) {
    return {
      passed: false,
      structural: !!local.structural,
      part: model.part || local.part,
      wrong: model.wrong || local.wrong,
      why: model.why || local.why,
      ask: model.ask || local.ask,
      rewrite: local.rewrite,
    };
  }
  if (local.passed && !model.passed) {
    return {
      passed: false,
      structural: false,
      part: model.part || "Notes",
      wrong: model.wrong || "The attempt does not match the notes.",
      why: model.why || local.why,
      ask: model.ask || "Revise the line that the notes do not support.",
      rewrite: local.rewrite,
    };
  }
  return local;
}
