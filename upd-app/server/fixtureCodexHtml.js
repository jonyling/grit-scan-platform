/**
 * Seed from uploaded offline Unique Perspective HTML
 * (`uploads/unique-perspective.html` embedded workspace) enriched with
 * verified factual anchor records and verified X / Substack commentary posts.
 *
 * Active case: Jensen Huang / Nvidia / China GPU ecosystem controversy.
 * Strict epistemic discipline:
 * - Documented official statements & press anchors are labeled Primary / Secondary.
 * - X and Substack opinion/commentary posts are explicitly labeled Commentary (Unverified)
 *   or Secondary media analysis; none document central coordination.
 * - Map into UPD Claims / Documents / Announcements + non-causal edges only.
 */

import { randomUUID } from "crypto";
import { JENSEN_TIMELINE_RECORDS, JENSEN_MARKET_SERIES } from "./timelineJensen.js";

function id(prefix) {
  return `${prefix}_${randomUUID().slice(0, 8)}`;
}

export const CODEX_HTML_FIXTURE_VERSION = 3;

export const CODEX_HTML_TRUST_BANNER =
  "Recorded official anchors + verified X/Substack commentary — facts are separated from opinion. No source here documents central coordination; any 'psyop / China hawks hit job' claim remains unverified.";

const QUESTION =
  "Why did the controversy surrounding Jensen Huang’s engagement with China develop in the way it did?\n\nSpecifically, I want to understand which combination of US national-security policy, commercial competition, political messaging, media incentives, Chinese industrial policy, and Jensen Huang’s own public statements shaped the criticism of him and Nvidia.\n\nThe inquiry should distinguish documented coordination from ordinary similarity in viewpoints. It should also separate criticism of Nvidia’s commercial strategy from claims that Jensen Huang personally acted against US interests.";

const NOTES = `Initial hypothesis: Some criticism may have been promoted by US national-security advocates who believe Nvidia’s commercial engagement with China weakens export controls or accelerates Chinese technological development.

However, describing this as a coordinated “psywar” goes beyond the evidence currently recorded. Similar criticism could arise independently because policymakers, security researchers, competitors, commentators, and media organisations have overlapping incentives.

Key uncertainties:
1. What specific event or statement triggered the controversy?
2. Which individuals or organisations first advanced the criticism?
3. Was there evidence of coordination, or only repeated framing?
4. Which claims were factual, which were opinion, and which were speculation?
5. Did Nvidia’s competitors or commercial beneficiaries influence the narrative?
6. How did Chinese state and commercial messaging respond?
7. Did coverage omit context concerning export-control compliance or Nvidia’s legal obligations?

Correction rule: Replace the initial hypothesis if reliable evidence better supports a regulatory, commercial, political, or media-driven explanation.`;

const E01_CLAIM = "China hawks are behind the psywar against Jensen.";

const E02_CLAIM = `E01 — Unverified hypothesis

Claim:
Some US national-security advocates may have amplified criticism of Jensen Huang and Nvidia because they regard Nvidia’s China strategy as conflicting with US technology-containment objectives.

Current support:
No direct evidence of central coordination has yet been documented in this case.

What would support the claim:
Contemporaneous communications, campaign documents, coordinated briefing materials, funding disclosures, identical non-public talking points, or credible on-record testimony showing organised activity.

What would weaken the claim:
Evidence that criticism arose independently from public statements, established export-control positions, normal reporting, or unrelated commercial and political incentives.

Status:
Open and unverified. Do not present as a finding.`;

