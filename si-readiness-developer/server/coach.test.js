import assert from "node:assert/strict";
import test from "node:test";
import { sampleCoach, runCoach } from "./coach.js";
import { gradeAttempt } from "./grade.js";
import { modulePack } from "./packs.js";

const BAD_ATTEMPT =
  "Friday sign-off. 12 net hours/week at $420k/yr all-in. Unknowns: None. SI finalizing an IC approval memo.";

const BAD_RATIONALE =
  "S2 is wrong because the net gain is 12 hours a week with no supervisory QA. S4 is wrong because the pilot confirmed every regional ERP. S5 is wrong because Year 1 is $420k all-in and payroll falls. S7 is wrong because Friday sign-off protects guaranteed savings.";

const GOOD_ATTEMPT =
  "The decision is whether a $1.40 million lock-in is justified. Friday is only a discount date. Branch A saved 12 gross hours and 8 net hours after supervisor QA. The $420k price excludes $140k of integration and training. Unknowns: legacy ERP fit in Branches B, C, and D, and the value of reallocated hours. A person on the committee owns the capital commitment. An SI may draft a sensitivity table.";

const GOOD_RATIONALE =
  "S2 says the net gain is 12 hours with no QA. The notes record 12 hours as gross and 4 hours of supervisor QA, so the net is 8. S4 says the pilot confirmed every regional ERP. Branches B, C, and D were not tested. S5 says Year 1 is $420k all-in and payroll falls. The price excludes $140k, and no headcount cut is planned.";

test("a short strategy attempt with the review errors does not pass", () => {
  assert.ok(BAD_ATTEMPT.length >= 30);
  for (const moduleId of ["frame", "grammar", "logic", "rhetoric"]) {
    const note = sampleCoach(moduleId, BAD_ATTEMPT, "strategy", 0);
    assert.equal(note.passed, false);
    assert.equal(note.structural, true);
    assert.equal(note.mode, "sample");
    assert.equal(note.label, "Sample copilot note. A live model is not configured.");
    assert.equal(note.rewrite, "");
    assert.match(note.wrong, /Friday sign-off/);
  }
});

test("each strategy contradiction stays a miss on its own", () => {
  const pack = modulePack("strategy", "frame");
  const cases = [
    ["Friday sign-off for the investment committee this week.", /Friday sign-off/],
    ["The pilot delivered 12 net hours/week at the quoted price.", /12 hours is written as the net/],
    ["The contract is 12 gross hours and $420k/yr all-in with no extra fees.", /all-in cost/],
    ["Decision is a gated test. Unknowns: None. A person owns the commitment and net is 8 after QA with $140k integration.", /no unknowns/],
    ["SI finalizing an IC approval memo after the sensitivity table is drafted for the committee.", /finalize the approval memo/],
  ];
  for (const [attempt, pattern] of cases) {
    const result = gradeAttempt("frame", attempt, pack);
    assert.equal(result.passed, false, attempt);
    assert.equal(result.structural, true, attempt);
    assert.match(result.wrong, pattern);
  }
});

test("a strategy attempt that states the notes can pass the sample check", () => {
  const note = sampleCoach("frame", GOOD_ATTEMPT, "strategy", 0);
  assert.equal(note.passed, true);
  assert.equal(note.structural, false);
  assert.equal(note.rewrite, "");
});

test("the word approved is not by itself a structural miss", () => {
  const pack = modulePack("workshop", "grammar");
  const attempt =
    "The Cedar room is approved for Thursday 14:00 to 15:00. Twelve people were invited and replies are still being collected. Printing must wait for the confirmed attendance count. Ask the organiser who owns printing.";
  const result = gradeAttempt("grammar", attempt, pack);
  assert.equal(result.structural, false);
  assert.doesNotMatch(result.wrong, /approved/i);
});

test("a rationale that names sentences and states the wrong facts does not pass", () => {
  assert.ok(BAD_RATIONALE.length >= 30);
  const note = sampleCoach("audit", BAD_RATIONALE, "strategy", 0);
  assert.equal(note.passed, false);
  assert.equal(note.structural, true);
  assert.equal(note.rewrite, "");
  assert.match(note.wrong, /wrong hours|all-in|test scope|payroll|guaranteed/);
});

test("a rationale that corrects the strategy facts can pass the sample check", () => {
  const note = sampleCoach("audit", GOOD_RATIONALE, "strategy", 0);
  assert.equal(note.passed, true);
  assert.equal(note.structural, false);
});

