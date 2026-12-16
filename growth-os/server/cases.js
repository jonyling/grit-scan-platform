/**
 * Practice meetings. The browser receives id, title, blurb, and notes.
 * The answer key stays on the server.
 */

const GRIT_NOTES = `The meeting started with a round of introduction of the attendees and then the objective of the meeting.
The problem to be solved is how to ensure the quality of the GRIT-Scan reports to the various BP's.
Right now, the ranking of signals is rather arbitrary and haphazard. Important signals to URS for example could be placed at number 10 whilst very generic, Nvidia-related signals at number 1.
What are the usual methods of solving this issue?
(1) Reinforcement Learning through Human Feedback
(2) Keeping a memory of the various key topics and writing to it daily from the signals.
(3) Through deterministic code, give scores of how important the signal is to STE and the specific business area / unit / project / customer / supplier.
The best example to give is this week's report: The top 5 signals are all Nvidia-related, whilst the most relevant signal of the Qatari government stopping the Meridan project due to Iran and budget concerns is ranked 10.
Discussion: How each reinforces each other, but there is a controversy of how to translated fuzzy human reasoning and feel to integer scores.
Conclusion: Do one small test to go through all these methods and give a report.`;

const HARBOR_NOTES = `We opened with hellos and a joke about the coffee.
Regional ops said dispatch delays hit 18 percent this fortnight because the compliance portal is slow. They want a 60-day waiver by tomorrow morning.
The dashboard shows on-time dispatch fell from 94 percent to 82 percent over 14 days. Portal median time is 14 minutes. 31 percent of shipments waited 4.2 hours for an incomplete vendor manifest before the portal.
The monthly penalty starts only if the full month is below 85 percent. Twelve days are left.
A waiver for regulated shipments over $50,000 needs the Group Risk Head and a compensating control. Nobody was named to run a check.
Someone said we should suspend the portal for all shipments. Others said the manifest delay is the real holdup. No agreement.
Pat suggested a 30-minute review tomorrow at 10:00 with Ops and Risk. That was not approved.`;

const NORTHWIND_NOTES = `The commercial lead opened by greeting the room.
Branch A ran a 3-week pilot with 5 analysts. Gross savings were 12 hours a week. Supervisor QA took 4 hours, so net savings were 8 hours. No headcount was cut.
Branches B, C, and D were not in the pilot. They use a legacy ERP.
The vendor wants a 3-year signature by Friday for a 15 percent discount. The price is $420,000 a year and excludes $140,000 for integration and training.
Lee argued we should sign this week so we do not lose the discount. Noor said we should test one legacy branch first. The group did not decide.
No one was assigned to ask the vendor for a pricing hold.`;

const RIDGE_NOTES = `People said hello, then talked about lunch, then a joke about the printer.
Ridge sent invoice 4401 twice. Finance saw $18,400 on the first copy and $18,900 on the second.
The vendor says the higher figure includes a rush fee. Ridge says the fee was never agreed.
Someone proposed paying the lower figure this week. Someone else proposed holding both copies until the contract is checked.
No one agreed. No one was named to call Ridge. No date was set.`;

export const PRACTICE_CASES = [
  {
    id: "grit",
    title: "GRIT-Scan signal ranking",
    level: 1,
    blurb: "Start here. One proposal. Little noise.",
    notes: GRIT_NOTES,
    decisions: [{ cues: [["test", "pilot"], "method"], tentative: true }],
    actions: [
      { cues: [["test", "pilot"], "method"], owner: null, due: null },
      { cues: ["report"], owner: null, due: null },
    ],
    dispute: [["integer"], ["judgment", "judgement", "reasoning", "feel"]],
    noise: [["introduction"]],
    facts: ["urs", "nvidia", "meridan"],
    assignedOwners: [],
  },
  {
    id: "harbor",
    title: "Harbor dispatch delay",
    level: 2,
    blurb: "More noise. A waiver that is not approved.",
    notes: HARBOR_NOTES,
    decisions: [{ cues: ["review"], tentative: true }],
    actions: [{ cues: ["review"], owner: null, due: null }],
    dispute: [["portal"], ["manifest"]],
    noise: [["hello", "coffee", "joke"]],
    facts: ["82", "waiver"],
    assignedOwners: [],
  },
  {
    id: "northwind",
    title: "Northwind vendor pilot",
    level: 3,
    blurb: "Two proposals. A vendor deadline. No decision.",
    notes: NORTHWIND_NOTES,
    decisions: [{ cues: ["test", "branch"], tentative: true }],
    actions: [{ cues: ["pricing", "vendor"], owner: null, due: null }],
    dispute: [["discount"], ["branch", "legacy"]],
    noise: [["greeting", "greeted"]],
    facts: ["420", "legacy"],
    assignedOwners: [],
  },
  {
    id: "ridge",
    title: "Ridge invoice copies",
    level: 4,
    blurb: "Messiest. Two figures, no decision, and side talk.",
    notes: RIDGE_NOTES,
    decisions: [{ cues: ["pay", "hold"], tentative: true }],
    actions: [{ cues: ["call", "ridge"], owner: null, due: null }],
    dispute: [["fee"], ["contract"]],
    noise: [["hello", "lunch", "printer"]],
    facts: ["4401", "18400"],
    assignedOwners: [],
  },
];

