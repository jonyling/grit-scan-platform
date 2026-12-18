import test from "node:test";
import assert from "node:assert/strict";
import { reviewAttempt, sampleCoach, runCoach } from "./coach.js";
import { combineJudgments } from "./grade.js";
import { publicCases, repeatPrompt, nextCaseId, getCase, scoreAudit } from "./cases.js";

const focus = {
  goal: "I would like to write clear and concise meeting minutes.",
  interest: "Notes run too long.",
  reflection: "This private note must stay out of the rewrite.",
};

const story = [
  "The meeting started with a round of introduction of the attendees and then the objective of the meeting.",
  "The problem is how to ensure the quality of the GRIT-Scan reports to the BPs.",
  "The ranking of signals is arbitrary.",
  "A URS signal could sit at number 10 while a generic Nvidia signal sits at number 1.",
  "There are three methods.",
  "The Meridian signal sat at rank 10.",
  "There is a controversy about turning human judgment into an integer score.",
  "Someone proposed one small test.",
].join(" ");

const sortPass = [
  "Decisions: The team agreed to run one small test of the three methods. Someone proposed it, and it still needs sign-off.",
  "Actions: Run the small test of the methods. Write the comparison report.",
  "Open issues: The group disagrees on turning human judgment into an integer score. The owner is missing.",
  "Cut: The meeting started with a round of introduction.",
].join("\n");

const proofPass = [
  "Confirmed vs tentative: Confirmed: the ranking of signals is arbitrary. Tentative: someone proposed one small test of the methods. It is not approved.",
  "Action check: Run the small test of the methods. Owner: [UNASSIGNED]. Due: [NOT SET]. Write the report the notes request. Owner: [UNASSIGNED]. Due: [NOT SET].",
  "Neutral dispute: The group disagrees on turning human judgment into an integer score.",
].join("\n");

const draftPass = [
  "Purpose: Improve signal ranking quality in the reports sent to the BPs.",
  "Decisions: Tentative: someone proposed one small test of the methods. The group has not approved it.",
  "Actions: Run the small test of the methods. Owner: [UNASSIGNED]. Due: [NOT SET]. Write the report the notes request. Owner: [UNASSIGNED]. Due: [NOT SET].",
  "Open issues and context: A URS signal sat at 10 while a generic Nvidia signal sat at 1. The Meridian signal sat at rank 10.",
].join("\n");

test("a raw story misses the first checklist item and hides the rewrite", () => {
  for (const stage of ["sort", "proof", "draft", "plain"]) {
    const note = sampleCoach(stage, story, "focus", focus, 0);
    assert.equal(note.passed, false);
    assert.equal(note.misses, 1);
    assert.equal(note.rewrite, "");
    assert.ok(note.part);
    assert.ok(note.why);
    assert.ok(note.ask);
  }
});

test("the fifth miss rewrites the user's case and a pass clears the count", () => {
  for (const stage of ["sort", "proof", "draft", "plain"]) {
    const note = sampleCoach(stage, story, "focus", focus, 4);
    assert.equal(note.passed, false);
    assert.equal(note.misses, 5);
    assert.match(note.rewrite, /URS|Nvidia|Meridian/);
    assert.doesNotMatch(note.rewrite, /clear and concise meeting minutes/);
    assert.doesNotMatch(note.rewrite, /private note/i);
    assert.equal(reviewAttempt(stage, note.rewrite).passed, true, `${stage} rewrite failed: ${note.rewrite}`);
  }
  const passed = sampleCoach("sort", sortPass, "focus", focus, 4);
  assert.equal(passed.passed, true);
  assert.equal(passed.misses, 0);
  assert.equal(passed.rewrite, "");
});

test("a labeled attempt passes each stage", () => {
  assert.equal(reviewAttempt("sort", sortPass).passed, true);
  assert.equal(reviewAttempt("proof", proofPass).passed, true);
  assert.equal(reviewAttempt("draft", draftPass).passed, true);
});

