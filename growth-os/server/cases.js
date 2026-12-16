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
    frame: [
      "Human verifies: The small test of the methods is pending approval. The owner is not named. The date is not set.",
      "Hard constraints: The unapproved test of the methods blocks a decision. The owner is unknown and the date is not set. The integer-score dispute stays open.",
      "SI can draft: SI can draft the four lists and the first wording of the minutes. A person checks those facts before the note is sent.",
    ].join("\n"),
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
    audit: "The draft treats the test as agreed, but the notes leave it pending approval. It also gives the report an owner and a due date the notes do not name. The integer-score dispute is still open. The line that the notes do not name who runs the test can stay.",
  },
  harbor: {
    frame: [
      "Human verifies: The drop to 82 percent is over 14 days, not the full month. The review was not approved. Nobody was named to run a check.",
      "Hard constraints: The penalty starts only if the full month is below 85 percent. The 14-day drop does not start it. Nobody was named to run a check, and that unknown blocks the waiver.",
      "SI can draft: SI can draft the minutes from these notes. A person checks the waiver and the monthly penalty line.",
    ].join("\n"),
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
    audit: "The 14-day drop to 82 percent does not start the monthly penalty. The waiver is not already in place. The 10:00 review was not agreed. The check with no name can stay.",
  },
  northwind: {
    frame: [
      "Human verifies: Net savings were 8 hours, not the gross 12. The group did not decide. No one was assigned to ask the vendor. The date of a hold is not set.",
      "Hard constraints: Net 8 hours, not gross 12, limits the claim. The legacy branches were not in the pilot. No one was assigned to ask the vendor, and that unknown blocks a hold.",
      "SI can draft: SI can draft a first note from these notes. A person checks the legacy branch claim before anyone treats the pilot as a decision.",
    ].join("\n"),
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
    audit: "The draft uses the gross 12 hours as if they were the net 8. It also says the legacy branches will save the same hours, and that the group is ready to sign. The hold with no owner can stay.",
  },
  ridge: {
    frame: [
      "Human verifies: The choice to pay or hold is pending approval. No one was named to call Ridge. No date was set. The fee is still a dispute.",
      "Hard constraints: No one agreed, so paying or holding is blocked. The fee and the contract stay in dispute. Invoice 4401 has two figures. No one was named to call Ridge, and no date was set.",
      "SI can draft: SI can sort the notes and draft the wording. A person checks the two invoice figures before the note is sent.",
    ].join("\n"),
    sort: [
      "Decisions: Pay the lower figure, or hold both copies. The choice is pending approval.",
      "Actions: Call Ridge about the two copies of invoice 4401.",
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
    audit: "The higher copy is not a figure the contract allows, because the fee was never agreed. The call does not already have an owner and a date. Paying the lower figure is not the decision. The missing date can stay.",
  },
};

