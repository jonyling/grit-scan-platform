# 42. Daily lane and nightly index

**Status:** Built (Step 4 of the merged plan), 2026-10-20.
**Trigger:** The merged plan in [docs/design/reader-notes.md](../docs/design/reader-notes.md), section 11, and the Co-Pilot design, section 5 ([docs/design/copilot-architecture.md](../docs/design/copilot-architecture.md)).
**Builds on:** specs 40 and 41.

## 1. What it does

Once a day, GRIT-Scan reads the registered RSS and API feeds for each pack. It also asks Currents, Brave News and GDELT's artlist about standing conditions and active management requests. The daily caps are 25 Currents queries, 10 Brave queries and 8 GDELT queries per pack. Sphera contributes up to 10 event messages per pack. Once a month it sweeps named sources that have no usable feed. Every page goes through a daily-specific deterministic assessment. A nightly index then groups pages into events and writes a digest per pack. The Co-Pilot uses the digests to answer "what's new". The weekly and monthly scans are unchanged.

To run it once a day, for example at 05:30 Singapore time from `cron`:

```bash
.venv/bin/grit daily
```

A crontab line for the host:

```text
30 5 * * * cd /home/khengaikjony.ling/grit-scan-platform && .venv/bin/grit daily >> output/daily.log 2>&1
```

These options change the run:

- `--lookback-days 7` catches up after a gap. The default reads two days.
- `--no-currents` sends no Currents query.
- `--no-brave` sends no daily Brave query.
- `--no-gdelt` sends no GDELT query.
- `--no-sweep` skips the source sweep.
- `--dry-run` prints the packs, feeds and due sweeps without fetching.

## 2. The feed register

`grit/daily/feeds.py` lists every feed with its packs, its status, and the reviewed basis that names the source. A feed normally enters from a reader's note (Co-Pilot decision 4). A source can also enter from a reviewed relevance benchmark, provided the basis records the benchmark and date. The 30 November 2026 Group-IT workbook added The Straits Times, CNBC, Maritime Executive and The Record as periodic sweeps.

| Status | Meaning | Feeds on 20 October 2026 |
|---|---|---|
| ACTIVE | Read every day | Atlantic Council, Defense News, SemiAnalysis, Tom's Hardware, Epoch AI, METR, UK AI Security Institute, NIST, The Quantum Insider, and the Federal Register notices of BIS and OFAC |
| STALE | The feed answers, but its newest item is months old | TrendForce (July 2026), CSIS (2016) |
| BLOCKED | The site refuses automated readers, or has no feed | ISW, RUSI, Breaking Defense, Janes, TSMC, PIF, NEOM, u.ae, Anthropic, IBM Quantum, World Bank, IMF, CISA |

BIS and OFAC block automated readers. OFAC's own feed also stopped in February 2025. Both publish their rules and notices in the Federal Register, so GRIT-Scan reads the Federal Register feeds instead. The Federal Register has no separate CISA agency, so CISA stays blocked. An unknown agency filter makes the Federal Register return every agency's documents. `grit feeds --check` therefore checks each agency first.

To list the register, or to read every feed now and report its newest item:

```bash
.venv/bin/grit feeds
.venv/bin/grit feeds --check
```

### Cyber sources (added 23 October 2026)

CSA and CISA are rated sources in the DS&C and URS source registers. The feed register only carried sources Wilson named in N1, so GRIT-Scan read neither until 23 October 2026. Both now serve the Group, DS&C and URS daily runs:

| Source | How it is read |
|---|---|
| CISA Known Exploited Vulnerabilities | The catalogue's JSON. Each vulnerability CISA adds becomes an item linked to its NVD record, with the required action and due date. |
| CISA advisories | Blocked (HTTP 403). One daily Currents query, "CISA advisory", for the news that reports them. |
| Cyber Security Agency of Singapore | No feed. One daily Currents query, "Cyber Security Agency of Singapore", for the news that reports its advisories. |

A register entry with a `currents` query is read this way every day, whatever its status.

### URS Taiwan official hazard and cross-strait sources (added 26 October 2026)

Improvement point 14 gives URS Taiwan its own daily run, fed by official sources. Each source is read in its own format, and each report becomes one item:

| Source | How it is read |
|---|---|
| USGS earthquakes | The past-week GeoJSON feed. One item per earthquake of magnitude 5.0 or more (`USGS_MIN_MAG`) in the Taiwan region (longitude 118 to 123.5, latitude 21 to 26.5), with depth, PAGER alert level and tsunami flag. |
| Taiwan NCDR official alerts | NCDR's Atom feed, which is public domain and carries the Central Weather Administration's warnings. One item per typhoon, tsunami, heavy-rain, flooding, debris-flow, work-and-school-closure, power, water or air-raid alert. The title gives the category in English. The alert text stays in Chinese as issued. Earthquakes come from USGS, which gives magnitudes. |
| Taiwan Ministry of National Defense | The English PLA Activities list. One item per daily report, titled with its counts, for example "Taiwan MND: 3 PLA aircraft sorties, 6 PLAN ships, 9 official ships around Taiwan; 1 crossed the Strait median line". A report is dated 06:00 Taiwan time on its issue date. |
| NASA FIRMS | The VIIRS area API for Taiwan. One item per day with 5 or more high-confidence fire detections (`FIRMS_MIN_DETECTIONS`), giving the strongest detection's location. It needs a free `FIRMS_MAP_KEY`. Until one is set, each daily run reports the feed as failed. Error messages never show the key. |
| Central Weather Administration | Blocked. Its RSS terms forbid parsing it into derived products, and its open-data API needs a key. Its warnings arrive through NCDR. |

An official daily series repeats its wording every day, so the near-duplicate rule would merge a week of MND reports into one. Reports from the same series publisher (`SERIES_PUBLISHERS` in `grit/core/reader_filter.py`: MND, USGS, NCDR, NASA and CISA) dated on different days are therefore never merged. Other outlets' pages still merge into them as corroboration.

On 26 October 2026, a dry run read three MND reports, and the URS Taiwan rules kept all three under the Taiwan Strait pressure condition. USGS had no earthquake of magnitude 5.0 or more that week. NCDR's alerts were wind, road and reservoir notices, which GRIT-Scan does not read.

### Source sweep for stale and blocked sources

Each stale or blocked source has a sweep query, such as `site:understandingwar.org`. Once every 28 days (`SWEEP_DAYS`), `grit daily` sends one Brave News query per source for the last week: about 16 queries a month, within Brave's free credit. A source whose query failed is tried again the next day. `grit daily` skips the sweep when there is no Brave key, or when Brave is within 10% of its monthly limit. `--no-sweep` turns the sweep off.

Only the source's own pages are kept from the results. They enter the daily runs of every pack the source serves, where the same rules decide on them. Kept pages are queued for the next weekly or monthly scan. On 20 October 2026, 11 of the 15 sources returned 115 pages, and the rules kept 18. CISA, RUSI, PIF and u.ae returned nothing that week.

A page from a source not in the register, such as an article a reader forwards, can reach the pool through **Add to pool** under a web citation in the Co-Pilot, or with `grit pool-add` (spec 41).

### Topic keywords in Title Case headlines

The sweep found a fault in the matching rule. A name stops at another capitalized word, so "Leonardo" does not match "Leonardo DiCaprio". That guard also applied to topic keywords. As a result, a condition keyword never matched a Title Case headline: "Houthi" did not count in "Houthi Attacks in Saudi Arabia". Condition, hazard and watchpoint keywords now skip the name guard. Names keep it. The fix applies to runs assessed from 20 October 2026. Earlier weekly runs were not reassessed, because their briefs are already written.

## 3. The daily run

For each pack an active feed serves, and the Group pack:

1. The run `DATE-PACK-daily` starts, with kind `DAILY`.
2. Each active feed's items from the lookback window become signals with a sighting in the run. An item without a date is skipped, because its age cannot be checked.
3. The week's source-sweep pages for the pack's stale and blocked sources join the run.
4. Currents receives one query per standing condition and per active management request, from the pack's scan plan. The sightings carry the query's lane and target, as in a weekly scan. `CURRENTS_DAILY_MAX` caps the queries per pack and day (default 25). A query already answered that day is not sent again.
5. Brave News receives the same plan, capped at 10 queries per pack and 20 results per query. The existing monthly Brave usage guard still applies. Answered queries are recorded even when they return no page, so reruns do not spend the daily allowance again.
6. GDELT's DOC artlist receives the same conditions and requests, up to `GDELT_DAILY_MAX` per pack (default 8), with five seconds between queries. Each call has a 30-second timeout. The lane retries an HTTP 429 twice, with 5-second and 15-second waits, before stopping that pack's GDELT lane. The artlist has a title and no publication date, so the page date is GDELT's seen time. The keep rule applies to that date. A page seen after the run date is dropped. A page outside the window is stale. A transport failure stops the lane for that pack. It does not count as an empty day. A query GDELT cannot answer is skipped. The 15-minute events export stays an index and is not written as signals.

   Sphera event messages are read once per daily run when `secrets/sphera.env` holds an OAuth password grant and an `event_messages` URL. Up to the same 10 newest messages are added to every pack. Risk-object names are attached for directly affected suppliers. Score cards and Sphera's own scores are not read. A Sphera transport failure is reported. It does not count as an empty day, and the other sources still run. `--no-sphera` skips the lane.