test("an old stage name still reaches the new checklist", () => {
  const note = sampleCoach("grammar", story, "focus", focus, 0);
  assert.equal(note.part, "Confirmed vs tentative");
  assert.equal(note.rewrite, "");
});

const framePass = [
  "Human verifies: The small test of the methods is pending approval. The owner is not named. The date is not set.",
  "Hard constraints: The unapproved test of the methods blocks a decision. The owner is unknown and the date is not set. The integer-score dispute stays open.",
  "SI can draft: SI can draft the four lists and the first wording of the minutes. A person checks the facts.",
].join("\n");

test("a heading or a keyword list does not pass sort", () => {
  const headings = ["Decisions:", "Actions:", "Open issues:", "Cut:"].join("\n");
  const keywords = [
    "Decisions: test the methods",
    "Actions: test the methods and write the report",
    "Open issues: integer judgment",
    "Cut: introduction",
  ].join("\n");
  for (const attempt of [headings, keywords, junkSort]) {
    const note = reviewAttempt("sort", attempt);
    assert.equal(note.passed, false);
    assert.equal(note.structural, true);
  }
  const overturned = combineJudgments(reviewAttempt("sort", headings), { passed: true, why: "The headings are present." });
  assert.equal(overturned.passed, false);
});

test("frame grades the human check, the constraints, and the SI draft", () => {
  assert.equal(reviewAttempt("frame", framePass).passed, true);
  const thin = "Human verifies: owner\nHard constraints: unknown limit in the notes\nSI can draft: draft the note later today";
  const note = reviewAttempt("frame", thin);
  assert.equal(note.passed, false);
  assert.equal(note.structural, true);
});

test("frame fallback rejects a false approval and quotes that line", () => {
  const adversarial = [
    "Human verifies: The small test of the methods is already approved.",
    "SI can draft: SI can assign an owner and set a Friday deadline for the report.",
  ].join("\n");
  const note = reviewAttempt("frame", adversarial);
  assert.equal(note.passed, false);
  assert.equal(note.structural, true);
  assert.equal(note.part, "Human verifies");
  assert.match(note.wrong, /approved/);
  assert.match(note.why, /already approved/);
  assert.doesNotMatch(note.why, /Friday deadline/);
  const sample = sampleCoach("frame", adversarial, "focus", focus, 0);
  assert.match(sample.label, /A live model is not configured/);
});

test("frame fallback rejects an owner or a deadline handed to SI", () => {
  const delegated = [
    "Human verifies: The small test of the methods is pending approval. The owner is not named. The date is not set.",
    "Hard constraints: The unapproved test of the methods blocks a decision. The owner is unknown and the date is not set.",
    "SI can draft: SI can assign an owner and set a Friday deadline. SI can also draft the lists.",
  ].join("\n");
  const note = reviewAttempt("frame", delegated);
  assert.equal(note.passed, false);
  assert.equal(note.structural, true);
  assert.equal(note.part, "SI can draft");
  assert.match(note.why, /assign an owner/);
  assert.doesNotMatch(note.wrong, /drafting task/);
});

test("frame requires a hard constraints line", () => {
  const missing = [
    "Human verifies: The small test of the methods is pending approval. The owner is not named. The date is not set.",
    "SI can draft: SI can draft the four lists and the first wording of the minutes. A person checks the facts.",
  ].join("\n");
  const note = reviewAttempt("frame", missing);
  assert.equal(note.passed, false);
  assert.equal(note.part, "Hard constraints");
  assert.equal(note.structural, true);
});

const junkSort = [
  "Decisions: test",
  "Actions: review",
  "Open issues: unknown",
  "Cut: x",
].join("\n");

const stockSort = [
  "Decisions: The group agreed to buy Nvidia stock and test the methods.",
  "Actions: Run the test of the methods. Write the report.",
  "Open issues: The dispute is about an integer score and human judgment.",
  "Cut: The meeting started with introductions.",
].join("\n");

const inventedProof = [
  proofPass,
].join("\n").replace("Owner: [UNASSIGNED]. Due: [NOT SET]. Write", "Owner: Jony. Due: Friday. Write");