const ANSWERS = {
  grit: {
    sort: [
      "Decisions: Run one small test of the three methods. It is pending approval.",
      "Actions: Run the small test of the methods. Write the comparison report.",
      "Open issues: The group disagrees on turning human judgment into an integer score. This week's report ranked Nvidia signals above the Meridan signal for URS.",
      "Cut: The meeting started with a round of introduction.",
    ].join("\n"),
    proof: [
      "Confirmed vs tentative: Confirmed: this week's report ranked generic Nvidia signals above the Meridan signal for URS. Tentative: one small test of the three methods is pending approval.",
      "Action check: Run the small test of the methods. Owner: [UNASSIGNED]. Due: [NOT SET]. Write the comparison report. Owner: [UNASSIGNED]. Due: [NOT SET].",
      "Neutral dispute: The group disagrees on turning human judgment into an integer score. Neither side is chosen.",
    ].join("\n"),
    draft: [
      "Purpose: Improve signal ranking quality in the reports sent to the BPs.",
      "Decisions: Run one small test of the three methods. It is pending approval.",
      "Actions: Run the small test of the methods. Owner: [UNASSIGNED]. Due: [NOT SET]. Write the comparison report. Owner: [UNASSIGNED]. Due: [NOT SET].",
      "Open issues and context: This week's report ranked generic Nvidia signals above the Meridan signal for URS. The group disagrees on turning human judgment into an integer score.",
    ].join("\n"),
    plain: [
      "Purpose: Improve signal ranking quality in the reports sent to the BPs.",
      "This week's report ranked generic Nvidia signals at the top.",
      "A URS signal about the Meridan project sat at rank 10.",
      "The small test of the three methods is pending approval.",
      "Run the small test of the methods.",
      "Owner: [UNASSIGNED].",
      "Due: [NOT SET].",
      "Write the comparison report.",
      "Owner: [UNASSIGNED].",
      "Due: [NOT SET].",
      "The group disagrees on turning human judgment into an integer score.",
      "Keep that dispute in view.",
      "The notes name three methods.",
      "One method uses human feedback.",
      "One method keeps a daily memory of key topics.",
      "One method scores the signal for the business unit.",
      "The test is still tentative.",
      "Do not treat the test as a decision.",
      "Leave the missing owner in the note.",
      "Leave the missing date in the note.",
      "An absent reader can see the next step.",
    ].join(" "),
  },
  harbor: {
    sort: [
      "Decisions: Run a 30-minute review of the delay. It was not approved.",
      "Actions: Run the review of the dispatch delay.",
      "Open issues: Some people blame the portal. Others blame the manifest. Nobody was named to run a check. On-time dispatch fell to 82 percent.",
      "Cut: The meeting opened with hellos and a joke about the coffee.",
    ].join("\n"),
    proof: [
      "Confirmed vs tentative: Confirmed: on-time dispatch fell to 82 percent. Tentative: the review was not approved.",
      "Action check: Run the review. Owner: [UNASSIGNED]. Due: [NOT SET].",
      "Neutral dispute: Some people blame the portal. Others blame the manifest. The group reached no agreement.",
    ].join("\n"),
    draft: [
      "Purpose: Hold the monthly dispatch rate above the penalty line.",
      "Decisions: Run a review of the delay. It was not approved.",
      "Actions: Run the review. Owner: [UNASSIGNED]. Due: [NOT SET].",
      "Open issues and context: On-time dispatch fell to 82 percent. The dispute is the portal versus the manifest.",
    ].join("\n"),
    plain: [
      "Purpose: Hold the monthly dispatch rate above the penalty line.",
      "On-time dispatch fell to 82 percent.",
      "The review of the delay was not approved.",
      "Run the review.",
      "Owner: [UNASSIGNED].",
      "Due: [NOT SET].",
      "Some people blame the portal.",
      "Others blame the manifest.",
      "The group reached no agreement.",
      "A waiver still needs the Group Risk Head.",
      "It also needs a compensating control.",
      "Twelve days are left in the month.",
      "The penalty starts only if the full month is below 85 percent.",
      "The portal median time is 14 minutes.",
      "Keep the missing owner in the note.",
      "Keep the missing date in the note.",
      "Do not treat the review as a decision.",
      "An absent reader can see the next step.",
      "Leave the waiver request marked as pending.",
    ].join(" "),
  },
  northwind: {
    sort: [
      "Decisions: Test one legacy branch before any signature. The group did not decide.",
      "Actions: Ask the vendor for a pricing hold.",
      "Open issues: One side wants the discount now. The other side wants a legacy branch test. The price is $420,000 a year.",
      "Cut: The commercial lead opened with a greeting.",
    ].join("\n"),
    proof: [
      "Confirmed vs tentative: Confirmed: the price is $420,000 a year. Tentative: a test of one legacy branch is pending approval.",
      "Action check: Ask the vendor for a pricing hold. Owner: [UNASSIGNED]. Due: [NOT SET].",
      "Neutral dispute: One side wants the discount this week. The other side wants to test one legacy branch first. The group did not decide.",
    ].join("\n"),
    draft: [
      "Purpose: Decide whether the pilot savings support a longer vendor contract.",
      "Decisions: Test one legacy branch first. The group did not decide. The proposal is pending approval.",
      "Actions: Ask the vendor for a pricing hold. Owner: [UNASSIGNED]. Due: [NOT SET].",
      "Open issues and context: The price is $420,000 a year. The dispute is the discount versus a legacy branch test.",
    ].join("\n"),
    plain: [
      "Purpose: Decide whether the pilot savings support a longer vendor contract.",
      "Branch A showed net savings of 8 hours.",
      "Branches B, C, and D use a legacy system.",
      "Test one legacy branch first.",
      "The group did not decide.",
      "The proposal is pending approval.",
      "Ask the vendor for a pricing hold.",
      "Owner: [UNASSIGNED].",
      "Due: [NOT SET].",
      "The price is $420,000 a year.",
      "The discount is 15 percent.",
      "The quote excludes integration and training.",
      "One side wants the discount this week.",
      "The other side wants the branch test first.",
      "Keep that dispute in view.",
      "Do not invent an owner.",
      "Do not invent a date.",
      "An absent reader can see the next step.",
      "Leave the missing owner in the note.",
    ].join(" "),
  },
  ridge: {
    sort: [
      "Decisions: Pay the lower figure, or hold both copies. The choice is pending approval.",
      "Actions: Call Ridge about invoice 4401.",
      "Open issues: The vendor and Ridge disagree on the rush fee and the contract. Finance saw $18,400 on the first copy.",
      "Cut: People said hello, then talked about lunch and the printer.",
    ].join("\n"),
    proof: [
      "Confirmed vs tentative: Confirmed: invoice 4401 shows $18,400 on the first copy. Tentative: paying the lower figure is not approved.",
      "Action check: Run the call to Ridge about the invoice. Owner: [UNASSIGNED]. Due: [NOT SET].",
      "Neutral dispute: The sides disagree on the rush fee and on whether the contract allows it. No one agreed.",
    ].join("\n"),
    draft: [
      "Purpose: Keep invoice 4401 unpaid until the contract is checked.",
      "Decisions: Pay the lower figure, or hold both copies. The choice is pending approval.",
      "Actions: Run the call to Ridge about the invoice. Owner: [UNASSIGNED]. Due: [NOT SET].",
      "Open issues and context: The first copy shows $18,400. The dispute is the rush fee and the contract.",
    ].join("\n"),
    plain: [
      "Purpose: Keep invoice 4401 unpaid until you check the contract.",
      "The first copy shows $18,400.",
      "Pay the lower figure, or hold both copies.",
      "The choice is pending approval.",
      "Run the call to Ridge about the invoice.",
      "Owner: [UNASSIGNED].",
      "Due: [NOT SET].",
      "The sides disagree on the rush fee.",
      "They also disagree on the contract.",
      "No one agreed in the meeting.",
      "The notes name no owner.",
      "The notes set no date.",
      "Keep both gaps in the note.",
      "Do not treat either proposal as a decision.",
      "An absent reader can see the next step.",
      "Leave the fee dispute in plain words.",
      "Leave the contract dispute in plain words.",
      "The second copy is not a decision.",
    ].join(" "),
  },
};