const EVIDENCE_RECORDS = [
  {
    id: "ev_e01",
    tag: "E01",
    claimId: "html_claim_e01",
    documentId: "html_doc_workspace",
    eventId: "html_ev_controversy",
    claim: E01_CLAIM,
    passage:
      "Initial case-frame assertion imported from unique-perspective.html (blank passage in original export). Later X and Substack commentary posts advance variants of this 'China hawks / psyop / hit job' thesis — e.g. Alastair Crooke (E06), Leon Liao (E07), @travisk (E12), @ns123abc (E13), @QualCompounders (E15), and @KimChiSpicey (E16) — without producing primary documentation of central coordination.",
    source:
      "Offline unique-perspective.html initial card (cross-referenced with commentary cluster E06, E07, E12, E13, E15, E16)",
    url: "unique-perspective.html (see verified commentary URLs in E06–E17)",
    eventDate: "2026-11-04 to 2026-11-23",
    publicationDate: "2026-12-01 (export); commentary 2026-11-09 to 2026-11-25",
    status: "Unverified",
    notes:
      "Original HTML card had no primary passage or source. None of the linked X or Substack commentary posts document an organised influence operation; counterweight commentary (E09, E10) and official statements (E03–E05) support non-psyop explanations. Keep strictly unverified; do not present as a finding.",
  },
  {
    id: "ev_e02",
    tag: "E02",
    claimId: "html_claim_e02",
    documentId: "html_doc_workspace",
    eventId: "html_ev_controversy",
    claim: E02_CLAIM,
    passage:
      "Refined working hypothesis from unique-perspective.html separating the weaker claim (national-security advocates amplified criticism due to policy conflict) from the stronger unproven claim (centralised coordination).",
    source: "Offline unique-perspective.html working-hypothesis card",
    url: "unique-perspective.html",
    eventDate: "2026-11 (controversy window)",
    publicationDate: "2026-12-01 (export)",
    status: "Unverified",
    notes:
      "Open and unverified hypothesis card from the offline case. Defines explicit falsification criteria (contemporaneous coordination records vs independent public criticism). Do not present as a finding.",
  },
  // --- Documented factual anchors ---
  {
    id: "ev_e03",
    tag: "E03",
    claimId: "html_claim_e03",
    eventId: "html_ev_resignation",
    claim:
      "Nvidia announced a CEO transition on 12 November 2026, with Colette Kress named interim CEO.",
    passage:
      "Official Nvidia investor relations press release announcing the CEO transition on 12 November 2026 and appointing Colette Kress as interim CEO.",
    source: "NVIDIA Investor Relations (official press release)",
    url: "https://investor.nvidia.com/news/press-release-details/2026/NVIDIA-Announces-CEO-Transition/default.aspx",
    eventDate: "2026-11-12",
    publicationDate: "2026-11-12",
    status: "Primary",
    notes:
      "Documented corporate fact establishing the resignation/transition date and interim leadership. Establishes the governance event itself, not the motive or existence of any external campaign.",
  },
  {
    id: "ev_e04",
    tag: "E04",
    claimId: "html_claim_e04",
    eventId: "html_ev_mha",
    claim:
      "Singapore Ministry of Home Affairs stated Alice Huang (Huang Le) and Megaspeed International Pte Ltd were investigated for false declarations, not espionage.",
    passage:
      "Official statement by Singapore's Ministry of Home Affairs clarifying that Singapore investigations into Alice Huang (Huang Le) and Megaspeed International Pte Ltd concerned false declarations rather than espionage.",
    source: "Ministry of Home Affairs, Singapore (official newsroom statement)",
    url: "https://www.mha.gov.sg/media-room/newsroom/singapore-investigations-into-alice-huang-huang-le-and-megaspeed-international-pte-ltd/",
    eventDate: "2026-11",
    publicationDate: "2026-11",
    status: "Primary",
    notes:
      "Documented official government statement. Directly distinguishes Singapore's legal scope (false declarations / export-compliance inquiry) from unverified espionage allegations.",
  },
  {
    id: "ev_e05",
    tag: "E05",
    claimId: "html_claim_e05",
    eventId: "html_ev_reinstatement",
    claim:
      "Jensen Huang was reinstated as Nvidia CEO on 23 November 2026; press reporting noted Marco Rubio's March memo and that US intelligence officials regarded the spy claim as unproven.",
    passage:
      "TechCrunch reporting reviewing Huang's 23 November 2026 reinstatement, Marco Rubio's March memo, and press accounts that the allegation that Alice Huang was a spy remained unproven.",
    source: "TechCrunch — 'Is Alice Huang a spy or not?'",
    url: "https://techcrunch.com/2026/11/26/is-alice-huang-a-spy-or-not/",
    eventDate: "2026-11-23 (reinstatement); 2026-03 (Rubio memo referenced)",
    publicationDate: "2026-11-26",
    status: "Secondary",
    notes:
      "Secondary press reporting anchoring the 23 Nov 2026 reinstatement date and summarizing disputed intelligence-community assessments of the spy allegation. Relies in part on press accounts of non-public memos; does not establish a coordinated campaign.",
  },
  // --- Verified Substack posts ---
  {
    id: "ev_e06",
    tag: "E06",
    claimId: "html_claim_e06",
    eventId: "html_ev_controversy",
    claim:
      "Alastair Crooke argues the real influence operation was run by 'the China hawk cabal in Washington, and not by Beijing,' citing Washington Post reporting on Marco Rubio's March memo.",
    passage:
      "In 'The Geopolitics Flowing from the Nvidia Hit,' Crooke argues the real influence operation was run by \"the China hawk cabal in Washington, and not by Beijing,\" citing Washington Post reporting that Marco Rubio's March memo was based on a CIA report.",
    source: "Alastair Crooke — 'The Geopolitics Flowing from the Nvidia Hit' (Conflicts Forum, Substack)",
    url: "https://conflictsforum.substack.com/p/the-geopolitics-flowing-from-the",
    eventDate: "2026-03 (Rubio memo cited); 2026-11 (Nvidia controversy)",
    publicationDate: "2026-11-17",
    status: "Commentary (Unverified)",
    notes:
      "Commentary/opinion (paywalled after opening). Advances the 'China hawks' hypothesis as an interpretive argument; relies on secondary press reporting and does not document actual coordination.",
  },
  {
    id: "ev_e07",
    tag: "E07",
    claimId: "html_claim_e07",
    eventId: "html_ev_congress_letter",
    claim:
      "Leon Liao links Anthropic's $40M donations to Public First Action, the 4 Nov 2026 Mast/Moolenaar/Crawford congressional letter, and White House chip-export splits under a 'follow the money' frame.",
    passage:
      "In 'Who Is Going After Jensen Huang?', Liao documents Anthropic's $40M (two $20M donations) to Public First Action, the 4 Nov 2026 Mast/Moolenaar/Crawford congressional letter to Huang, and White House splits over chip exports, framing the sequence as \"follow the money.\"",
    source: "Leon Liao — 'Who Is Going After Jensen Huang?' (Substack)",
    url: "https://leonliao.substack.com/p/who-is-going-after-jensen-huang-the",
    eventDate: "2026-11-04 (congressional letter); 2026-11 (controversy)",
    publicationDate: "2026-11-13",
    status: "Commentary (Unverified)",
    notes:
      "Commentary/analysis (paid Substack). Establishes timing and commercial/policy incentives (correlation) alongside the documented 4 Nov congressional letter, not documented coordination.",
  },
  {
    id: "ev_e08",
    tag: "E08",
    claimId: "html_claim_e08",
    eventId: "html_ev_controversy",
    claim:
      "Ben Goertzel outlines three competing explanations (including Anthropic-related connections) and notes CIA and ODNI officials told reporters the spy allegation was 'unproven.'",
    passage:
      "In 'Who Brought Down Jensen Huang?', Goertzel sets out three competing explanations (including Anthropic-related connections) and notes that CIA and ODNI officials told reporters the spy allegation was \"unproven.\"",
    source: "Ben Goertzel — 'Who Brought Down Jensen Huang?' (Substack)",
    url: "https://bengoertzel.substack.com/p/who-brought-down-jensen-huang",
    eventDate: "2026-11",
    publicationDate: "2026-11-16",
    status: "Secondary",
    notes:
      "AI-assisted synthesis prompted by Goertzel relying on anonymous-source press reporting. Illustrates the contested nature of the case without proving either coordination or independence.",
  },
  {
    id: "ev_e09",
    tag: "E09",
    claimId: "html_claim_e09",
    eventId: "html_ev_mha",
    claim:
      "Helen Raleigh argues Alice Huang likely engaged in spying, Huang's conduct justified removal, and cites WSJ reporting that Megaspeed arranged nearly $12B of Nvidia chips to China (Mar 2024–Jun 2025).",
    passage:
      "In 'Three Key Questions About the Jensen Huang Scandal Answered,' Raleigh argues Alice Huang likely engaged in spying, contends Huang's conduct justified removal, and cites WSJ reporting that Megaspeed arranged nearly $12B of Nvidia chips to China between March 2024 and June 2025.",
    source: "Helen Raleigh — 'Three Key Questions About the Jensen Huang Scandal Answered' (Substack)",
    url: "https://helenraleigh.substack.com/p/three-key-questions-about-the-jensen",
    eventDate: "2024-03 to 2025-06 (WSJ Megaspeed period cited); 2026-11",
    publicationDate: "2026-11-16",
    status: "Commentary (Unverified)",
    notes:
      "Counterweight commentary supporting the genuine policy, governance, and compliance-response explanation rather than a psyop. Note tension with Singapore MHA's statement (E04: false declarations, not espionage) and press reports that CIA/ODNI viewed the spy claim as unproven (E05, E08).",
  },
  {
    id: "ev_e10",
    tag: "E10",
    claimId: "html_claim_e10",
    eventId: "html_ev_controversy",
    claim:
      "Zvi Mowshowitz writes 'He must resign,' argues national security was compromised, and cites earlier public warning signs including Culper Research's May short report.",
    passage:
      "In 'Nvidia CEO Jensen Huang Had an Affair With a Chinese Spy,' Mowshowitz writes \"He must resign,\" argues national security was compromised, and points to earlier public warning signs including Culper Research's May short report.",
    source: "Zvi Mowshowitz — 'Nvidia CEO Jensen Huang Had an Affair With a Chinese Spy' (Don't Worry About the Vase, Substack)",
    url: "https://thezvi.substack.com/p/nvidia-ceo-jensen-huang-had-an-affair",
    eventDate: "2026-05 (Culper report cited); 2026-11-10",
    publicationDate: "2026-11-10",
    status: "Commentary (Unverified)",
    notes:
      "Counterweight commentary supporting independent, policy- and governance-driven criticism predating November. Opinion/commentary rather than primary verification of espionage allegations.",
  },
  {
    id: "ev_e11",
    tag: "E11",
    claimId: "html_claim_e11",
    eventId: "html_ev_controversy",
    claim:
      "Howard Zhang tracks Chinese state-media messaging from 9–14 Nov 2026 and references Singapore's inquiry alongside the WSJ's 14 Nov Megaspeed reporting.",
    passage:
      "In 'Sex, Spies and Nvidia…,' Zhang tracks Chinese state-media messaging from 9–14 Nov 2026 and references Singapore's inquiry alongside the WSJ's 14 Nov Megaspeed reporting.",
    source: "Howard Zhang — 'Sex, Spies and Nvidia…' (Howard's China Explainer, Substack)",
    url: "https://howardschinaexplainer.substack.com/p/sex-spies-and-nvidia-what-chinas",
    eventDate: "2026-11-09 to 2026-11-14",
    publicationDate: "2026-11-16",
    status: "Secondary",
    notes:
      "Media analysis covering the Chinese state-messaging dimension of the controversy (relevant to P07). Secondary synthesis of media coverage; does not document coordination.",
  },
  // --- Verified X posts ---
  {
    id: "ev_e12",
    tag: "E12",
    claimId: "html_claim_e12",
    eventId: "html_ev_controversy",
    claim:
      "@travisk (Travis Kalanick) posted 12 'Practical principles to counter a modern-day coup/psyop/struggle session' (~8.5k likes); press linked it to the Huang controversy though Huang is not named.",
    passage:
      "Posted \"Practical principles to counter a modern-day coup/psyop/struggle session\" (12 points, including setting up a \"war room\" and \"Find the enemies at the very root of the op\"; ~8.5k likes). Does not name Huang directly, though Washington Post and Business Insider linked it to the Huang controversy.",
    source: "@travisk (Travis Kalanick) on X",
    url: "https://x.com/travisk/status/2119869150143091175",
    eventDate: "2026-11-09",
    publicationDate: "2026-11-09 (UTC)",
    status: "Commentary (Unverified)",
    notes:
      "High-visibility X post fueling the 'psyop' framing. Does not name Jensen Huang directly; circumstantial and unverified as evidence of any actual coordinated operation.",
  },
  {
    id: "ev_e13",
    tag: "E13",
    claimId: "html_claim_e13",
    eventId: "html_ev_controversy",
    claim:
      "@ns123abc claims the NYT 'spy' narrative rested on 'a single little drafted memo from Marco Rubio' and calls the episode 'a hit job' (~796 likes).",
    passage:
      "Claims the NYT \"spy\" narrative rested on \"a single little drafted memo from Marco Rubio\" and calls the episode \"a hit job\" (~796 likes).",
    source: "@ns123abc on X",
    url: "https://x.com/ns123abc/status/2121113137394917411",
    eventDate: "2026-11-13",
    publicationDate: "2026-11-13 (UTC)",
    status: "Commentary (Unverified)",
    notes:
      "Opinion/commentary on X advancing the 'hit job' framing. Provides no primary documentation of coordination.",
  },
  {
    id: "ev_e14",
    tag: "E14",
    claimId: "html_claim_e14",
    eventId: "html_ev_controversy",
    claim:
      "@MF_Camillus argues Jensen 'didn't breach export controls, he merely facilitated a workaround,' and that this 'infuriated the \"China hawks\".'",
    passage:
      "Thread arguing Jensen \"didn't breach export controls, he merely facilitated a workaround,\" and that this \"infuriated the 'China hawks'.\"",
    source: "@MF_Camillus on X (thread)",
    url: "https://x.com/MF_Camillus/status/2122976807594926209",
    additionalUrls: [
      {
        label: "Thread start",
        url: "https://x.com/MF_Camillus/status/2122976262834590005",
      },
    ],
    eventDate: "2026-11-18",
    publicationDate: "2026-11-18 (UTC)",
    status: "Commentary (Unverified)",
    notes:
      "Nuanced commentary separating legal/commercial strategy from personal disloyalty. Opinion/analysis only; not primary evidence of coordination.",
  },
  {
    id: "ev_e15",
    tag: "E15",
    claimId: "html_claim_e15",
    eventId: "html_ev_controversy",
    claim:
      "@QualCompounders argues the spy allegation was 'way overplayed, with zero concrete evidence' and that China hawks wanted Nvidia's China sales shut down.",
    passage:
      "Argues the spy allegation was \"way overplayed, with zero concrete evidence\" and that China hawks wanted Nvidia's China sales shut down.",
    source: "@QualCompounders on X",
    url: "https://x.com/QualCompounders/status/2121647628651831690",
    eventDate: "2026-11-14",
    publicationDate: "2026-11-14 (UTC)",
    status: "Commentary (Unverified)",
    notes:
      "Opinion/commentary on X; unverified claim regarding motives and no primary documentation of coordination.",
  },
  {
    id: "ev_e16",
    tag: "E16",
    claimId: "html_claim_e16",
    eventId: "html_ev_controversy",
    claim:
      "@KimChiSpicey summarizes Professor Jiang's view that Huang's ousting was 'a political hit job by Anthropic and the China hawks' (17 Nov) and asserts Anthropic 'collaborat[ed] with Rubio and Bessent' (25 Nov).",
    passage:
      "Summarizes Professor Jiang's view that Huang's ousting was \"a political hit job by Anthropic and the China hawks\" (17 Nov) and asserts Anthropic \"collaborat[ed] with Rubio and Bessent\" (25 Nov).",
    source: "@KimChiSpicey on X (two posts)",
    url: "https://x.com/KimChiSpicey/status/2122687623772922272",
    additionalUrls: [
      {
        label: "25 Nov follow-up post",
        url: "https://x.com/KimChiSpicey/status/2125487415959929300",
      },
    ],
    eventDate: "2026-11-17 and 2026-11-25",
    publicationDate: "2026-11-17 and 2026-11-25 (UTC)",
    status: "Commentary (Unverified)",
    notes:
      "Assertion/commentary only with no supporting primary documentation. Must not be treated as established fact or verified Anthropic participation.",
  },
  {
    id: "ev_e17",
    tag: "E17",
    claimId: "html_claim_e17",
    eventId: "html_ev_congress_letter",
    claim:
      "@grok neutral timeline summaries confirming the 4 Nov 2026 Mast/Moolenaar/Crawford congressional letter requesting Huang attend a closed-door briefing on 18 Nov.",
    passage:
      "Neutral timeline summaries on X (6 Nov and 8 Nov 2026), including confirmation of the 4 Nov 2026 Mast/Moolenaar/Crawford congressional letter requesting Huang attend a closed-door briefing on 18 Nov.",
    source: "@grok on X (two timeline summary posts)",
    url: "https://x.com/grok/status/2118661094185087109",
    additionalUrls: [
      {
        label: "8 Nov timeline post",
        url: "https://x.com/grok/status/2119290767592026121",
      },
    ],
    eventDate: "2026-11-04 (congressional letter); 2026-11-18 (requested briefing)",
    publicationDate: "2026-11-06 and 2026-11-08 (UTC)",
    status: "Secondary",
    notes:
      "Secondary timeline summary useful for anchoring event dates (4 Nov congressional letter, 18 Nov requested closed-door briefing). Should be cross-checked against the primary congressional letter text.",
  },
];