7. New pages are embedded. The run's deterministic assessment then applies the link ladder, keep rule, tier, conditions, harm scorer and RED rule. RED events from `grit/core/red_events.py` are merged with `config/red-patterns.json`. A rule id already in the file is not replaced. `grit daily`, `grit scan`, and `grit assess` append any missing ids to the file.

   Daily runs use the command's lookback window, including the run date. They do not reuse a pack's weekly or monthly scan window.
   Group and business-area daily runs require a governed exposure rung or a strong active management request.
   A condition, theme, sector keyword, or country mention alone is not enough.
   Entity daily packs retain their governed standing conditions and official hazard observations.
8. Every kept page is queued for the pack's next weekly or monthly scan (`pool_additions`, added by `daily-lane`). That scan's rules assess it again before it can reach a brief.
9. RED drafts are written as the weekly report does. A page gets one draft per pack, whichever run reads it first. When `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET`, `GRAPH_MAIL_SENDER`, and `GRIT_RED_MAIL_TO` are all set, each new draft is sent through Microsoft Graph to those duty-team mailboxes only. The status becomes `SENT_TO_DUTY`. A named person forwards it or dismisses it. A missing setting or a bad address leaves the draft unsent. A weekly run does not send mail. Drafts and duty-team sends from daily runs show in the dashboard's RED tab beside the selected run's own.
10. The run's kept signals are written to `output/runs/DATE-PACK-daily/DATE-PACK-daily-signals.csv` (improvement point 9), in the brief's order: tier, RED first, newest first. The columns are published time, tier, RED, risk level, trend, harm, link to STE, independent publishers, title, publisher, the feed or query that found it, why it was kept, and URL. The file is UTF-8 with a byte-order mark, so Excel shows Chinese titles correctly.

Weekly and monthly code ignores `DAILY` runs. This covers the previous-run comparison, the dashboard's run list, the Co-Pilot's `get_state`, and the fit report. The Co-Pilot's signal search includes daily pages.

## 4. The nightly index

`grit daily` ends with the nightly index. To run the index alone:

```bash
.venv/bin/grit index
```

Each step is deterministic and safe to repeat.

| Step | What it does |
|---|---|
| Full text | Adds new signals to the FTS5 index. |
| Events | Joins each newly kept signal to an event when it tells the same story: the same title within 8 days, or cosine 0.90 or more with a member published within 8 days. Otherwise it starts an event. The lead is the best-labelled member: lowest tier, then earliest. The Co-Pilot's search collapses pages of one event into one result. |
| Digests | For each pack and day, from the runs dated that day: the newly kept pages, the new tier 1 and 2 events, the events that match an active management request (whatever their tier), RED patterns and drafts, moved standing items, and watchpoint updates. A page kept on an earlier day is not new again. Each night rebuilds the last three days. `grit report` also rebuilds its run date's digest, so a weekly run that finishes after the night's index still reaches its day. |
| Retention | After 90 days, a page that no run kept keeps its title and the first 500 characters of its text. Kept pages and all vectors stay whole. |

### Daily topic and situation memory pilot

The normal nightly index attaches new events to existing canonical topics. The daily memory pilot adds provisional topic merging
for one selected pack:

```bash
grit daily --memory-pack PACK
```

The resolver keeps three outcomes in `daily_topic_resolutions`:

| Status | Meaning |
|---|---|
| `ATTACHED` | The event continues an existing canonical topic. |
| `PROVISIONAL` | The event joins a daily candidate topic. The row cannot stand as a weekly canonical topic. |
| `UNASSIGNED` | The evidence does not support a topic. |

Provisional candidates remain append-only and pack-scoped. The next weekly Topic Resolver may validate, merge, split, rename,
promote, or reject a candidate. Daily topic model output cannot change a band, score, priority, RED state, or approval.

After topic resolution, the pilot writes `daily_situation_snapshots`. Each row has a governed risk theme, optional topic key,
pack, and optional entity. A row states the current situation, the change from the prior row, governed exposure, uncertainties,
indicators, and original event and signal IDs.

The pilot writes a pack-level row when the pack is the relevant scope. It also writes an entity-level row when the governed
assessment names an entity hit. Global theme evidence alone does not create an entity exposure conclusion.

The pilot writes `CHANGED` when new evidence materially changes the situation. A quiet day writes `NO_MATERIAL_CHANGE` and
points to the prior row without repeating its narrative, exposure, uncertainties, or indicators. A failed or unavailable
model call writes `INSUFFICIENT_EVIDENCE` or `WITHHELD`. It does not create a success-shaped summary.

