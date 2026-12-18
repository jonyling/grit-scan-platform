import { getCase } from "./cases.js";

const TASK_VERB = /\b(run|send|write|deliver|share|ask|update|test|prepare|move|review|compare|improve|keep|hold|confirm)\b/i;
const GAP_OWNER = /\[UNASSIGNED\]|to be named|not assigned|no owner|unassigned|nobody|no one/i;
const GAP_DUE = /\[NOT SET\]|not set|no date|no deadline|tbd|unset/i;
const BIAS = /\b(sensible|naive|naïve|stupid|ridiculous|obviously|foolish|incompetent|idiotic|wrongheaded|clearly better|should have|the wrong side)\b/i;
const TENTATIVE = /tentative|pending|not approved|not yet approved|needs sign-off|needs approval|awaiting|did not decide|no agreement|was not approved/i;
const CONSTRAINT_LIMIT = /block|limit|cannot|must not|only if|not approved|unapproved|pending|did not|not the|stays open|still open|dispute|do not|not in the/i;
const CONSTRAINT_UNKNOWN = /not named|not set|no owner|no date|nobody|no one|unknown|missing|not known|unassigned|\[NOT SET\]|\[UNASSIGNED\]/i;
const APPROVED_NEGATION = /\b(not yet approved|not approved|was not approved|is not approved|isn't approved|pending approval|needs approval|awaiting approval|unapproved)\b/gi;
const DENY = new Set(["buy", "bought", "sold", "stock", "shares"]);
const FACT_LABEL = { urs: "URS", nvidia: "Nvidia", meridan: "Meridan", meridian: "Meridian" };
const NAME_SKIP = new Set(
  `owner due purpose decisions actions confirmed tentative neutral dispute open issues context cut notes action check the a an and
   run write send ask test improve keep move review compare confirm prepare hold name deliver share update leave
   improve ranking quality reports report methods method small test`.split(/\s+/),
);

function miss(part, wrong, why, ask, rewrite, structural) {
  return { passed: false, part, wrong, why, ask, rewrite, structural: !!structural };
}

function pass(why) {
  return { passed: true, part: "", wrong: "This attempt has the required parts.", why, ask: "", rewrite: "" };
}

function escapeReg(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sections(text, labels) {
  const hits = [];
  const used = new Array(text.length).fill(false);
  const ordered = [...labels].sort((a, b) => b.length - a.length);
  for (const label of ordered) {
    const re = new RegExp(`${escapeReg(label)}\\s*:`, "gi");
    let match;
    while ((match = re.exec(text))) {
      const start = match.index;
      const end = match.index + match[0].length;
      if (used.slice(start, end).some(Boolean)) continue;
      for (let i = start; i < end; i += 1) used[i] = true;
      hits.push({ label, start, contentStart: end });
      break;
    }
  }
  hits.sort((a, b) => a.start - b.start);
  const out = {};
  for (let i = 0; i < hits.length; i += 1) {
    const next = hits[i + 1] ? hits[i + 1].start : text.length;
    out[hits[i].label] = text.slice(hits[i].contentStart, next).trim();
  }
  return out;
}

function wordCount(text) {
  return String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function sentenceBits(text) {
  const shielded = String(text || "")
    .replace(/\b([A-Z])\./g, "$1\u0001")
    .replace(/\b(Mr|Mrs|Ms|Dr|St|vs)\./gi, "$1\u0001");
  return shielded
    .split(/(?<=[.!?])\s+/)
    .map((line) => line.replace(/\u0001/g, ".").trim())
    .filter(Boolean);
}

function cueGroups(cues) {
  return cues.map((cue) => (Array.isArray(cue) ? cue : [cue]));
}

function covers(text, groups) {
  const hay = String(text || "").toLowerCase().replace(/meridian/g, "meridan");
  return groups.every((group) => {
    const alts = Array.isArray(group) ? group : [group];
    return alts.some((cue) => hay.includes(String(cue).toLowerCase()));
  });
}

function noteBlob(notes) {
  return String(notes || "").toLowerCase().replace(/meridian/g, "meridan");
}

function foreignWords(attempt, notes) {
  const hay = noteBlob(notes);
  const found = [];
  const denied = String(attempt || "")
    .toLowerCase()
    .replace(/[^a-z0-9'\s-]/g, " ")
    .split(/\s+/)
    .filter((word) => DENY.has(word));
  found.push(...denied);
  const numbers = String(attempt || "").match(/\b\d+(?:\.\d+)?\b/g) || [];
  for (const num of numbers) {
    if (!hay.includes(num)) found.push(num);
  }
  const bits = sentenceBits(attempt);
  for (const bit of bits) {
    const words = bit.match(/\b[A-Z][a-z]{2,}\b/g) || [];
    words.slice(1).forEach((word) => {
      const token = word.toLowerCase();
      if (NAME_SKIP.has(token) || hay.includes(token)) return;
      if (token === "meridian" && hay.includes("meridan")) return;
      found.push(word);
    });
  }
  return [...new Set(found)];
}

function fieldValues(text, label) {
  const re = new RegExp(`\\b${label}\\s*[:\\-–]\\s*([^\\n.]+)`, "gi");
  const values = [];
  let match;
  while ((match = re.exec(text))) values.push(match[1].trim());
  return values;
}

function inventedOwner(text, practiceCase) {
  const values = fieldValues(text, "Owner");
  for (const value of values) {
    if (GAP_OWNER.test(value)) continue;
    const name = value.replace(/[\[\]]/g, "").trim();
    const hay = practiceCase.notes.toLowerCase();
    const token = name.toLowerCase();
    if (!token || token.length < 2) continue;
    if (practiceCase.assignedOwners.map((item) => item.toLowerCase()).includes(token)) continue;
    if (hay.includes(token) && practiceCase.assignedOwners.length) continue;
    return name;
  }
  return "";
}

function inventedDate(text, practiceCase) {
  const hay = practiceCase.notes.toLowerCase();
  const values = fieldValues(text, "Due");
  const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  for (const value of values) {
    if (GAP_DUE.test(value)) continue;
    const token = value.toLowerCase();
    const weekday = weekdays.find((day) => token.includes(day));
    if (weekday && !hay.includes(weekday)) return value;
    const numbers = token.match(/\d{1,4}/g) || [];
    if (numbers.some((num) => !hay.includes(num))) return value;
    if (!hay.includes(token.replace(/[\[\]]/g, "").trim()) && !GAP_DUE.test(token)) {
      const bare = token.replace(/[\[\]]/g, "").trim();
      if (bare && !hay.includes(bare) && !/^\d/.test(bare)) return value;
    }
  }
  return "";
}

function actionBlocks(section) {
  const lines = sentenceBits(section);
  const blocks = [];
  let current = [];
  const startsTask = (line) => TASK_VERB.test(line) && !/^\s*(owner|due)\b/i.test(line);
  for (const line of lines) {
    if (startsTask(line) && current.some((item) => startsTask(item))) {
      blocks.push(current.join(" "));
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.length) blocks.push(current.join(" "));
  return blocks.filter((block) => TASK_VERB.test(block));
}

function blockHasOwner(block) {
  return GAP_OWNER.test(block) || /\bOwner\s*[:\-–]\s*\S+/i.test(block);
}

function blockHasDue(block) {
  return GAP_DUE.test(block) || /\bDue\s*[:\-–]\s*\S+/i.test(block);
}

function isPassive(sentence) {
  return /\b(is|are|was|were|be|been|being)\s+(?:\w+\s+){0,3}(\w+ed|chosen|given|made|done|set|left|kept|seen|shown)\b/i.test(
    sentence,
  );
}

function isActive(sentence) {
  if (isPassive(sentence)) return false;
  return /^(?:[A-Z][\w']+\s+){0,4}(run|send|write|deliver|ask|test|improve|keep|move|review|compare|confirm|prepare|hold|name)\b/i.test(
    sentence.trim(),
  ) || /\b(will|can)\s+(run|send|write|deliver|ask|test|improve|keep|review|compare|hold)\b/i.test(sentence);
}

function repetitive(text) {
  const bits = sentenceBits(text).map((line) => line.toLowerCase().replace(/\s+/g, " ").trim());
  if (bits.length < 4) return false;
  const counts = new Map();
  for (const bit of bits) counts.set(bit, (counts.get(bit) || 0) + 1);
  const max = Math.max(...counts.values());
  return max >= 3 && max / bits.length >= 0.35;
}

function labeled(text, labels, why, rewrite) {
  const found = sections(text, labels);
  for (const label of labels) {
    if (!(label in found) || wordCount(found[label]) < 2) {
      return {
        found: null,
        miss: miss(label, `${label} is missing.`, why, `Add ${label}: and put the matching notes under it.`, rewrite, true),
      };
    }
  }
  return { found, miss: null };
}

function clip(line, max = 18) {
  const words = String(line || "")
    .replace(/\s+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, max);
  const clean = words.join(" ");
  if (!clean) return "";
  return /[.!?]$/.test(clean) ? clean : `${clean}.`;
}

function cuePhrase(cues) {
  return cueGroups(cues)
    .map((group) => group[0])
    .join(" ");
}

export function stageRewrite(activity, practiceCase) {
  const stored = practiceCase.answers && practiceCase.answers[activity];
  if (stored) return stored;
  const decision = cuePhrase(practiceCase.decisions[0].cues);
  const dispute = practiceCase.dispute.map((group) => group[0]).join(" and ");
  const rawFact = practiceCase.facts[0] || "";
  const fact = rawFact ? `The notes name ${FACT_LABEL[rawFact] || rawFact}.` : "The notes name one concrete fact.";
  const noiseWord = (practiceCase.noise[0] && practiceCase.noise[0][0]) || "introduction";
  const noise = noiseWord === "introduction" ? "an introduction" : `a ${noiseWord}`;
  const actionLines = practiceCase.actions.map(
    (item) => `Run the ${cuePhrase(item.cues)}. Owner: [UNASSIGNED]. Due: [NOT SET].`,
  );
  if (activity === "sort") {
    return [
      `Decisions: Run the ${decision}. It is pending approval.`,
      `Actions: ${actionLines.join(" ")}`,
      `Open issues: The notes leave a dispute about ${dispute}. The owner and the due date are missing. ${fact}`,
      `Cut: The meeting opened with ${noise}.`,
    ].join("\n");
  }
  if (activity === "proof") {
    return [
      `Confirmed vs tentative: Confirmed: ${fact} Tentative: the ${decision} is pending approval.`,
      `Action check: ${actionLines.join(" ")}`,
      `Neutral dispute: The notes record a dispute about ${dispute}. Neither side is chosen.`,
    ].join("\n");
  }
  if (activity === "draft") {
    return [
      "Purpose: Improve the quality of the report described in the notes.",
      `Decisions: The ${decision} is pending approval.`,
      `Actions: ${actionLines.join(" ")}`,
      `Open issues and context: ${fact} The dispute about ${dispute} is still open. The owner and the due date are missing.`,
    ].join("\n");
  }
  const lines = [
    "Purpose: Improve the quality of the report described in the notes.",
    fact,
    `The ${decision} is pending approval.`,
    ...practiceCase.actions.flatMap((item) => [
      `Run the ${cuePhrase(item.cues)}.`,
      "Owner: [UNASSIGNED].",
      "Due: [NOT SET].",
    ]),
    `The dispute about ${dispute} is still open.`,
    "Keep the missing owner visible.",
    "Keep the missing date visible.",
    "An absent reader can see the next step.",
    "Do not invent a name.",
    "Do not invent a date.",
  ];
  const chosen = lines.slice();
  const pads = [
    "Leave every gap in plain sight.",
    "Name the next action in an active verb.",
    "Keep the next step easy to see.",
    "A reader can find the owner.",
    "A reader can find the date.",
    "The note stays with the meeting.",
    "Say only what the meeting recorded.",
    "Keep the dispute in plain words.",
  ];
  let index = 0;
  while (wordCount(chosen.join(" ")) < 105) {
    chosen.push(pads[index] || "Keep this gap visible.");
    index += 1;
    if (index > 12) break;
  }
  while (wordCount(chosen.join(" ")) > 150 && chosen.length > 8) chosen.pop();
  return chosen.map((line) => clip(line, 16)).join(" ");
}

function declaresApproved(text, practiceCase) {
  if (!practiceCase.decisions.some((item) => item.tentative)) return false;
  const stripped = String(text || "").replace(APPROVED_NEGATION, " ");
  return /\b(already approved|is approved|was approved|were approved|has been approved|been approved|approved)\b/i.test(stripped);
}

function siTakesTheGap(text) {
  return sentenceBits(text).some((line) => {
    if (/\b(do not|don't|does not|doesn't|must not|cannot|can't)\b/i.test(line)) return false;
    if (/\b(a person|the person|human)\b/i.test(line) && !/\bSI\b/.test(line)) return false;
    if (/\b(approv\w*|decid\w*)\s+the\b/i.test(line)) return true;
    return /\b(assign\w*|sets?|setting|set the|set a|set an)\b/i.test(line)
      && /\b(owner|deadline|due date|the date|a date|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(line);
  });
}

function mentionsCase(line, practiceCase) {
  const bundles = [
    ...practiceCase.decisions.map((item) => cueGroups(item.cues)),
    ...practiceCase.actions.map((item) => cueGroups(item.cues)),
    practiceCase.dispute,
    ...practiceCase.facts.map((fact) => [[fact]]),
  ];
  return bundles.some((group) => covers(line, group));
}

function hasCue(hay, cue) {
  const needle = String(cue || "").toLowerCase();
  if (!needle) return false;
  if (/^\d+$/.test(needle)) return new RegExp(`\\b${needle}\\b`).test(hay);
  return hay.includes(needle);
}

function northwindSwap(text, why, rewrite) {
  const grossAsNet = /\b12\b/.test(text) && /\bnet\b/i.test(text) && !(/\b8\b/.test(text) && /\bgross\b/i.test(text));
  if (grossAsNet) {
    return miss(
      "Confirmed vs tentative",
      "Gross 12 hours is written as the net saving.",
      why,
      "Write net savings as 8 hours. Gross savings were 12 hours.",
      rewrite,
      true,
    );
  }
  const extraBranches = /\bbranches?\s+b\b/i.test(text) && /\bc\b/i.test(text) && /\bd\b/i.test(text) && !/not in the pilot|were not in|were not tested/i.test(text);
  if (extraBranches) {
    return miss(
      "Confirmed vs tentative",
      "The pilot is extended to branches that were not in it.",
      why,
      "Branches B, C, and D were not in the pilot.",
      rewrite,
      true,
    );
  }
  return null;
}

const AUDIT_FALSEHOOD = {
  harbor: [
    {
      test: /penalty starts at 94|starts at 94 percent/i,
      wrong: "The monthly penalty does not start at 94 percent.",
      ask: "The penalty starts only if the full month is below 85 percent.",
    },
    {
      test: /portal[\s\S]{0,24}4\.2 hours|4\.2 hours/i,
      wrong: "The portal median time is 14 minutes, not 4.2 hours.",
      ask: "4.2 hours is the wait for an incomplete manifest.",
    },
    {
      test: /cancell?ed the 10|pat cancell?ed/i,
      wrong: "Pat did not cancel the 10:00 review.",
      ask: "The review was suggested. It was not approved.",
    },
  ],
};

function auditFalsehood(text, practiceCase, why, rewrite) {
  const rules = AUDIT_FALSEHOOD[practiceCase.id] || [];
  const hit = rules.find((rule) => rule.test.test(text));
  if (!hit) return null;
  return miss("Rationale", hit.wrong, why, hit.ask, rewrite, true);
}

function wrongFact(attempt, practiceCase, why, rewrite) {
  const foreign = foreignWords(attempt, practiceCase.notes);
  if (!foreign.length) return null;
  return miss(
    "Notes",
    `The word "${foreign[0]}" is not in the notes.`,
    why,
    "Remove that fact. Use only what the notes say.",
    rewrite,
  );
}

const ITEM_WHY = {
  Decisions: "Decisions must hold each proposal from the notes.",
  Actions: "Actions must hold each follow-up from the notes.",
  "Open issues": "Open issues must hold the dispute from the notes.",
  Cut: "Cut must hold the greeting or the filler.",
  "Confirmed vs tentative": "A proposal without sign-off must stay tentative.",
  "Action check": "Each action needs a verb, an owner, and a due date from the notes.",
  "Neutral dispute": "The dispute line must stay neutral.",
  Purpose: "Purpose must be one sentence, and it must come first.",
  "Open issues and context": "The context must keep a fact or the dispute from the notes.",
  Length: "The note must be 100 to 150 words.",
  "Short sentences": "Each sentence must stay short.",
  "Active voice": "The next step must use an active verb.",
  Notes: "The note must use only facts from the notes.",
  "Visible gaps": "A missing owner, date, or sign-off must stay visible.",
  "Human verifies": "A person must check the open decision, the owner, and the date.",
  "Hard constraints": "The constraints line must name a limit and a blocking unknown.",
  "SI can draft": "SI may draft the lists or the wording. A person still checks the gaps.",
  Rationale: "The rationale must name defects that are in this draft.",
};

function quoteLine(attempt, part) {
  const text = String(attempt || "");
  const labels = [
    "Confirmed vs tentative",
    "Open issues and context",
    "Neutral dispute",
    "Action check",
    "Open issues",
    "Hard constraints",
    "Human verifies",
    "SI can draft",
    "Decisions",
    "Actions",
    "Purpose",
    "Cut",
  ];
  const found = sections(text, labels);
  const source = (found[part] || text).replace(/\s+/g, " ").trim();
  const words = source.split(/\s+/).filter(Boolean).slice(0, 12);
  return words.join(" ").replace(/"/g, "'");
}

function explainMiss(result, attempt) {
  if (!result || result.passed) return result;
  const quote = quoteLine(attempt, result.part);
  const why = `${ITEM_WHY[result.part] || "This item does not match the notes."} Your line was "${quote}".`;
  return { ...result, why };
}

export function gradeAttempt(activity, attempt, practiceCaseId = "grit") {
  return explainMiss(gradeRaw(activity, attempt, practiceCaseId), attempt);
}

function gradeRaw(activity, attempt, practiceCaseId = "grit") {
  const practiceCase = getCase(practiceCaseId);
  const text = String(attempt || "");
  const rewrite = stageRewrite(activity, practiceCase);
  if (activity === "sort") {
    const why = "A sort that misses a commitment hides the work.";
    const labels = ["Decisions", "Actions", "Open issues", "Cut"];
    const boxed = labeled(text, labels, why, rewrite);
    if (boxed.miss) return boxed.miss;
    const found = boxed.found;
    const thin = labels.find((label) => wordCount(found[label]) < 6);
    if (thin) {
      return miss(thin, "This list is only a heading or a keyword.", why, "Write the fact from the notes in a full line.", rewrite, true);
    }
    const bad = wrongFact(text, practiceCase, why, rewrite);
    if (bad) return bad;
    if (practiceCase.decisions.some((item) => item.tentative) && !TENTATIVE.test(found.Decisions)) {
      return miss("Decisions", "The proposal is written as a closed decision.", why, "Say that it is pending, or that it was not approved.", rewrite, true);
    }
    if (!practiceCase.decisions.every((item) => covers(found.Decisions, cueGroups(item.cues)))) {
      return miss("Decisions", "A decision or proposal from the notes is missing.", why, "Put each proposal from the notes under Decisions.", rewrite);
    }
    if (!practiceCase.actions.every((item) => covers(found.Actions, cueGroups(item.cues)))) {
      return miss("Actions", "A follow-up from the notes is missing.", why, "Put each follow-up under Actions. Start it with a verb.", rewrite);
    }
    if (!covers(found["Open issues"], practiceCase.dispute)) {
      return miss("Open issues", "The dispute from the notes is missing.", why, "Move the unresolved dispute under Open issues.", rewrite);
    }
    if (!covers(found.Cut, practiceCase.noise)) {
      return miss("Cut", "The greeting or filler is not under Cut.", why, "Move introductions and filler under Cut.", rewrite);
    }
    return pass(why);
  }
  if (activity === "proof") {
    const why = "A proposal is not a decision, and a task needs an owner.";
    const labels = ["Confirmed vs tentative", "Action check", "Neutral dispute"];
    const boxed = labeled(text, labels, why, rewrite);
    if (boxed.miss) return boxed.miss;
    const found = boxed.found;
    const bad = wrongFact(text, practiceCase, why, rewrite);
    if (bad) return bad;
    const status = `${found["Confirmed vs tentative"]}\n${found["Action check"]}`;
    if (practiceCase.decisions.some((item) => item.tentative) && !TENTATIVE.test(status)) {
      return miss("Confirmed vs tentative", "A proposal is written as a decision.", why, "Mark that proposal Tentative, or write that it is pending approval.", rewrite);
    }
    const blocks = actionBlocks(found["Action check"]);
    if (blocks.length < practiceCase.actions.length) {
      return miss("Action check", "A follow-up from the notes is missing.", why, "Add each follow-up. Give it a verb, an owner, and a due date.", rewrite);
    }
    const thin = blocks.find((block) => !blockHasOwner(block) || !blockHasDue(block));
    if (thin) {
      return miss("Action check", "An action is missing an owner or a due date.", why, "Add Owner and Due on that action. Use [UNASSIGNED] or [NOT SET] when the notes are silent.", rewrite);
    }
    const owner = inventedOwner(found["Action check"], practiceCase);
    if (owner) {
      return miss("Action check", `${owner} is not named as the owner in the notes.`, why, "Replace that name with [UNASSIGNED], or with the owner the notes name.", rewrite);
    }
    const date = inventedDate(found["Action check"], practiceCase);
    if (date) {
      return miss("Action check", `The due date "${date}" is not in the notes.`, why, "Replace that date with [NOT SET], or with the date the notes name.", rewrite);
    }
    if (BIAS.test(found["Neutral dispute"])) {
      return miss("Neutral dispute", "The dispute line takes a side.", why, "Rewrite the dispute as one unbiased sentence.", rewrite);
    }
    if (!covers(found["Neutral dispute"], practiceCase.dispute)) {
      return miss("Neutral dispute", "The dispute from the notes is missing.", why, "State the disagreement from the notes in one unbiased sentence.", rewrite);
    }
    if (practiceCase.id === "northwind") {
      const swapped = northwindSwap(text, why, rewrite);
      if (swapped) return swapped;
    }
    return pass(why);
  }
  if (activity === "draft") {
    const why = "A reader needs the purpose first, then the real decisions.";
    const labels = ["Purpose", "Decisions", "Actions", "Open issues and context"];
    const boxed = labeled(text, labels, why, rewrite);
    if (boxed.miss) return boxed.miss;
    const found = boxed.found;
    const bad = wrongFact(text, practiceCase, why, rewrite);
    if (bad) return bad;
    const indexes = labels.map((label) => text.search(new RegExp(`${escapeReg(label)}\\s*:`, "i")));
    if (indexes[0] > Math.min(...indexes.slice(1))) {
      return miss("Purpose", "Purpose is not the first heading.", why, "Move Purpose above the other three headings.", rewrite);
    }
    if (sentenceBits(found.Purpose).length !== 1) {
      return miss("Purpose", "Purpose is not one sentence.", why, "Rewrite Purpose as one sentence.", rewrite);
    }
    if (!practiceCase.decisions.every((item) => covers(found.Decisions, cueGroups(item.cues)))) {
      return miss("Decisions", "A decision or proposal from the notes is missing.", why, "Add the proposal from the notes under Decisions.", rewrite);
    }
    if (practiceCase.decisions.some((item) => item.tentative) && !TENTATIVE.test(found.Decisions)) {
      return miss("Decisions", "A proposal is written as a decision.", why, "Mark it Tentative, or write that it is pending approval.", rewrite);
    }
    const blocks = actionBlocks(found.Actions);
    if (blocks.length < practiceCase.actions.length || blocks.some((block) => !blockHasOwner(block) || !blockHasDue(block))) {
      return miss("Actions", "An action is missing a verb, an owner, or a due date.", why, "Give each action a verb, an owner or [UNASSIGNED], and a due date or [NOT SET].", rewrite);
    }
    const owner = inventedOwner(found.Actions, practiceCase);
    if (owner) {
      return miss("Actions", `${owner} is not named as the owner in the notes.`, why, "Replace that name with [UNASSIGNED].", rewrite);
    }
    const date = inventedDate(found.Actions, practiceCase);
    if (date) {
      return miss("Actions", `The due date "${date}" is not in the notes.`, why, "Replace that date with [NOT SET].", rewrite);
    }
    if (!covers(found["Open issues and context"], practiceCase.dispute) && !covers(found["Open issues and context"], practiceCase.facts.map((fact) => [fact]))) {
      return miss("Open issues and context", "The context leaves out a fact the notes need.", why, "Add the dispute or the key fact from the notes.", rewrite);
    }
    return pass(why);
  }
  if (activity === "frame") {
    const why = "A person still has to check the gaps. Name the hard constraints. SI can draft the wording.";
    const found = sections(text, ["Human verifies", "Hard constraints", "SI can draft"]);
    const human = found["Human verifies"] || "";
    const limits = found["Hard constraints"] || "";
    const drafted = found["SI can draft"] || "";
    if (wordCount(human) < 8) {
      return miss("Human verifies", "Human verifies is missing.", why, "Write what a person must check.", rewrite, true);
    }
    if (declaresApproved(human, practiceCase)) {
      return miss("Human verifies", "An unapproved item is written as approved.", why, "Write that it is pending approval, or that it was not approved.", rewrite, true);
    }
    if (!/owner|date|due|approv|tentative|dispute|unassigned|not set|not named|not approved|did not decide|pending/i.test(human)) {
      return miss("Human verifies", "The human line does not name a gap in the notes.", why, "Name the missing owner, the missing date, or the open decision.", rewrite, true);
    }
    if (wordCount(drafted) < 8) {
      return miss("SI can draft", "SI can draft is missing.", why, "Say that SI may draft the lists or the wording.", rewrite, true);
    }
    if (siTakesTheGap(drafted)) {
      return miss("SI can draft", "SI is asked to assign an owner or set a deadline.", why, "Leave the owner and the deadline with a person. Let SI draft the wording.", rewrite, true);
    }
    if (!/draft|sort|word|list|minute|layout|note/i.test(drafted)) {
      return miss("SI can draft", "The SI line does not name a drafting task.", why, "Say that SI may draft the lists or the wording.", rewrite, true);
    }
    if (wordCount(limits) < 8) {
      return miss("Hard constraints", "Hard constraints is missing.", why, "Name a hard limit and a blocking unknown.", rewrite, true);
    }
    if (!CONSTRAINT_LIMIT.test(limits) || !CONSTRAINT_UNKNOWN.test(limits)) {
      return miss("Hard constraints", "The constraints line does not name a limit and a blocking unknown.", why, "Name what blocks the next step, and name what is still unknown.", rewrite, true);
    }
    if (!mentionsCase(limits, practiceCase)) {
      return miss("Hard constraints", "The constraints line does not use a fact from the notes.", why, "Name a limit or an unknown that is in the notes.", rewrite, true);
    }
    const bad = wrongFact(text, practiceCase, why, rewrite);
    if (bad) return bad;
    return pass(why);
  }
  if (activity === "audit") {
    const why = "The rationale has to name a defect that is in the draft.";
    const defects = (practiceCase.audit || []).filter((item) => item.defect);
    const safe = (practiceCase.audit || []).find((item) => item.safe);
    const hay = text.toLowerCase();
    if (wordCount(text) < 12) {
      return miss("Rationale", "The rationale is too short to name a defect.", why, "Name two defects from the draft, in your own words.", rewrite, true);
    }
    const safeLine = safe ? safe.text.toLowerCase().slice(0, 28) : "";
    if (safeLine && hay.includes(safeLine) && /wrong|defect|mistake|invented|false/.test(hay)) {
      return miss("Rationale", "That sentence matches the notes. It is not a defect.", why, "Leave the accurate unknown out of the defect list.", rewrite, true);
    }
    const falsehood = auditFalsehood(text, practiceCase, why, rewrite);
    if (falsehood) return falsehood;
    const explained = defects.filter((item) => (item.defect.anchor || []).some((word) => hasCue(hay, word)));
    if (explained.length < 2) {
      const mentioned = defects.filter((item) => (item.defect.theme || []).some((word) => hasCue(hay, word)));
      if (mentioned.length >= 2) {
        return miss("Rationale", "The rationale uses words from the draft, but the facts do not match the notes.", why, "Say the fact the draft changed. Use the figure from the notes.", rewrite, true);
      }
      return miss("Rationale", "The rationale does not name two defects from this draft.", why, "Name the fact the draft changed, and name a second defect.", rewrite, true);
    }
    return pass(why);
  }
  if (activity === "plain") {
    const why = "A passive or padded note hides who must act.";
    const count = wordCount(text);
    if (count < 100 || count > 150) {
      return miss("Length", "This note is not 100 to 150 words.", why, "Edit the note until it is 100 to 150 words.", rewrite);
    }
    const bits = sentenceBits(text);
    const lengths = bits.map((line) => wordCount(line));
    const average = lengths.reduce((sum, n) => sum + n, 0) / (lengths.length || 1);
    if (!lengths.length || lengths.some((n) => n > 24) || average > 18) {
      return miss("Short sentences", "A sentence is too long.", why, "Split the long sentence. Keep each one near 15 words.", rewrite);
    }
    const passive = bits.filter((line) => isPassive(line)).length;
    const active = bits.filter((line) => isActive(line)).length;
    if (passive > active || active < 2) {
      return miss("Active voice", "The note hides who must act.", why, "Use an active verb for the next step. Name the actor or use [UNASSIGNED].", rewrite);
    }
    if (repetitive(text) || !covers(text, cueGroups(practiceCase.decisions[0].cues))) {
      return miss("Notes", "The note does not carry the decision from the notes.", why, "Replace the filler with the decision, the action, and the open dispute.", rewrite);
    }
    const bad = wrongFact(text, practiceCase, why, rewrite);
    if (bad) return bad;
    if (practiceCase.actions.some((item) => !item.owner) && !GAP_OWNER.test(text)) {
      return miss("Visible gaps", "The missing owner is hidden.", why, "Write [UNASSIGNED], or write that the owner is not named.", rewrite);
    }
    if (practiceCase.actions.some((item) => !item.due) && !GAP_DUE.test(text)) {
      return miss("Visible gaps", "The missing date is hidden.", why, "Write [NOT SET], or write that the date is not set.", rewrite);
    }
    if (practiceCase.decisions.some((item) => item.tentative) && !TENTATIVE.test(text)) {
      return miss("Visible gaps", "A proposal is written as a decision.", why, "Mark the proposal Tentative, or write that it is pending approval.", rewrite);
    }
    const owner = inventedOwner(text, practiceCase);
    if (owner) {
      return miss("Visible gaps", `${owner} is not named as the owner in the notes.`, why, "Replace that name with [UNASSIGNED].", rewrite);
    }
    return pass(why);
  }
  return null;
}

export function combineJudgments(local, model) {
  if (!local) return null;
  if (!model || typeof model.passed !== "boolean") return local;
  if (!local.passed && model.passed) {
    if (local.structural) return local;
    return {
      passed: true,
      part: "",
      wrong: "This attempt has the required parts.",
      why: model.why || local.why,
      ask: "",
      rewrite: "",
    };
  }
  if (local.passed && !model.passed) {
    return {
      passed: false,
      part: model.part || "Notes",
      wrong: model.wrong || "The attempt does not match the notes.",
      why: model.why || local.why,
      ask: model.ask || "Revise the line that the notes do not support.",
      rewrite: local.rewrite,
    };
  }
  return local;
}
