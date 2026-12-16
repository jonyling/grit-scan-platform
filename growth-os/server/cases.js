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

export const PRACTICE_CASES = [
  {
    id: "grit",
    title: "GRIT-Scan signal ranking",
    blurb: "A proposal to test three ranking methods. No owner. No date.",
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
    blurb: "A suggested review. The waiver is not approved.",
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
    blurb: "Two proposals. The group did not decide.",
    notes: NORTHWIND_NOTES,
    decisions: [{ cues: ["test", "branch"], tentative: true }],
    actions: [{ cues: ["pricing", "vendor"], owner: null, due: null }],
    dispute: [["discount"], ["branch", "legacy"]],
    noise: [["greeting", "greeted"]],
    facts: ["420", "legacy"],
    assignedOwners: [],
  },
];

export function publicCases() {
  return PRACTICE_CASES.map(({ id, title, blurb, notes }) => ({ id, title, blurb, notes }));
}

export function getCase(id) {
  return PRACTICE_CASES.find((item) => item.id === id) || PRACTICE_CASES[0];
}