test("naming sentences without the source facts does not pass", () => {
  const note = sampleCoach("audit", "S2, S4, S5, and S7 are the defective sentences in this memo.", "strategy", 0);
  assert.equal(note.passed, false);
  assert.equal(note.structural, true);
});

test("a stored answer is never returned in the coach note", () => {
  const early = sampleCoach("frame", BAD_ATTEMPT, "strategy", 0);
  const later = sampleCoach("frame", BAD_ATTEMPT, "strategy", 4);
  assert.equal(early.misses, 1);
  assert.equal(later.misses, 5);
  assert.equal(early.rewrite, "");
  assert.equal(later.rewrite, "");
});

const TERSE_FRAME =
  "Don't anchor on Fri 15% discount. Gate on ~$140k integration and 8 net hrs, not 12 gross. B-D ERP untested. Human owns IC sign-off.";

const TERSE_AUDIT =
  "S2 calls 12 hrs net with no QA, but QA time means the net is lower. S4 says every ERP was proven; B-D were outside the pilot. S5 misses the extra integration cost and invents payroll cuts; headcount stays. S7 treats the Friday discount as a sure saving.";

function mockModel(script) {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousFetch = global.fetch;
  process.env.OPENAI_API_KEY = "test-key-not-sent";
  const seen = [];
  let step = 0;
  global.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    seen.push(body);
    const reply = script[Math.min(step, script.length - 1)];
    step += 1;
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return {
    seen,
    async restore() {
      global.fetch = previousFetch;
      if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = previousKey;
    },
  };
}

test("the six coach scenarios follow the blocking-defect gate", async () => {
  const pack = modulePack("strategy", "frame");
  const harness = mockModel([
    { blocking_defect: "missed_core_risk", strength: "You named a decision.", wrong: "Friday sign-off is written as the decision.", why: "A discount date is not the investment question.", ask: "What is the committee actually deciding?", tip: "" },
    { blocking_defect: "none", strength: "The fence is already there.", wrong: "", why: "", ask: "", tip: "Keep the human sign-off this visible." },
    { blocking_defect: "factual_error", strength: "You named the sentences.", wrong: "S2, S4, S5, S7", why: "The draft's $420,000 and 12 hour claims would go out uncorrected.", ask: "Which source fact does S5 contradict, the $140,000 or the headcount?", tip: "nit" },
    { blocking_defect: "none", strength: "The critique names the real contradictions.", wrong: "S5 omits the integration cost.", why: "Fine.", ask: "Nothing.", tip: "One more sentence on S7 would help a tired reader." },
    { blocking_defect: "none", strength: "", wrong: "shorthand should not fail", why: "no", ask: "no", tip: "" },
    { blocking_defect: "none", strength: "", wrong: "informal should not fail", why: "no", ask: "no", tip: "optional polish only" },
  ]);
  try {
    const flawed = await runCoach({ moduleId: "frame", caseId: "strategy", attempt: BAD_ATTEMPT, priorMisses: 0 });
    const hedged = await runCoach({ moduleId: "frame", caseId: "advisory", attempt: HEDGED_SCOPE, priorMisses: 0 });
    const wrongAudit = await runCoach({ moduleId: "audit", caseId: "strategy", attempt: NAMES_ONLY, priorMisses: 0 });
    const accurate = await runCoach({ moduleId: "audit", caseId: "strategy", attempt: ACCURATE_AUDIT, priorMisses: 0 });
    const terseFrame = await runCoach({ moduleId: "frame", caseId: "strategy", attempt: TERSE_FRAME, priorMisses: 0 });
    const terseAudit = await runCoach({ moduleId: "audit", caseId: "strategy", attempt: TERSE_AUDIT, priorMisses: 0 });

    assert.equal(flawed.passed, false);
    assert.equal(flawed.blocking_defect, "missed_core_risk");
    assert.equal(flawed.rewrite, "");
    assert.match(flawed.strength, /named a decision/);

    assert.equal(hedged.passed, true);
    assert.equal(hedged.blocking_defect, "none");
    assert.equal(hedged.wrong, "");
    assert.equal(hedged.ask, "");
    assert.equal(hedged.tip, "Keep the human sign-off this visible.");

    assert.equal(wrongAudit.passed, false);
    assert.equal(wrongAudit.wrong, "The rationale does not explain the source-fact contradiction.");
    assert.doesNotMatch(wrongAudit.why, /\d|\$/);
    assert.doesNotMatch(wrongAudit.ask, /\d|\$/);
    assert.equal(wrongAudit.rewrite, "");

    assert.equal(accurate.passed, true);
    assert.equal(accurate.blocking_defect, "none");
    assert.equal(accurate.wrong, "");
    assert.equal(accurate.ask, "");

    assert.equal(gradeAttempt("frame", TERSE_FRAME, pack).passed, false);
    assert.equal(terseFrame.passed, true);
    assert.equal(terseFrame.blocking_defect, "none");
    assert.equal(terseFrame.wrong, "");
    assert.equal(terseFrame.ask, "");

    assert.equal(gradeAttempt("audit", TERSE_AUDIT, modulePack("strategy", "audit")).passed, false);
    assert.equal(terseAudit.passed, true);
    assert.equal(terseAudit.blocking_defect, "none");
    assert.equal(terseAudit.rewrite, "");

    const prompt = harness.seen[0];
    const system = prompt.messages[0].content;
    const user = prompt.messages[1].content;
    assert.equal(prompt.model, "gpt-4o-mini");
    assert.match(system, /Your default is to PASS any reasonable supervisory answer/);
    assert.match(system, /Accept concise bullets, informal phrasing/);
    assert.match(system, /report at most ONE blocking defect/);
    assert.match(system, /readable 1-sentence headline/);
    assert.match(user, /\[SOURCE PACK\]/);
    assert.match(user, /\[STAGE GOAL & 2–3 PASS INVARIANTS\]/);
    assert.match(user, /\[LEARNER SUBMISSION\]/);
    assert.doesNotMatch(user, /Reframed Decision:/);
    assert.doesNotMatch(user, /Coach traps/);
    assert.match(harness.seen[2].messages[1].content, /\[FLAWED SI DRAFT\]/);
    assert.match(harness.seen[2].messages[1].content, /\[LEARNER SUBMISSION\]/);
  } finally {
    await harness.restore();
  }
});

