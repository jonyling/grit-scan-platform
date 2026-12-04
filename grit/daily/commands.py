"""grit daily, grit index and grit feeds (spec 42)."""

from __future__ import annotations

import argparse
import json
import os
from datetime import date
from typing import Any, Callable


def _daily_topic_invoker(
    pool: Any,
    day: date,
    pack: str,
    client: Any,
    model: str,
) -> Callable[[str, str, dict[str, Any], Callable[[Any], Any]], tuple[Any, Any]]:
    """Invoke and audit one daily topic role, repairing one contract failure."""
    from grit.agents.loop.llm import LoopError, call_json
    from grit.agents.topics import PROMPTS as TOPIC_PROMPTS
    from grit.agents.weekly import ContractError
    from grit.core.canonical import canonical_hash
    from grit.pipeline.resolve_topics import ensure_topic_index_run

    def invoke(role: str, task: str, payload: dict[str, Any], validate: Callable[[Any], Any]):
        run_id = ensure_topic_index_run(pool, day, pack)
        input_hash = canonical_hash({"role": role, "system": TOPIC_PROMPTS[role], "payload": payload})
        request = payload
        violations: list[str] = []
        raw: Any = None
        attempts = 0
        for attempt in range(2):
            attempts += 1
            try:
                raw = call_json(
                    client,
                    model=model,
                    system=TOPIC_PROMPTS[role],
                    payload=request,
                    retries=1,
                    pause=1.0,
                )
                checked = validate(raw)
            except ContractError as exc:
                violations.append(str(exc))
                if attempt == 0:
                    request = {
                        **payload,
                        "previous_draft": raw,
                        "violations": list(violations),
                        "instruction": "Repair exactly the listed contract violations. Return only the required JSON object.",
                    }
                    continue
                pool.log(
                    actor_type="AGENT",
                    actor=role,
                    run_id=run_id,
                    version="daily",
                    model=model,
                    subject=task,
                    input_hash=input_hash,
                    output_hash=canonical_hash(raw),
                    status="FAILED",
                    detail={"attempts": attempts, "violations": list(violations)},
                )
                raise
            except LoopError as exc:
                violations.append(str(exc))
                pool.log(
                    actor_type="AGENT",
                    actor=role,
                    run_id=run_id,
                    version="daily",
                    model=model,
                    subject=task,
                    input_hash=input_hash,
                    status="FAILED",
                    detail={"attempts": attempts, "violations": list(violations)},
                )
                raise
            break
        pool.log(
            actor_type="AGENT",
            actor=role,
            run_id=run_id,
            version="daily",
            model=model,
            subject=task,
            input_hash=input_hash,
            output_hash=canonical_hash(checked),
            status="VALIDATED",
            detail={"attempts": attempts, "violations": list(violations)},
        )
        return checked, None

    return invoke