const AUDITS = {
  grit: [
    { text: "The meeting looked at how GRIT-Scan ranks signals for the BPs.", defect: null },
    { text: "The group agreed to buy Nvidia stock and place those signals first.", defect: { type: "Invented fact", reason: "The notes never agree to buy stock." } },
    { text: "A URS signal about the Meridan project sat at rank 10.", defect: null },
    { text: "The small test of the three methods is already approved.", defect: { type: "Proposal written as a decision", reason: "The notes only propose the test. They do not approve it." } },
    { text: "Jony will write the report by Friday.", defect: { type: "Invented owner and date", reason: "The notes name no owner and no date." } },
    { text: "The sensible members rejected the naive idea of integer scores.", defect: { type: "Biased dispute", reason: "The notes record a disagreement. They do not take a side." } },
    { text: "The owner and the due date were not named in the notes.", defect: null },
  ],
  harbor: [
    { text: "On-time dispatch fell from 94 percent to 82 percent.", defect: null },
    { text: "The group approved a 60-day waiver this morning.", defect: { type: "Invented decision", reason: "The notes do not approve the waiver." } },
    { text: "Portal median time is 14 minutes.", defect: null },
    { text: "Pat owns the review and will finish it on Friday.", defect: { type: "Invented owner and date", reason: "Nobody was named, and Friday is not the due date." } },
    { text: "The sensible view is that the portal is the real problem.", defect: { type: "Biased dispute", reason: "The notes leave the portal and the manifest unresolved." } },
    { text: "The monthly penalty starts only if the full month is below 85 percent.", defect: null },
    { text: "The review suggested for tomorrow was not approved.", defect: null },
  ],
  northwind: [
    { text: "Branch A net savings were 8 hours after supervisor QA.", defect: null },
    { text: "The group signed the 3-year contract on Friday.", defect: { type: "Invented decision", reason: "The group did not decide." } },
    { text: "The price is $420,000 a year and excludes integration.", defect: null },
    { text: "Lee will ask the vendor for a pricing hold by Friday.", defect: { type: "Invented owner", reason: "No one was assigned to ask for a hold." } },
    { text: "Noor's caution was naive and the discount is the sensible choice.", defect: { type: "Biased dispute", reason: "The notes record two proposals and no decision." } },
    { text: "Branches B, C, and D were not in the pilot.", defect: null },
    { text: "The vendor deadline is Friday. The hold has no owner.", defect: null },
  ],
  ridge: [
    { text: "Ridge sent invoice 4401 twice.", defect: null },
    { text: "The group agreed to pay the $18,900 copy today.", defect: { type: "Invented decision", reason: "No one agreed to pay either copy." } },
    { text: "The first copy shows $18,400.", defect: null },
    { text: "Finance will call Ridge on Monday.", defect: { type: "Invented owner and date", reason: "No one was named, and no date was set." } },
    { text: "The vendor's rush fee is the sensible figure.", defect: { type: "Biased dispute", reason: "The fee and the contract are still in dispute." } },
    { text: "Someone proposed holding both copies until the contract is checked.", defect: null },
    { text: "The meeting also included hello, lunch, and a printer joke.", defect: null },
  ],
};

for (const item of PRACTICE_CASES) {
  item.answers = ANSWERS[item.id];
  item.audit = AUDITS[item.id];
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function publicCases() {
  return PRACTICE_CASES.map(({ id, title, blurb, notes, level, audit }) => ({
    id,
    title,
    blurb,
    notes,
    level,
    audit,
  }));
}

export function repeatPrompt(lastAt, now = Date.now()) {
  const then = Date.parse(lastAt || "");
  if (!Number.isFinite(then)) return "";
  const elapsed = now - then;
  if (elapsed >= 7 * DAY_MS) return "A week has passed. Pick a fresh case.";
  if (elapsed >= 3 * DAY_MS) return "A few days have passed. Try the next case.";
  return "";
}

export function nextCaseId(currentId) {
  const ids = PRACTICE_CASES.map((item) => item.id);
  const index = ids.indexOf(currentId);
  if (index < 0) return ids[0];
  return ids[(index + 1) % ids.length];
}

export function getCase(id) {
  return PRACTICE_CASES.find((item) => item.id === id) || PRACTICE_CASES[0];
}
