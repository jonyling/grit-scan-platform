import test from "node:test";
import assert from "node:assert/strict";
import { reviewAttempt, sampleCoach } from "./coach.js";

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
  "Decisions: The team agreed to run one small test. Someone proposed it, and it still needs sign-off.",
  "Actions: Run the small test. Write the comparison report.",
  "Open issues: The group disagrees on turning human judgment into an integer score. The owner is missing.",
  "Cut: The meeting started with a round of introduction.",
].join("\n");

const proofPass = [
  "Confirmed vs tentative: Confirmed: the ranking of signals is arbitrary. Tentative: someone proposed one small test. It is not approved.",
  "Action check: Run the small test. Owner: [UNASSIGNED]. Due: [NOT SET].",
  "Neutral dispute: The group disagrees on turning human judgment into an integer score.",
].join("\n");

const draftPass = [
  "Purpose: Improve signal ranking quality in the reports sent to the BPs.",
  "Decisions: Tentative: someone proposed one small test. The group has not approved it.",
  "Actions: Run the small test. Owner: [UNASSIGNED]. Due: [NOT SET].",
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
  const note = sampleCoach("frame", story, "focus", focus, 0);
  assert.equal(note.part, "Decisions");
  assert.equal(note.rewrite, "");
});