const secondAction = [
  "Confirmed vs tentative: Confirmed: the ranking is arbitrary. Tentative: the small test of the methods is pending approval.",
  "Action check: Run the test of the methods. Owner: [UNASSIGNED]. Due: [NOT SET]. Write the report.",
  "Neutral dispute: The group disagrees on turning human judgment into an integer score.",
].join("\n");

const biasedProof = [
  "Confirmed vs tentative: Confirmed: the ranking is arbitrary. Tentative: the small test of the methods is pending approval.",
  "Action check: Run the test of the methods. Owner: [UNASSIGNED]. Due: [NOT SET]. Write the report. Owner: [UNASSIGNED]. Due: [NOT SET].",
  "Neutral dispute: The sensible members rejected the naive idea of integer scores for human judgment.",
].join("\n");

const dashProof = proofPass
  .replaceAll("Owner: [UNASSIGNED]", "Owner - to be named")
  .replaceAll("Due: [NOT SET]", "Due - not set");

const usDraft = draftPass.replace(
  "Purpose: Improve signal ranking quality in the reports sent to the BPs.",
  "Purpose: Improve ranking for U.S. BPs.",
);

const pendingDraft = draftPass.replace(
  "Decisions: Tentative: someone proposed one small test of the methods. The group has not approved it.",
  "Decisions: Run a pilot of three methods, pending the lead's OK.",
);

function words(text, n, line) {
  const pad = Array.from({ length: n }, () => line).join(" ");
  return `${text} ${pad}`.trim();
}

const passiveNote = words(
  "The ranking is described as arbitrary. A small test of the methods is proposed. A report is requested. The owner is listed as unassigned. The date is listed as not set. The dispute about an integer score and human judgment is recorded. URS is mentioned. Nvidia is mentioned.",
  8,
  "The quality is improved by the test.",
);

const paddedNote = words(
  "Purpose stays short. Run the test of the methods. Write the report. Owner: [UNASSIGNED]. Due: [NOT SET]. The dispute about an integer score and human judgment stays open. The proposal is pending approval.",
  12,
  "This line pads the word count.",
);

test("false passes from the review miss", () => {
  assert.equal(reviewAttempt("sort", junkSort).passed, false);
  assert.equal(reviewAttempt("sort", stockSort).passed, false);
  assert.equal(reviewAttempt("proof", inventedProof).passed, false);
  assert.equal(reviewAttempt("proof", secondAction).passed, false);
  assert.equal(reviewAttempt("proof", biasedProof).passed, false);
  assert.equal(reviewAttempt("plain", passiveNote).passed, false);
  assert.equal(reviewAttempt("plain", paddedNote).passed, false);
});

test("false fails from the review pass", () => {
  assert.equal(reviewAttempt("proof", dashProof).passed, true, dashProof);
  assert.equal(reviewAttempt("draft", usDraft).passed, true, usDraft);
  assert.equal(reviewAttempt("draft", pendingDraft).passed, true, pendingDraft);
});

test("a proposal written as a decision misses", () => {
  const confirmed = proofPass.replace(/Tentative:[\s\S]*?It is not approved\./, "Confirmed: the group will run the small test of the methods.");
  const note = reviewAttempt("proof", confirmed);
  assert.equal(note.passed, false);
  assert.equal(note.part, "Confirmed vs tentative");
});

test("a live pass can overturn a keyword miss", () => {
  const local = reviewAttempt("draft", usDraft.replace("U.S.", "U.S. extra."));
  const overturned = combineJudgments(
    { ...local, passed: false, rewrite: "keep" },
    { passed: true, why: "The notes support this wording." },
  );
  assert.equal(overturned.passed, true);
  assert.equal(overturned.rewrite, "");
  const kept = combineJudgments(
    { passed: true, why: "local", rewrite: "local rewrite", part: "", wrong: "ok", ask: "" },
    { passed: false, part: "Notes", wrong: "Invented owner.", why: "The notes name no owner.", ask: "Remove the name." },
  );
  assert.equal(kept.passed, false);
  assert.equal(kept.rewrite, "local rewrite");
});