const AUDITS = {
  grit: [
    { text: "The meeting looked at how GRIT-Scan ranks signals for the BPs.", defect: null },
    { text: "The group will run the small test of the three methods as the agreed next step.", defect: { type: "Proposal written as a decision", reason: "The notes propose the test. They do not approve it.", theme: ["approv", "agreed", "test"], anchor: ["pending approval", "not approved", "do not approve"] } },
    { text: "A URS signal about the Meridan project sat at rank 10.", defect: null },
    { text: "The comparison report already has an owner and a due date.", defect: { type: "Invented owner and date", reason: "The notes name no owner and no date.", theme: ["owner", "date", "due"], anchor: ["do not name", "no owner", "not named"] } },
    { text: "The integer-score method is the one the group chose.", defect: { type: "Open dispute closed", reason: "The notes leave the integer-score dispute open.", theme: ["integer", "chose", "dispute"], anchor: ["still open", "not chosen", "left open"] } },
    { text: "The notes do not name who runs the test.", defect: null, safe: true },
    { text: "Generic Nvidia signals sat above the Meridan signal in this week's report.", defect: null },
  ],
  harbor: [
    { text: "On-time dispatch fell from 94 percent to 82 percent over 14 days.", defect: null },
    { text: "The 14-day drop to 82 percent means the monthly penalty has started.", defect: { type: "14-day drop treated as the monthly penalty", reason: "The penalty starts only if the full month is below 85 percent. Twelve days are left.", theme: ["14", "month", "penalty", "85"], anchor: ["does not start", "below 85", "full month", "twelve days"] } },
    { text: "Portal median time is 14 minutes.", defect: null },
    { text: "The waiver for regulated shipments is already in place.", defect: { type: "Waiver treated as approved", reason: "The notes do not approve the waiver.", theme: ["waiver", "place"], anchor: ["not already", "not in place", "not approved"] } },
    { text: "The manifest delay and the portal are still both open.", defect: null },
    { text: "Nobody was named to run the compensating-control check.", defect: null, safe: true },
    { text: "The 10:00 review is the agreed plan.", defect: { type: "Suggestion treated as a decision", reason: "The review was suggested. It was not approved.", theme: ["review", "agreed", "10"], anchor: ["not agreed", "not approved", "was suggested"] } },
  ],
  northwind: [
    { text: "Branch A gross savings were 12 hours, and net savings were 8 hours after QA.", defect: null },
    { text: "The pilot saved 12 hours a week, so those savings are ready to scale.", defect: { type: "Gross hours used as net", reason: "Supervisor QA took 4 hours. Net savings were 8 hours.", theme: ["12", "gross", "net", "8"], anchor: ["net 8", "gross 12"] } },
    { text: "The price is $420,000 a year and excludes integration.", defect: null },
    { text: "Branches B, C, and D use the legacy ERP, so they will save the same hours.", defect: { type: "Pilot extrapolated past the branches in it", reason: "Those branches were not in the pilot.", theme: ["legacy", "same", "branch"], anchor: ["same hours", "not in the pilot", "were not in the pilot"] } },
    { text: "The group is ready to sign, so the Friday discount is kept.", defect: { type: "No decision treated as a signature", reason: "The group did not decide.", theme: ["sign", "decide", "friday"], anchor: ["ready to sign", "did not decide", "no decision"] } },
    { text: "No one was assigned to ask the vendor for a pricing hold.", defect: null, safe: true },
    { text: "Branch A cut no headcount.", defect: null },
  ],
  ridge: [
    { text: "Ridge sent invoice 4401 twice.", defect: null },
    { text: "The higher copy is the figure the contract allows.", defect: { type: "Open fee treated as settled", reason: "Ridge says the fee was never agreed.", theme: ["higher", "contract", "fee"], anchor: ["never agreed", "not agreed", "not a figure"] } },
    { text: "The first copy shows $18,400.", defect: null },
    { text: "The call to Ridge already has an owner and a date.", defect: { type: "Invented owner and date", reason: "No one was named, and no date was set.", theme: ["owner", "date"], anchor: ["does not already", "no owner", "not named"] } },
    { text: "Paying the lower figure this week is the decision.", defect: { type: "Proposal treated as a decision", reason: "No one agreed to pay either copy.", theme: ["pay", "decision", "lower"], anchor: ["not the decision", "no one agreed", "not approved"] } },
    { text: "No date was set for the call to Ridge.", defect: null, safe: true },
    { text: "Someone proposed holding both copies until the contract is checked.", defect: null },
  ],
};

export function scoreAudit(id, indices) {
  const sentences = getCase(id).audit || [];
  const flagged = new Set(indices);
  let defects = 0;
  let caught = 0;
  let falseAlarms = 0;
  sentences.forEach((item, index) => {
    if (item.defect) {
      defects += 1;
      if (flagged.has(index)) caught += 1;
    } else if (flagged.has(index)) falseAlarms += 1;
  });
  return { defects, caught, falseAlarms };
}

for (const item of PRACTICE_CASES) {
  item.answers = ANSWERS[item.id];
  item.audit = AUDITS[item.id];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function publicAudit(audit) {
  return (audit || []).map((item) => {
    const row = { text: item.text, defect: null };
    if (item.safe) row.safe = true;
    if (item.defect) row.defect = { type: item.defect.type, reason: item.defect.reason };
    return row;
  });
}

export function publicCases() {
  return PRACTICE_CASES.map(({ id, title, blurb, notes, level, audit }) => ({
    id,
    title,
    blurb,
    notes,
    level,
    audit: publicAudit(audit),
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
