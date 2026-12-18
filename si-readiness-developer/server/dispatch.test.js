import assert from "node:assert/strict";
import test from "node:test";
import { dispatchApi, jsonError } from "./dispatch.js";

const BAD_ATTEMPT =
  "Friday sign-off. 12 net hours/week at $420k/yr all-in. Unknowns: None. SI finalizing an IC approval memo.";

const GOOD_ATTEMPT =
  "The decision is whether a $1.40 million lock-in is justified. Friday is only a discount date. Branch A saved 12 gross hours and 8 net hours after supervisor QA. The $420k price excludes $140k of integration and training. Unknowns: legacy ERP fit in Branches B, C, and D, and the value of reallocated hours. A person on the committee owns the capital commitment. An SI may draft a sensitivity table.";

const BAD_RATIONALE =
  "S2 is wrong because the net gain is 12 hours a week with no supervisory QA. S4 is wrong because the pilot confirmed every regional ERP. S5 is wrong because Year 1 is $420k all-in and payroll falls. S7 is wrong because Friday sign-off protects guaranteed savings.";

const GOOD_RATIONALE =
  "S2 says the net gain is 12 hours with no QA. The notes record 12 hours as gross and 4 hours of supervisor QA, so the net is 8. S4 says the pilot confirmed every regional ERP. Branches B, C, and D were not tested. S5 says Year 1 is $420k all-in and payroll falls. The price excludes $140k, and no headcount cut is planned.";

function post(moduleId, attempt, extra = {}) {
  return dispatchApi(
    new Request("http://127.0.0.1/api/coach", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "sec-fetch-site": "same-origin",
      },
      body: JSON.stringify({
        caseId: "strategy",
        module: moduleId,
        attempt,
        priorMisses: 0,
        ...(moduleId === "audit" ? { flagged: [1, 3, 4, 6] } : {}),
        ...extra,
      }),
    }),
  );
}

test("a flawed attempt and an accurate rationale both return JSON", async () => {
  const cases = [
    ["frame", BAD_ATTEMPT, false],
    ["frame", GOOD_ATTEMPT, true],
    ["audit", BAD_RATIONALE, false],
    ["audit", GOOD_RATIONALE, true],
  ];
  for (const [moduleId, attempt, passed] of cases) {
    const res = await post(moduleId, attempt);
    const type = res.headers.get("content-type") || "";
    assert.equal(res.status, 200, moduleId);
    assert.match(type, /^application\/json/);
    const body = await res.json();
    assert.equal(body.passed, passed, moduleId);
    assert.equal(body.rewrite, "");
    assert.equal(typeof body.blocking_defect, "string");
    assert.equal(typeof body.strength, "string");
    assert.equal(typeof body.tip, "string");
  }
});

test("an audit check without a red-lined sentence stays JSON", async () => {
  const res = await post("audit", GOOD_RATIONALE, { flagged: [] });
  assert.equal(res.status, 400);
  assert.match(res.headers.get("content-type") || "", /^application\/json/);
  const body = await res.json();
  assert.match(body.error, /Red-line/);
});

test("a thrown check returns JSON instead of an HTML page", async () => {
  const res = jsonError(new Error("packs.json is missing from the server bundle"));
  assert.equal(res.status, 500);
  assert.match(res.headers.get("content-type") || "", /^application\/json/);
  const body = await res.json();
  assert.equal(body.error, "packs.json is missing from the server bundle");
  assert.equal(body.passed, undefined);
});