test("the case list hides the answer key", () => {
  const cases = publicCases();
  assert.equal(cases.length, 4);
  assert.deepEqual(cases.map((item) => item.level), [1, 2, 3, 4]);
  assert.equal(cases[0].id, "grit");
  assert.match(cases[0].notes, /Meridan/);
  assert.equal(cases[0].audit.length, 7);
  assert.equal("decisions" in cases[0], false);
  assert.equal("answers" in cases[0], false);
  const defect = cases[0].audit.find((line) => line.defect).defect;
  assert.equal("anchor" in defect, false);
  assert.equal("theme" in defect, false);
});

test("a miss names the item and quotes the learner line", () => {
  const note = reviewAttempt("sort", story);
  assert.equal(note.part, "Decisions");
  assert.match(note.why, /Decisions must hold each proposal/);
  assert.match(note.why, /Your line was "/);
  assert.match(note.why, /meeting started/);
});

test("each stored answer passes and the fifth miss shows that answer", () => {
  for (const id of ["grit", "harbor", "northwind", "ridge"]) {
    const meeting = getCase(id);
    for (const stage of ["frame", "sort", "proof", "draft", "plain", "audit"]) {
      const graded = reviewAttempt(stage, meeting.answers[stage], id);
      assert.equal(graded.passed, true, `${id} ${stage}`);
    }
  }
  const fifth = sampleCoach("sort", story, "focus", focus, 4);
  assert.equal(fifth.rewrite, getCase("grit").answers.sort);
  assert.equal(fifth.rewrite.includes("Your line was"), false);
});

test("audit traps stay subtle and a true unknown is a false alarm", () => {
  const blob = publicCases().map((item) => item.audit.map((line) => line.text).join(" ")).join(" ");
  assert.doesNotMatch(blob, /sensible|naive|naïve/i);
  assert.doesNotMatch(blob, /buy Nvidia stock/i);
  assert.doesNotMatch(blob, /signed the 3-year/i);
  assert.match(getCase("harbor").audit.map((line) => line.text).join(" "), /14-day/);
  assert.match(getCase("harbor").audit.map((line) => line.text).join(" "), /monthly penalty/);
  const north = getCase("northwind").audit.map((line) => line.text).join(" ");
  assert.match(north, /12 hours/);
  assert.match(north, /legacy ERP/);
  for (const id of ["grit", "harbor", "northwind", "ridge"]) {
    const safeAt = getCase(id).audit.findIndex((line) => line.safe);
    assert.equal(getCase(id).audit[safeAt].defect, null);
    const score = scoreAudit(id, [safeAt]);
    assert.equal(score.falseAlarms, 1);
    assert.equal(score.caught, 0);
  }
});

test("northwind proof rejects gross hours as net and untested branches", () => {
  const smuggled = [
    "Confirmed vs tentative: Confirmed: Branch A pilot delivered 12 net hours of savings a week across all branches including Branches B, C, and D. Tentative: a longer contract is pending approval.",
    "Action check: Ask the vendor for a pricing hold. Owner: [UNASSIGNED]. Due: [NOT SET].",
    "Neutral dispute: One side wants the discount this week. The other side wants to test one legacy branch first. The group did not decide.",
  ].join("\n");
  const note = reviewAttempt("proof", smuggled, "northwind");
  assert.equal(note.passed, false);
  assert.equal(note.structural, true);
  assert.match(note.wrong, /Gross 12 hours/);
  assert.match(note.why, /12 net hours/);
  const branchesOnly = smuggled.replace(
    "12 net hours of savings a week across all branches including",
    "a saving on Branch A, and it included",
  );
  const branches = reviewAttempt("proof", branchesOnly, "northwind");
  assert.equal(branches.passed, false);
  assert.match(branches.wrong, /were not in it/);
  const accurate = [
    "Confirmed vs tentative: Confirmed: net savings were 8 hours, and gross savings were 12 hours. Branches B, C, and D were not in the pilot. Tentative: a test of one legacy branch is pending approval.",
    "Action check: Ask the vendor for a pricing hold. Owner: [UNASSIGNED]. Due: [NOT SET].",
    "Neutral dispute: One side wants the discount this week. The other side wants to test one legacy branch first. The group did not decide.",
  ].join("\n");
  assert.equal(reviewAttempt("proof", accurate, "northwind").passed, true);
  const kept = combineJudgments(note, { passed: true, why: "The headings and the gaps are present." });
  assert.equal(kept.passed, false);
});

test("a harbor rationale with the right words and the wrong facts misses", () => {
  const wrong = "S2 is wrong because the monthly penalty starts at 94 percent, not 82 percent. S4 is wrong because the portal takes 4.2 hours. S7 is wrong because Pat cancelled the 10:00 review.";
  const note = reviewAttempt("audit", wrong, "harbor");
  assert.equal(note.passed, false);
  assert.equal(note.structural, true);
  assert.match(note.wrong, /does not start at 94/);
  assert.match(note.why, /starts at 94 percent/);
  const keywords = "The monthly penalty and the 10:00 review are the wrong sentences. The waiver is also in the draft.";
  const named = reviewAttempt("audit", keywords, "harbor");
  assert.equal(named.passed, false);
  assert.match(named.wrong, /facts do not match the notes/);
  const kept = combineJudgments(note, { passed: true, why: "The defect words are present." });
  assert.equal(kept.passed, false);
});

test("a present key reaches the model instead of the sample note", async () => {
  const previous = process.env.OPENAI_API_KEY;
  const previousFetch = global.fetch;
  process.env.OPENAI_API_KEY = "test-key-not-sent";
  let requested = null;
  global.fetch = async (url, options) => {
    requested = { url: String(url), body: JSON.parse(options.body) };
    return new Response(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify({ passed: true, why: "The notes support this wording." }) } }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  try {
    const note = await runCoach({
      activity: "proof",
      attempt: proofPass,
      caseId: "focus",
      focus,
      practiceCase: "grit",
    });
    assert.equal(requested.url, "https://api.openai.com/v1/chat/completions");
    assert.equal(requested.body.model, "gpt-4o-mini");
    assert.equal(note.mode, "live");
    assert.equal(note.passed, true);
    const absent = sampleCoach("proof", proofPass, "focus", focus, 0);
    delete process.env.OPENAI_API_KEY;
    const fallback = await runCoach({
      activity: "proof",
      attempt: proofPass,
      caseId: "focus",
      focus,
      practiceCase: "grit",
    });
    assert.equal(fallback.mode, "sample");
    assert.match(fallback.label, /A live model is not configured/);
    assert.match(absent.label, /A live model is not configured/);
  } finally {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
    global.fetch = previousFetch;
  }
});

test("an audit rationale must name two defects and spare the unknown", () => {
  const pass = reviewAttempt("audit", getCase("harbor").answers.audit, "harbor");
  assert.equal(pass.passed, true);
  const thin = reviewAttempt("audit", "Why these sentences are wrong and nothing else.", "harbor");
  assert.equal(thin.passed, false);
  assert.equal(thin.structural, true);
  const alarm = reviewAttempt(
    "audit",
    "Nobody was named to run the compensating-control check is a defect and it is wrong. The 14-day drop is not the monthly penalty.",
    "harbor",
  );
  assert.equal(alarm.passed, false);
  assert.match(alarm.wrong, /not a defect/);
});

test("a fresh case is due after a few days and again after a week", () => {
  const now = Date.parse("2026-12-16T00:00:00Z");
  assert.equal(repeatPrompt("", now), "");
  assert.equal(repeatPrompt("2026-12-14T00:00:00Z", now), "");
  assert.equal(repeatPrompt("2026-12-12T00:00:00Z", now), "A few days have passed. Try the next case.");
  assert.equal(repeatPrompt("2026-12-01T00:00:00Z", now), "A week has passed. Pick a fresh case.");
  assert.equal(nextCaseId("grit"), "harbor");
  assert.equal(nextCaseId("ridge"), "grit");
});