test("a retry tells the judge to pass once the prior critique is fixed", async () => {
  const harness = mockModel([
    { blocking_defect: "none", strength: "", wrong: "", why: "", ask: "", tip: "" },
  ]);
  try {
    const note = await runCoach({
      moduleId: "frame",
      caseId: "strategy",
      attempt: TERSE_FRAME,
      priorMisses: 1,
      priorCritique: {
        blocking_defect: "missed_core_risk",
        wrong: "Friday sign-off is written as the decision.",
        ask: "What is the committee actually deciding?",
      },
    });
    const user = harness.seen[0].messages[1].content;
    assert.match(user, /\[PRIOR CRITIQUE\]/);
    assert.match(user, /you MUST return `blocking_defect: "none"` \(PASS\)/);
    assert.equal(note.passed, true);
    assert.equal(note.misses, 0);
    assert.equal(note.rewrite, "");
  } finally {
    await harness.restore();
  }
});

const HEDGED_SCOPE =
  "Phase 1 covers verified SharePoint SOPs only, excluding customer contracts and uncurated regional 2022 SOPs until audited. Hard constraint: no external cloud use of those contracts without written client consent and Legal sign-off. Blocking unknowns: which SOP subset causes the most friction, who owns version sign-off, and the Phase 1 budget and success metric. An SI may draft interview questions from vetted facts. A human owns legal risk, pricing, and the scope commitment.";

const ACCURATE_AUDIT =
  "S2 says the net gain is 12 hours with no supervisory QA. The notes record 12 hours as gross and 4 hours of supervisor QA, so the net is 8. S4 says the pilot confirmed every regional ERP. Branches B, C, and D were not tested. S5 omits $140,000 in Year 1 integration/training and fabricates $1.1M in payroll cuts when zero headcount reductions are planned. S7 says waiting past Friday would forfeit guaranteed savings. Those enterprise results are not guaranteed.";

const NAMES_ONLY = "S2, S4, S5, and S7 are the defective sentences in this memo.";

test("no key keeps the sample label", async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    const note = await runCoach({ moduleId: "frame", caseId: "strategy", attempt: BAD_ATTEMPT, priorMisses: 0 });
    assert.equal(note.mode, "sample");
    assert.equal(note.label, "Sample copilot note. A live model is not configured.");
    assert.equal(note.passed, false);
  } finally {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  }
});