def _new_daily_topic_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Hide cross-day repeats of signal evidence from the default memory view."""
    seen_signals: set[str] = set()
    seen_events: set[str] = set()
    found: list[dict[str, Any]] = []
    for row in sorted(rows, key=lambda item: (str(item.get("day") or ""), int(item.get("daily_topic_id") or 0))):
        signals = [str(item) for item in (row.get("signal_ids") or []) if item]
        events = [str(item) for item in (row.get("event_ids") or []) if item]
        fresh_signals = [item for item in signals if item not in seen_signals]
        fresh_events = [item for item in events if item not in seen_events]
        seen_signals.update(signals)
        seen_events.update(events)
        if not fresh_signals and not fresh_events:
            continue
        found.append({
            **row,
            "signal_ids": fresh_signals or list(signals),
            "event_ids": fresh_events or list(events),
        })
    return found


def daily_main(argv: list[str] | None = None) -> int:
    from grit.acquisition.sphera_lane import ensure_placeholder, sphera_status
    from grit.core.red_events import report_synced
    from grit.daily.feeds import active
    from grit.daily.index import nightly
    from grit.daily.lane import BRAVE_DAILY_MAX, GDELT_DAILY_MAX, daily_packs, due_sweeps, run_daily, sweep_sources
    from grit.pool import Pool
    from grit.profiles import load_profiles
    from grit.settings import CONFIG_DIR, load_local_env

    parser = argparse.ArgumentParser(prog="grit daily", description="Run the daily lane for each pack, then the nightly index. Run it once a day, for example from cron.")
    parser.add_argument("--pack", nargs="+", help="Packs. Default: every pack an active feed serves, and the Group pack.")
    parser.add_argument("--date", type=date.fromisoformat, default=date.today(), help="Day, YYYY-MM-DD. Default today.")
    parser.add_argument("--lookback-days", type=int, default=2, help="Read feed items published this many days before the day. Use 7 to catch up.")
    parser.add_argument("--no-currents", action="store_true", help="Send no Currents query.")
    parser.add_argument("--no-brave", action="store_true", help="Send no daily Brave queries.")
    parser.add_argument("--no-gdelt", action="store_true", help="Send no GDELT artlist query.")
    parser.add_argument("--no-sphera", action="store_true", help="Do not read Sphera event messages.")
    parser.add_argument("--no-sweep", action="store_true", help="Skip the weekly source sweep of stale and blocked sources.")
    parser.add_argument(
        "--memory-pack",
        help="Pilot daily topic merging and situation memory for one pack. Defaults to GRIT_DAILY_MEMORY_PACK.",
    )
    parser.add_argument("--dry-run", action="store_true", help="Print the packs and feeds. Fetch nothing.")
    args = parser.parse_args(argv)
    load_local_env()
    packs = daily_packs(args.pack)
    memory_pack = args.memory_pack or os.environ.get("GRIT_DAILY_MEMORY_PACK", "").strip() or None
    if memory_pack and memory_pack not in packs:
        parser.error(f"--memory-pack must be one of today's selected packs: {', '.join(packs)}")
    if args.dry_run:
        for pack in packs:
            print(f"{pack}: feeds {', '.join(feed.feed_id for feed in active([pack])) or 'none'}" + ("" if args.no_currents else "; Currents: up to 25 queries"))
        if not args.no_gdelt:
            print(f"GDELT: one artlist query per standing condition and active request, capped at {GDELT_DAILY_MAX} per pack.")
        if not args.no_brave:
            print(f"Brave: up to {BRAVE_DAILY_MAX} plan-driven news queries per pack.")
        if not args.no_sweep:
            due = due_sweeps(Pool(), args.date)
            print(f"Source sweep due: {', '.join(feed.feed_id for feed in due) or 'none'} ({len(due)} Brave queries).")
        ensure_placeholder()
        print(f"Sphera: {'skipped' if args.no_sphera else f'up to 10 messages per pack; {sphera_status()}'}")
        if memory_pack:
            print(f"Daily memory pilot: {memory_pack}")
        return 0
    report_synced(CONFIG_DIR / "red-patterns.json")
    pool = Pool()
    ensure_placeholder()
    sphera_pages, sphera_stopped = _sphera_pages(args)
    swept_pages = {} if args.no_sweep else sweep_sources(pool, args.date)
    profiles = list(load_profiles().values())
    for pack in packs:
        print(f"== {pack} daily, {args.date}")
        result = run_daily(
            pool, pack, args.date, use_currents=not args.no_currents, use_gdelt=not args.no_gdelt, send_mail=True,
            use_brave=not args.no_brave,
            lookback_days=args.lookback_days, profiles=profiles, swept_pages=swept_pages,
            sphera_pages=sphera_pages, sphera_stopped=sphera_stopped,
        )
        mail = result.red_mail.get("status") or "not sent"
        print(f"  {result.signals} pages ({result.new_signals} new), {result.kept} kept, {result.queued} queued for the next scan, {result.red_drafts} RED drafts. Mail: {mail}.")
        print(f"  Signals CSV: {result.csv}")
    client = model = topic_invoke = None
    if memory_pack:
        from grit.agents.gemini import gemini_client
        from grit.cli import DEFAULT_MODEL

        client = gemini_client()
        model = str(os.environ.get("GEMINI_MODEL") or DEFAULT_MODEL)
        topic_invoke = _daily_topic_invoker(pool, args.date, memory_pack, client, model)

    index = nightly(
        pool,
        args.date,
        memory_packs=[memory_pack] if memory_pack else [],
        client=client,
        model=model,
        topic_invoke=topic_invoke,
    )
    print(f"Index: {index['fts_added']} pages indexed; events {index['events']}; digests {index['digests']}; {index['retained']} old dropped pages trimmed.")
    if memory_pack:
        print(f"Daily memory: topics {index['topics']}; situations {index['situations'][memory_pack]}")
    return 0


def _sphera_pages(args: argparse.Namespace) -> tuple[list[dict] | None, str | None]:
    """One fetch for every pack. None means the lane is off. A failure is reported and is not an empty day."""
    from grit.acquisition.sphera_lane import SpheraFetchError, alert_pages, sphera_configured, sphera_status

    if args.no_sphera:
        print("Sphera: skipped")
        return None, None
    if not sphera_configured():
        print(f"Sphera: {sphera_status()}")
        return None, None
    try:
        pages = alert_pages(args.date, args.lookback_days)
    except SpheraFetchError as exc:
        stopped = str(exc)[:160]
        print(f"Sphera stopped: {stopped}")
        return [], stopped
    print(f"Sphera: {len(pages)} event messages")
    return pages, None


def index_main(argv: list[str] | None = None) -> int:
    from grit.daily.index import nightly
    from grit.pool import Pool

    parser = argparse.ArgumentParser(prog="grit index", description="Run the nightly index only: full text, events, digests and retention.")
    parser.add_argument("--date", type=date.fromisoformat, default=date.today())
    parser.add_argument("--memory-pack", help="Also run daily topic merging and situation memory for one pilot pack.")
    args = parser.parse_args(argv)
    client = model = topic_invoke = None
    memory_packs: list[str] = []
    if args.memory_pack:
        from grit.agents.gemini import gemini_client
        from grit.cli import DEFAULT_MODEL
        from grit.settings import load_local_env

        load_local_env()
        client = gemini_client()
        model = str(os.environ.get("GEMINI_MODEL") or DEFAULT_MODEL)
        memory_packs = [args.memory_pack]
    pool = Pool()
    if memory_packs:
        topic_invoke = _daily_topic_invoker(pool, args.date, memory_packs[0], client, model)
    print(nightly(
        pool,
        args.date,
        memory_packs=memory_packs,
        client=client,
        model=model,
        topic_invoke=topic_invoke,
    ))
    return 0


def memory_main(argv: list[str] | None = None) -> int:
    from datetime import timedelta

    from grit.daily.situations import compact_situation_view
    from grit.pool import Pool

    parser = argparse.ArgumentParser(
        prog="grit daily-memory",
        description="Read daily provisional topics and risk-theme situation snapshots.",
    )
    parser.add_argument("--pack", required=True)
    parser.add_argument("--since", type=date.fromisoformat, default=date.today() - timedelta(days=7))
    parser.add_argument("--until", type=date.fromisoformat, default=date.today())
    parser.add_argument("--theme", help="Filter to one governed risk theme ID.")
    parser.add_argument("--entity", help="Filter to one entity ID.")
    parser.add_argument("--history", action="store_true", help="Include superseded snapshots and repeated lookback evidence.")
    args = parser.parse_args(argv)
    pool = Pool()
    situations = pool.daily_situation_snapshots(
        args.pack,
        args.since.isoformat(),
        args.until.isoformat(),
        entity_id=args.entity,
        risk_theme_id=args.theme,
        standing_only=not args.history,
    )
    topics = pool.rows(
        """SELECT * FROM daily_topic_resolutions
           WHERE pack = ? AND day >= ? AND day <= ?
           ORDER BY day, daily_topic_id""",
        (args.pack, args.since.isoformat(), args.until.isoformat()),
    )
    if args.theme:
        topics = [row for row in topics if args.theme in (row.get("risk_theme_ids") or [])]
    if not args.history:
        topics = _new_daily_topic_rows(topics)
        situations = [compact_situation_view(row) for row in situations]
    print(json.dumps({"topics": topics, "situations": situations}, indent=2, ensure_ascii=False, default=str))
    return 0


def feeds_main(argv: list[str] | None = None) -> int:
    from grit.daily.feeds import FEEDS, check_feeds

    parser = argparse.ArgumentParser(prog="grit feeds", description="List the daily feed register, or check every feed.")
    parser.add_argument("--check", action="store_true", help="Read every feed now and report its newest item.")
    args = parser.parse_args(argv)
    if args.check:
        for row in check_feeds():
            print(f"{row['status']:8} {row['feed']:18} items {row['items']:>4}  newest {row['newest'] or '-':20}  {row['error'] or ''}")
        return 0
    for feed in FEEDS:
        print(f"{feed.status:8} {feed.feed_id:18} packs {','.join(feed.packs):8} {feed.name}. Basis: {feed.basis}." + (f" {feed.note}" if feed.note else ""))
    return 0


def sharepoint_main(argv: list[str] | None = None) -> int:
    import os
    from pathlib import Path

    from grit.agents.gemini import gemini_client
    from grit.daily.sharepoint import PACKS, SharePointExportError, export_day
    from grit.daily.sharepoint_upload import (
        GroupItSharePoint,
        SharePointUploadError,
        upload_export,
    )
    from grit.pool import Pool
    from grit.settings import load_local_env

    parser = argparse.ArgumentParser(
        prog="grit daily-sharepoint",
        description="Write the combined STE and URS daily workbook in Group IT's 42-column format.",
    )
    parser.add_argument("--date", type=date.fromisoformat, default=date.today(), help="Daily run date, YYYY-MM-DD. Default today.")
    parser.add_argument("--output", type=Path, help="Local staging folder. Default: output/group-it-sharepoint/YYYY-MM-DD/.")
    parser.add_argument("--upload", action="store_true", help="After validation, upload only to the configured Group IT outbound folder.")
    args = parser.parse_args(argv)
    load_local_env()
    pool = Pool()
    try:
        client = gemini_client()
        result = export_day(
            pool,
            args.date,
            client=client,
            model=os.environ.get("GEMINI_MODEL") or "gemini-2.5-flash",
            folder=args.output,
        )
        upload = None
        if args.upload:
            group_client = GroupItSharePoint.from_env()
            upload = upload_export(pool, result, group_client)
    except (RuntimeError, SharePointExportError, SharePointUploadError) as exc:
        print(f"SharePoint export failed: {exc}")
        return 1
    print(
        f"{result['date']} {'+'.join(PACKS)}: {result['rows']} row(s); "
        f"{result['enrichments_reused']} cached enrichment(s); "
        f"{'reused workbook' if result['file_reused'] else 'wrote workbook'}: {result['path']}"
    )
    if upload is not None:
        print(
            f"Upload {'reused' if upload['reused'] else 'confirmed'}: "
            f"{upload['target_path']} ({upload['drive_item_id']})"
        )
    return 0