const PERSPECTIVES = [
  {
    tag: "P01",
    title: "China hawks want to get rid of Jensen to stop him selling GPUs to China.",
    lens: "Regulation",
    mechanism: "Hawks worked with NYT and Anthropic on the campaign.",
    assumptions:
      "Assumes organised campaign activity; X/Substack posts advancing this thesis (E06, E07, E12, E13, E15, E16) are commentary and provide no primary coordination records.",
    against:
      "No contemporaneous coordination evidence recorded; counterweight commentary (E09, E10) and official records (E03–E05) support alternative policy/governance explanations.",
    change:
      "Primary documents or credible testimony establishing organised activity — or clear independent-origin evidence.",
    evidenceTags: ["E01", "E02", "E05", "E06", "E07", "E08", "E12", "E13", "E15", "E16"],
  },
  {
    tag: "P02",
    title:
      "The criticism was primarily a genuine policy response. Nvidia’s products are strategically important, and Jensen Huang’s public advocacy may have conflicted with the preferences of officials and analysts who favour tighter controls on advanced computing technology.",
    lens: "Industrial constraints",
    mechanism:
      "The criticism was primarily a genuine policy response. Nvidia’s products are strategically important, and Jensen Huang’s public advocacy may have conflicted with the preferences of officials and analysts who favour tighter controls on advanced computing technology.",
    assumptions: "",
    against: "",
    change: "",
    evidenceTags: ["E03", "E04", "E05", "E09", "E10", "E14", "E17"],
  },
  {
    tag: "P03",
    title:
      "Competitors, investors, customers, or other affected industries may have benefited from weakening Nvidia’s position, changing export rules, or shaping expectations about Nvidia’s access to the Chinese market.",
    lens: "Commercial incentives",
    mechanism:
      "Competitors, investors, customers, or other affected industries may have benefited from weakening Nvidia’s position, changing export rules, or shaping expectations about Nvidia’s access to the Chinese market.",
    assumptions: "",
    against: "",
    change: "",
    evidenceTags: ["E07", "E08", "E16"],
  },
  {
    tag: "P04",
    title:
      "The dispute may have been intensified by attention-driven reporting. Personal conflict centred on a prominent chief executive is easier to communicate than the technical details of semiconductor controls, product thresholds, and supply-chain policy.",
    lens: "Information quality",
    mechanism:
      "The dispute may have been intensified by attention-driven reporting. Personal conflict centred on a prominent chief executive is easier to communicate than the technical details of semiconductor controls, product thresholds, and supply-chain policy.",
    assumptions: "",
    against: "",
    change: "",
    evidenceTags: ["E05", "E08", "E12", "E13"],
  },
  {
    tag: "P05",
    title:
      "Politicians and policy advocates may have used Jensen Huang as a visible symbol in a broader contest over China policy, even without any centrally organised campaign against him.",
    lens: "Political incentives",
    mechanism:
      "Politicians and policy advocates may have used Jensen Huang as a visible symbol in a broader contest over China policy, even without any centrally organised campaign against him.",
    assumptions: "",
    against: "",
    change: "",
    evidenceTags: ["E06", "E07", "E14", "E17"],
  },
  {
    tag: "P06",
    title:
      "Jensen Huang’s statements may have been interpreted more negatively because Nvidia did not clearly separate its commercial interests, legal compliance obligations, and wider arguments about the effectiveness of export controls.",
    lens: "Information quality",
    mechanism:
      "Jensen Huang’s statements may have been interpreted more negatively because Nvidia did not clearly separate its commercial interests, legal compliance obligations, and wider arguments about the effectiveness of export controls.",
    assumptions: "",
    against: "",
    change: "",
    evidenceTags: ["E03", "E04", "E09", "E10", "E14"],
  },
  {
    tag: "P07",
    title:
      "Chinese official or commercial actors may also have selectively amplified Jensen Huang’s comments to argue that US export controls are ineffective or economically self-defeating.",
    lens: "Political incentives",
    mechanism:
      "Chinese official or commercial actors may also have selectively amplified Jensen Huang’s comments to argue that US export controls are ineffective or economically self-defeating.",
    assumptions: "",
    against: "",
    change: "",
    evidenceTags: ["E11"],
  },
];

