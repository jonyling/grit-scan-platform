# Publish the Group IT signal workbook

This workflow writes one 42-column workbook from complete `ste`, `urs` and
`urs-tw` daily runs. It can also upload the workbook to the Group IT SharePoint
document library.

## Prerequisites

Complete the three daily runs first:

```bash
.venv/bin/python -m grit daily --pack ste urs urs-tw --date YYYY-MM-DD
```

Configure these names in the ignored `.env` file:

```text
GIT_GRIT_TENANT_ID=
GIT_GRIT_CLIENT_ID=
GIT_GRIT_CLIENT_SECRET=
GIT_GRIT_SITE_URL=
GIT_GRIT_DOCUMENT_LIBRARY=Documents
GIT_GRIT_DRIVE_ID=
GIT_GRIT_OUTBOUND_FOLDER=General/GCP/GRIT-Scan-2-Outbound
GIT_GRIT_TIMEOUT_SECONDS=30
```

Use a client with only the application permissions Group IT approved for this
site. Keep the client secret outside Git.

> **Warning:** Rotate any client secret that was shared in chat before using it
> for a live upload.

## Build the workbook

Run the local export:

```bash
.venv/bin/python -m grit daily-sharepoint --date YYYY-MM-DD
```

GRIT stages the workbook under:

```text
output/group-it-sharepoint/YYYY-MM-DD/
```

The file name is `GIT_GRIT_Pending_Summary_YYYYMMDD.xlsx`.

The staging folder is ignored by Git. GRIT does not use it as a scan input.

## Upload the workbook

After local validation succeeds, upload the same file:

```bash
.venv/bin/python -m grit daily-sharepoint --date YYYY-MM-DD --upload
```

The command resolves the site and `Documents` drive. It creates or reuses:

```text
General/GCP/GRIT-Scan-2-Outbound
```

It does not enumerate or delete files in `General/GCP`. It replaces only the
date-stamped workbook in the outbound folder.

The command uploads a workbook file. It does not create or update SharePoint
list items.

## Understand the scores

Gemini proposes raw Likelihood (D) and raw Impact (E) on a 1–5 scale. GRIT
checks both ratings and keeps their grounded justifications.

Deterministic code calculates every displayed score:

- `D = raw Likelihood / 5`
- `E = raw Impact / 5`
- `A = (raw Likelihood × raw Impact) / 25`
- `B = deterministic URS relevance evidence class / 100`
- `C = LOW 0`, `MEDIUM 0.5`, or `HIGH 1`
- `Priority Recommendation = round((A + B + C) / 3, 2)`

The model never sets A, B, C or Priority Recommendation.

These D and E judgements exist only in the Group IT workbook. They do not change
the governed workflow score, severity, RED state or review decision.

## Rerun safely

A rerun uses the validated enrichment cache when its signal, assessment and
prompt version are unchanged. It reuses the local workbook when its content hash
is unchanged.

An upload is idempotent by date and workbook name. The upload ledger records the
drive-item ID, ETag, local SHA-256 hash and confirmation state. It stores no
access token or client secret.

## Verify a first upload

1. Confirm the Graph app can resolve the site and `Documents` drive.
2. Run the upload for a validation date.
3. Confirm the workbook appears in `General/GCP/GRIT-Scan-2-Outbound`.
4. Compare its row count and date-stamped filename with the local workbook.
5. Ask Group IT to confirm that the workbook can be ingested.