Daily snapshots are continuity memory. Weekly reasoning receives the daily chronology and still cites the original signals.
A generated snapshot is never a source citation.

Read the ledger with:

```bash
grit daily-memory --pack PACK --since YYYY-MM-DD --until YYYY-MM-DD
```

The default inspection view contains only first-seen event evidence and the latest standing snapshot for each day and subject.
Use `--history` to include repeated lookback evidence and superseded same-day rows from the append-only audit ledger.

## 5. whats_new and the Co-Pilot

The Co-Pilot's `whats_new` tool reads the digests since a date (default: the last 7 days) for the packs in the reader's reach. Each day's digest is a citable brief-state source (`B`) whose text states its counts. Each new event is a signal source (`S`). The drawer has a **What's new since yesterday?** button.

The answer checks also changed:

- Codes in capitals that carry a digit, such as `STE-GC-01`, `H200` or `HBM3E`, are not read as numbers. Amounts and units such as `$12bn`, `3x` or `40-year` are still checked.
- An answer can name today's or yesterday's date ("since 19 October") without a source. The bare numbers of those dates are still checked elsewhere in a sentence.

## 6. Live result, 20 October 2026

A 7-day catch-up read 274 pages from 11 feeds and 28 Currents queries. The rules kept 46, and all 46 were queued for the next scans. The nightly index grouped 1,421 kept signals into 1,361 events, 48 of them with more than one outlet.

## 7. Staff-log grounding (added 17 November 2026)

When `secrets/internal-context.json` is present, the daily assessment uses `grit.core.people` to match people-risk lexicon terms in the title or lead against staffed countries. A match elevates the signal within its briefing tier (`staff_priority` on `priority_json`), appends the staff summary and as-at to `relevance_basis` / "Why kept", and feeds the SharePoint `Adverse` column (spec 48). It does not invent a `PEOPLE` rung or Direct exposure from people alone — those stay adverse-only (spec 46).

## 8. Not yet built

- A scheduler on the host. The crontab line in section 1 is ready. Installing it is the operator's decision.
- Feeds for readers other than Wilson, who have no notes yet.

## 9. Group IT SharePoint import (added 30 November 2026)

After complete `ste`, `urs` and `urs-tw` daily runs, the operator can write the kept, de-duplicated events in Group IT's 42-column
`Lens A Risk Intelligence` SharePoint import format:

```bash
.venv/bin/python -m grit daily-sharepoint --date YYYY-MM-DD
.venv/bin/python -m grit daily-sharepoint --date YYYY-MM-DD --upload
```

The local file is staged under `output/group-it-sharepoint/YYYY-MM-DD/`. The optional upload writes only to
`General/GCP/GRIT-Scan-2-Outbound` in the configured `Documents` library. GRIT uploads a workbook. It does not create
or update SharePoint list items.

The selector groups by canonical event. It prefers the URS assessment, then URS-TW, then STE. Group-only events remain
eligible when a governed path and the qualitative admission checks support them. The existing 13-column daily CSV and
spec 48 review lists are unchanged.

The export keeps the target's score contract:

- Gemini proposes raw Likelihood (D) and Impact (E) on the 1–5 scale with grounded justifications.
- GRIT normalizes D and E by dividing each by 5.
- Risk Score (A) is calculated locally as `(raw D × raw E) / 25`.
- Relevancy Score (B) is calculated locally from the URS entity, country, industry and competitor evidence rubric.
- Confidence (C) maps the persisted assessment label: LOW `0`, MEDIUM `0.5`, HIGH `1`.
- Priority Recommendation is the locally rounded average of A, B and C.

The model never assigns A, B, C or Priority Recommendation. A proposal is admitted only after JSON shape, raw rating,
choice, quote, source-number and location checks pass. A failed or withheld row stops the export, so an incomplete
workbook is not presented as ready for import. Validated enrichment is persisted by signal, run and input hash and is
reused on rerun.

These D/E handover judgements are export metadata for Group IT. They do not enter the governed workflow score,
severity, likelihood, RED or review decision.

Signal, outlet, publication, linkage, register involvement, canonical LOB, risk category and adverse status come from
the deterministic daily assessment. Target-controlled `Signal ID` stays blank for SharePoint to assign. Nearest URS
entity, address and distance stay blank unless an approved internal fact supplies them; page text alone never creates
that proximity evidence.

The upload uses a dedicated `GIT_GRIT_*` credential namespace. It resolves the site and `Documents` drive before writing.
It creates or reuses only the dedicated outbound folder and replaces only the date-stamped workbook. The upload ledger
stores no token or client secret.