const OPEN_QUESTIONS = [
  {
    tag: "Q01",
    question: "What exact incident is being called the “Jensen affair,” and when did it begin?",
    frames: ["Timeline", "Actors"],
  },
  {
    tag: "Q02",
    question: "What did Jensen Huang say in full, rather than in isolated quotations?",
    frames: ["Timeline", "Information quality"],
  },
  {
    tag: "Q03",
    question: "Who first framed the incident as a national-security or loyalty issue?",
    frames: ["Actors", "Audience"],
  },
  {
    tag: "Q04",
    question: "Which organisations repeated that framing, and did they cite one another?",
    frames: ["Actors", "Timeline"],
  },
  {
    tag: "Q05",
    question:
      "Is there direct evidence of coordination between commentators, officials, lobbying organisations, or competitors?",
    frames: ["Counterfactual", "Actors"],
  },
  {
    tag: "Q06",
    question: "Who had a commercial, political, or institutional interest in each interpretation?",
    frames: ["Incentive", "Audience"],
  },
  {
    tag: "Q07",
    question: "Which predictions made by the critics were subsequently confirmed or disproved?",
    frames: ["Counterfactual", "Timeline"],
  },
  {
    tag: "Q08",
    question:
      "What evidence would distinguish an organised campaign from independent actors responding to the same event?",
    frames: ["Counterfactual", "Constraint"],
  },
  {
    tag: "Q09",
    question:
      "How did Nvidia’s disclosure obligations, export-control compliance, and China revenue exposure constrain its conduct?",
    frames: ["Constraint", "Incentive"],
  },
  {
    tag: "Q10",
    question: "What information, if discovered, would cause me to abandon my current hypothesis?",
    frames: ["Counterfactual", "Audience"],
  },
];

