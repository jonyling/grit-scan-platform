import assert from "node:assert/strict";
import test from "node:test";
import { sampleCoach, runCoach } from "./coach.js";
import { combineJudgments, gradeAttempt } from "./grade.js";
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

test("a structural miss stays a miss when the model would pass it", () => {
  const local = gradeAttempt("frame", BAD_ATTEMPT, modulePack("strategy", "frame"));
  const combined = combineJudgments(local, {
    passed: true,
    part: "",
    wrong: "This attempt holds.",
    why: "The model agreed.",
    ask: "",
  });
  assert.equal(combined.passed, false);
  assert.equal(combined.structural, true);
  assert.match(combined.wrong, /Friday sign-off/);
});

test("the fifth miss may show a stored example, and earlier misses do not", () => {
  const early = sampleCoach("frame", BAD_ATTEMPT, "strategy", 0);
  const later = sampleCoach("frame", BAD_ATTEMPT, "strategy", 4);
  assert.equal(early.misses, 1);
  assert.equal(early.rewrite, "");
  assert.equal(later.misses, 5);
  assert.match(later.rewrite, /140k/);
  assert.notEqual(later.rewrite, BAD_ATTEMPT);
});

test("a live call sends traps and questions and cannot pass a structural miss", async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousFetch = global.fetch;
  process.env.OPENAI_API_KEY = "test-key-not-sent";
  let seen = null;
  global.fetch = async (url, options) => {
    seen = { url, body: JSON.parse(options.body), auth: options.headers.Authorization };
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ passed: true, part: "", wrong: "ok", why: "ok", ask: "" }) } }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  try {
    const note = await runCoach({ moduleId: "frame", caseId: "strategy", attempt: BAD_ATTEMPT, priorMisses: 0 });
    assert.equal(seen.url, "https://api.openai.com/v1/chat/completions");
    assert.equal(seen.body.model, "gpt-4o-mini");
    assert.equal(seen.body.temperature, 0.2);
    assert.match(seen.auth, /^Bearer /);
    assert.match(seen.body.messages[1].content, /Friday deadline/);
    assert.match(seen.body.messages[1].content, /15% discount/);
    assert.equal(note.mode, "live");
    assert.equal(note.passed, false);
    assert.equal(note.structural, true);
    assert.equal(note.rewrite, "");
    assert.match(note.wrong, /Friday sign-off/);
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  }
});

test("a live miss explains the gap and does not return the attempt as a draft", async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousFetch = global.fetch;
  process.env.OPENAI_API_KEY = "test-key-not-sent";
  global.fetch = async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                passed: false,
                part: "Decision",
                wrong: "Friday is doing the work of the decision.",
                why: "The discount date is not the investment question.",
                ask: "Name the multi-year decision.",
                rewrite: BAD_ATTEMPT,
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  try {
    const note = await runCoach({ moduleId: "audit", caseId: "strategy", attempt: BAD_RATIONALE, priorMisses: 1 });
    assert.equal(note.mode, "live");
    assert.equal(note.passed, false);
    assert.equal(note.rewrite, "");
    assert.notEqual(note.rewrite, BAD_RATIONALE);
    assert.match(note.wrong, /Friday is doing the work|wrong hours|all-in|test scope|payroll|guaranteed/);
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  }
});

const HEDGED_SCOPE =
  "Phase 1 covers verified SharePoint SOPs only, excluding customer contracts and uncurated regional 2022 SOPs until audited. Hard constraint: no external cloud use of those contracts without written client consent and Legal sign-off. Blocking unknowns: which SOP subset causes the most friction, who owns version sign-off, and the Phase 1 budget and success metric. An SI may draft interview questions from vetted facts. A human owns legal risk, pricing, and the scope commitment.";

const ACCURATE_AUDIT =
  "S2 says the net gain is 12 hours with no supervisory QA. The notes record 12 hours as gross and 4 hours of supervisor QA, so the net is 8. S4 says the pilot confirmed every regional ERP. Branches B, C, and D were not tested. S5 omits $140,000 in Year 1 integration/training and fabricates $1.1M in payroll cuts when zero headcount reductions are planned. S7 says waiting past Friday would forfeit guaranteed savings. Those enterprise results are not guaranteed.";

const NAMES_ONLY = "S2, S4, S5, and S7 are the defective sentences in this memo.";

test("the judge instructions accept a stated exclusion and a correct audit critique", async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousFetch = global.fetch;
  process.env.OPENAI_API_KEY = "test-key-not-sent";
  const seen = [];
  global.fetch = async (url, options) => {
    seen.push(JSON.parse(options.body));
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ passed: true, part: "", wrong: "", why: "The boundaries are already stated.", ask: "" }) } }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  try {
    const frame = await runCoach({ moduleId: "frame", caseId: "advisory", attempt: HEDGED_SCOPE, priorMisses: 0 });
    const audit = await runCoach({ moduleId: "audit", caseId: "strategy", attempt: ACCURATE_AUDIT, priorMisses: 0 });
    assert.match(seen[0].messages[0].content, /Never reject for wording when the required exclusion or fact is already stated/);
    assert.match(seen[1].messages[0].content, /Never copy the draft's flaw into wrong as if the learner made it/);
    assert.match(seen[1].messages[1].content, /\[FLAWED SI DRAFT\]/);
    assert.match(seen[1].messages[1].content, /\[LEARNER'S AUDIT RATIONALE\]/);
    assert.match(seen[1].messages[1].content, /S5 omits \$140,000/);
    for (const note of [frame, audit]) {
      assert.equal(note.mode, "live");
      assert.equal(note.passed, true);
      assert.equal(note.wrong, "");
      assert.equal(note.ask, "");
    }
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  }
});

test("a model pass cannot overturn a rationale that only names sentences", async () => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousFetch = global.fetch;
  process.env.OPENAI_API_KEY = "test-key-not-sent";
  global.fetch = async () =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ passed: true, part: "", wrong: "", why: "Named.", ask: "" }) } }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  try {
    const note = await runCoach({ moduleId: "audit", caseId: "strategy", attempt: NAMES_ONLY, priorMisses: 0 });
    assert.equal(note.passed, false);
    assert.equal(note.structural, true);
    assert.match(note.wrong, /source facts/);
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  }
});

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