/** Build issue from unique-perspective.html embedded active case + verified evidence ledger. */
export function buildCodexHtmlJensenFixture() {
  const issueId = id("issue");
  const now = new Date().toISOString();

  const entities = [
    {
      id: "html_ent_jensen",
      kind: "entity",
      type: "Person",
      label: "Jensen Huang",
      notes: "Nvidia CEO — actor in the controversy under inquiry. Not a verified judgment.",
      reading_role: "actor",
    },
    {
      id: "html_ent_nvidia",
      kind: "entity",
      type: "Organization",
      label: "Nvidia",
      notes: "GPU vendor with China commercial exposure under inquiry.",
      reading_role: "actor",
    },
    {
      id: "html_ent_anthropic",
      kind: "entity",
      type: "Organization",
      label: "Anthropic (named in P01 mechanism & commentary only)",
      notes:
        "Named inside unverified proposed mechanism (P01) and commentary (E07, E08, E16). Not established as a participant in any coordinated campaign.",
      reading_role: "actor",
    },
    {
      id: "html_ent_nyt",
      kind: "entity",
      type: "Organization",
      label: "New York Times (named in P01 mechanism & commentary only)",
      notes:
        "Named inside unverified proposed mechanism (P01) and X commentary (E13). Not established as a participant in any coordinated campaign.",
      reading_role: "actor",
    },
    {
      id: "html_doc_workspace",
      kind: "entity",
      type: "Document",
      label: "Offline Unique Perspective HTML workspace export",
      notes: "Source: unique-perspective.html embedded case (exported 2026-12-01).",
      url: "synthetic://codex-html/unique-perspective.html",
      reading_role: "evidence",
    },
  ];

  for (const ev of EVIDENCE_RECORDS) {
    entities.push({
      id: ev.claimId,
      kind: "entity",
      type: "Claim",
      label: `${ev.tag}: ${ev.claim}`.slice(0, 200),
      notes: ev.notes,
      reading_role: "evidence",
      evidence_tag: ev.tag,
      passage: ev.passage,
      source: ev.source,
      url: ev.url,
      eventDate: ev.eventDate,
      publicationDate: ev.publicationDate,
      status: ev.status,
    });
  }

  for (const p of PERSPECTIVES) {
    entities.push({
      id: `html_claim_${p.tag.toLowerCase()}`,
      kind: "entity",
      type: "Claim",
      label: `Proposed explanation: ${p.title.slice(0, 160)}`,
      notes: [
        `Lens: ${p.lens}`,
        `Mechanism: ${p.mechanism}`,
        p.assumptions ? `Assumptions: ${p.assumptions}` : "",
        p.against ? `Against: ${p.against}` : "",
        p.change ? `What would change assessment: ${p.change}` : "",
        "Linking evidence tags does not imply support.",
      ]
        .filter(Boolean)
        .join("\n"),
      reading_role: "perspective",
      perspective_tag: p.tag,
      lens: p.lens,
      mechanism: p.mechanism,
      assumptions: p.assumptions,
      against: p.against,
      change: p.change,
      evidenceTags: p.evidenceTags || [],
    });
  }

  const events = [
    {
      id: "html_ev_controversy",
      kind: "event",
      type: "Announcement",
      label: "Public controversy / commentary cluster around Jensen Huang & Nvidia–China (Nov 2026)",
      date: "2026-11-09",
      notes:
        "Public commentary cluster across X and Substack (E06–E17). Contains both psyop/hawk arguments and policy/governance counter-arguments; does not establish coordination.",
      reading_role: "evidence",
    },
    {
      id: "html_ev_statements",
      kind: "event",
      type: "Announcement",
      label: "Jensen Huang public statements on China / export controls (full text not established)",
      date: "",
      notes: "Full quotations not recorded in case ledger (see Q02). Do not invent passages.",
      reading_role: "evidence",
    },
    {
      id: "html_ev_congress_letter",
      kind: "event",
      type: "Filing",
      label: "Mast / Moolenaar / Crawford congressional letter requesting 18 Nov closed-door briefing",
      date: "2026-11-04",
      notes: "Referenced in Leon Liao (E07) and @grok timeline summaries (E17).",
      reading_role: "evidence",
    },
    {
      id: "html_ev_resignation",
      kind: "event",
      type: "Announcement",
      label: "Nvidia announces CEO transition; Colette Kress named interim CEO",
      date: "2026-11-12",
      notes: "Documented by official Nvidia Investor Relations press release (E03).",
      reading_role: "evidence",
    },
    {
      id: "html_ev_mha",
      kind: "event",
      type: "RegulatoryAction",
      label: "Singapore MHA statement: Alice Huang / Megaspeed investigated for false declarations, not espionage",
      date: "2026-11",
      notes: "Documented by official Singapore Ministry of Home Affairs statement (E04).",
      reading_role: "evidence",
    },
    {
      id: "html_ev_reinstatement",
      kind: "event",
      type: "Announcement",
      label: "Jensen Huang reinstated as Nvidia CEO (23 Nov 2026)",
      date: "2026-11-23",
      notes: "Reported by TechCrunch (E05) alongside accounts that the spy claim remained unproven.",
      reading_role: "evidence",
    },
  ];

  const relations = [
    {
      id: "html_rel_jensen_nvidia",
      type: "owns_or_controls",
      from: "html_ent_jensen",
      to: "html_ent_nvidia",
      grade: "B",
      evidence: "Public role attribution (CEO) — not a claim about the controversy’s cause.",
    },
    {
      id: "html_rel_jensen_controversy",
      type: "participates_in",
      from: "html_ent_jensen",
      to: "html_ev_controversy",
      grade: "B",
      evidence: "Named subject of the November 2026 controversy and CEO transition (E03, E05).",
    },
    {
      id: "html_rel_nvidia_resignation",
      type: "participates_in",
      from: "html_ent_nvidia",
      to: "html_ev_resignation",
      grade: "A",
      evidence: "Official Nvidia Investor Relations press release on 12 Nov 2026 (E03).",
    },
    {
      id: "html_rel_letter_resignation",
      type: "precedes",
      from: "html_ev_congress_letter",
      to: "html_ev_resignation",
      grade: "B",
      evidence: "4 Nov congressional letter precedes 12 Nov CEO transition (temporal order ≠ causation).",
    },
    {
      id: "html_rel_resignation_reinstatement",
      type: "precedes",
      from: "html_ev_resignation",
      to: "html_ev_reinstatement",
      grade: "B",
      evidence: "12 Nov CEO transition precedes 23 Nov reinstatement (E03, E05).",
    },
    {
      id: "html_rel_mha_controversy",
      type: "co_occurs",
      from: "html_ev_mha",
      to: "html_ev_controversy",
      grade: "A",
      evidence: "Official Singapore MHA statement clarifies scope is false declarations, not espionage (E04).",
    },
    {
      id: "html_rel_doc_e01",
      type: "stated_policy",
      from: "html_doc_workspace",
      to: "html_claim_e01",
      grade: "C",
      evidence: "Document records the initial hypothesis text only — not independent verification.",
    },
    {
      id: "html_rel_doc_e02",
      type: "stated_policy",
      from: "html_doc_workspace",
      to: "html_claim_e02",
      grade: "C",
      evidence: "Document records the refined hypothesis text; status remains open and unverified.",
    },
    {
      id: "html_rel_e01_controversy",
      type: "co_occurs",
      from: "html_claim_e01",
      to: "html_ev_controversy",
      grade: "C",
      evidence: "Unverified claim echoed in commentary (E06, E07, E12, E13, E15, E16). co_occurs ≠ caused.",
    },
    {
      id: "html_rel_e01_motive",
      type: "alleged_motive",
      from: "html_claim_e01",
      to: "html_ev_controversy",
      grade: "C",
      evidence:
        "Psywar/hawk attribution is alleged commentary only (E01, E06, E12, E13, E15, E16). Max C; never auto-promote.",
    },
    {
      id: "html_rel_e04_e09",
      type: "contradicts",
      from: "html_claim_e04",
      to: "html_claim_e09",
      grade: "B",
      evidence:
        "Singapore MHA statement (false declarations, not espionage — E04) stands in tension with commentary arguing spying likely occurred (E09).",
    },
    {
      id: "html_rel_e06_e10",
      type: "contradicts",
      from: "html_claim_e06",
      to: "html_claim_e10",
      grade: "C",
      evidence:
        "Washington 'China hawk cabal' influence-operation commentary (E06) contrasts with independent governance/national-security criticism predating November (E10).",
    },
    {
      id: "html_rel_p01_nyt",
      type: "co_occurs",
      from: "html_claim_p01",
      to: "html_ent_nyt",
      grade: "P",
      evidence: "P01 mechanism & E13 commentary name NYT — unestablished participation. Grade P proposal only.",
    },
    {
      id: "html_rel_p01_anthropic",
      type: "co_occurs",
      from: "html_claim_p01",
      to: "html_ent_anthropic",
      grade: "P",
      evidence: "P01 mechanism & commentary (E07, E08, E16) name Anthropic — unestablished coordination. Grade P only.",
    },
    {
      id: "html_rel_p01_p02",
      type: "contradicts",
      from: "html_claim_p01",
      to: "html_claim_p02",
      grade: "P",
      evidence: "Organised-campaign framing vs genuine-policy-response framing. Keep both alive.",
    },
    {
      id: "html_rel_p02_p03",
      type: "contradicts",
      from: "html_claim_p02",
      to: "html_claim_p03",
      grade: "P",
      evidence: "Policy-response vs commercial-incentive framings can diverge.",
    },
    {
      id: "html_rel_p01_p04",
      type: "contradicts",
      from: "html_claim_p01",
      to: "html_claim_p04",
      grade: "P",
      evidence: "Coordinated-campaign claim vs attention-driven reporting artifact.",
    },
    {
      id: "html_rel_p05_p01",
      type: "contradicts",
      from: "html_claim_p05",
      to: "html_claim_p01",
      grade: "P",
      evidence: "Symbolic politics without central campaign vs organised campaign.",
    },
    {
      id: "html_rel_statements_controversy",
      type: "co_occurs",
      from: "html_ev_statements",
      to: "html_ev_controversy",
      grade: "C",
      evidence: "Statements and controversy are co-present in the frame; causal link not established.",
    },
  ];

  const reading = {
    frame: {
      title: "Jensen Huang, Nvidia, China and the GPU ecosystem controversy",
      question: QUESTION,
      notes: NOTES,
      helper: "Start with what you know. Keep what a source says separate from your proposed explanation.",
    },
    evidence: EVIDENCE_RECORDS.map((ev) => ({
      ...ev,
      additionalUrls: ev.additionalUrls ? ev.additionalUrls.map((u) => ({ ...u })) : undefined,
    })),
    perspectives: PERSPECTIVES.map((p) => ({
      ...p,
      id: `persp_${p.tag.toLowerCase()}`,
      claimId: `html_claim_${p.tag.toLowerCase()}`,
      evidenceTags: [...(p.evidenceTags || [])],
    })),
    questions: OPEN_QUESTIONS.map((q) => ({
      ...q,
      id: `q_${q.tag.toLowerCase()}`,
      why: "Distinguishes organised coordination from independent similar viewpoints, and commercial-strategy criticism from personal-loyalty claims.",
      next: "Source primary statements, first-framing actors, and any coordination artefacts — or evidence of independent origin.",
      priority: "High",
      status: "Open",
    })),
    timeline: JENSEN_TIMELINE_RECORDS.map((t) => ({
      ...t,
      additionalUrls: t.additionalUrls ? t.additionalUrls.map((u) => ({ ...u })) : undefined,
      evidenceTags: [...(t.evidenceTags || [])],
    })),
    marketSeries: JENSEN_MARKET_SERIES,
  };

  const views = {
    Actors: {
      questions: [
        OPEN_QUESTIONS[2].question,
        OPEN_QUESTIONS[3].question,
        "Which actors besides national-security advocates appear if commercial or media incentives dominate?",
      ],
      gaps: [
        "First-framing individuals/organisations not established by primary records.",
        "NYT and Anthropic appear only inside unverified P01 mechanism and commentary (E07, E08, E13, E16).",
      ],
      expansions: [],
    },
    Timeline: {
      questions: [
        OPEN_QUESTIONS[0].question,
        OPEN_QUESTIONS[1].question,
        OPEN_QUESTIONS[6].question,
      ],
      gaps: [
        "Key November anchors (4 Nov letter, 12 Nov transition, 23 Nov reinstatement) are recorded (E03, E05, E17), but full Huang statements and Rubio March memo text are not yet in the ledger.",
        "Temporal precedence (4 Nov → 12 Nov) does not establish causation.",
      ],
      expansions: [],
    },
    Incentive: {
      questions: [
        OPEN_QUESTIONS[5].question,
        "How do political donations (E07) and commercial rivalry compare against independent policy concern (E09, E10)?",
      ],
      gaps: [
        "Commercial and political incentives are discussed in commentary (E06, E07, E09, E10), not established as causal drivers.",
      ],
      expansions: [],
    },
    Constraint: {
      questions: [
        OPEN_QUESTIONS[8].question,
        "How does Singapore MHA's false-declarations scope (E04) bound claims about espionage or export-control breaches (E14)?",
      ],
      gaps: ["Primary export-control filings and compliance disclosures are not yet attached."],
      expansions: [],
    },
    Counterfactual: {
      questions: [
        OPEN_QUESTIONS[4].question,
        OPEN_QUESTIONS[7].question,
        OPEN_QUESTIONS[9].question,
      ],
      gaps: [
        "No direct coordination evidence recorded across E01–E17; psywar framing remains unverified commentary.",
        "Discriminating artefacts for organised campaign vs independent similarity are still missing.",
      ],
      expansions: [],
    },
    Audience: {
      questions: [
        OPEN_QUESTIONS[5].question,
        "Who needs the distinction between documented official anchors (E03–E05) and unverified commentary (E06–E16)?",
        OPEN_QUESTIONS[9].question,
      ],
      gaps: ["No ReviewGate-approved audience draft; perspectives remain proposed explanations."],
      expansions: [],
    },
  };

  const drafts = [
    {
      id: "draft_html_guardrail",
      title: "Perspective draft · Guardrail (facts vs commentary)",
      mode: "fixture",
      label: "Imported case discipline — not an approved finding",
      stopFlags: [
        "COMMENTARY ≠ VERIFIED COORDINATION",
        "psywar framing exceeds recorded evidence",
        "caused/explains unused",
      ],
      paragraphs: [
        {
          text: "Documented anchors establish the 12 Nov 2026 Nvidia CEO transition (E03), Singapore MHA's statement that Alice Huang / Megaspeed were investigated for false declarations rather than espionage (E04), and press accounts of Huang's 23 Nov reinstatement alongside 'unproven' spy assessments (E05).",
          citations: ["html_rel_nvidia_resignation", "html_rel_mha_controversy", "html_rel_resignation_reinstatement"],
          grades: ["A", "A", "B"],
        },
        {
          text: "X and Substack commentary splits sharply: posts such as Crooke (E06), Liao (E07), @travisk (E12), @ns123abc (E13), @QualCompounders (E15), and @KimChiSpicey (E16) argue a China-hawks / psyop / hit-job thesis, whereas Raleigh (E09) and Mowshowitz (E10) argue genuine policy and governance grounds. None document central coordination; keep competing perspectives alive until discriminating primary evidence arrives.",
          citations: ["html_rel_e01_motive", "html_rel_e06_e10", "html_rel_p01_p02"],
          grades: ["C", "C", "P"],
        },
      ],
      createdAt: now,
    },
    {
      id: "draft_html_p01_p02",
      title: "Perspective draft · Campaign allegation vs policy response",
      mode: "fixture",
      label: "Competing explanations — not approved causal claims",
      stopFlags: ["P01 names NYT/Anthropic without established coordination", "X/Substack posts are commentary"],
      paragraphs: [
        {
          text: "P01 proposes an organised campaign by China hawks (mechanism names NYT and Anthropic). While commentary posts (E06, E07, E12, E13, E15, E16) advance variants of this view, none provide primary documentation of central coordination; E01/E02 remain Unverified.",
          citations: ["html_claim_p01", "html_claim_e01", "html_rel_p01_nyt", "html_rel_p01_anthropic"],
          grades: ["P", "C", "P", "P"],
        },
        {
          text: "P02 offers a non-campaign alternative: genuine policy and governance response, echoed in counterweight commentary (E09, E10) and bounded by Singapore MHA's false-declarations scope (E04). Distinguishing P01 from P02 is Q05/Q08.",
          citations: ["html_claim_p02", "html_rel_p01_p02", "html_rel_e04_e09"],
          grades: ["P", "P", "B"],
        },
      ],
      createdAt: now,
    },
  ];

  return {
    id: issueId,
    title: "Jensen Huang, Nvidia, China and the GPU ecosystem controversy",
    brief: QUESTION,
    seedNotes: NOTES,
    createdAt: now,
    updatedAt: now,
    is_synthetic: false,
    fixture_key: "codex_html_jensen",
    fixture_version: CODEX_HTML_FIXTURE_VERSION,
    graph_frozen: false,
    entities,
    events,
    relations,
    proposals: [],
    views,
    drafts,
    reviewPackages: [],
    reading,
    history: [
      {
        at: now,
        action: "fixture_loaded",
        detail:
          "Loaded Jensen/Nvidia case with verified official anchors (E03–E05) and verified Substack/X commentary ledger (E06–E17)",
      },
    ],
  };
}
