"""grit daily, grit index and grit feeds (spec 42)."""

from __future__ import annotations

import argparse
from datetime import date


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
    parser.add_argument("--dry-run", action="store_true", help="Print the packs and feeds. Fetch nothing.")
    args = parser.parse_args(argv)
    load_local_env()
    packs = daily_packs(args.pack)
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
    index = nightly(pool, args.date)
    print(f"Index: {index['fts_added']} pages indexed; events {index['events']}; digests {index['digests']}; {index['retained']} old dropped pages trimmed.")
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
    args = parser.parse_args(argv)
    print(nightly(Pool(), args.date))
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
    from grit.daily.sharepoint import PACK, SharePointExportError, export_day
    from grit.pool import Pool
    from grit.settings import load_local_env

    parser = argparse.ArgumentParser(
        prog="grit daily-sharepoint",
        description="Write kept URS daily signals in Group IT's 44-column SharePoint import format.",
    )
    parser.add_argument("--pack", choices=(PACK,), default=PACK, help="The pilot currently supports URS only.")
    parser.add_argument("--date", type=date.fromisoformat, default=date.today(), help="Daily run date, YYYY-MM-DD. Default today.")
    parser.add_argument("--output", type=Path, help="Output folder. Default: output/sharepoint/.")
    args = parser.parse_args(argv)
    load_local_env()
    try:
        client = gemini_client()
        result = export_day(
            Pool(),
            args.date,
            client=client,
            model=os.environ.get("GEMINI_MODEL") or "gemini-2.5-flash",
            folder=args.output,
        )
    except (RuntimeError, SharePointExportError) as exc:
        print(f"SharePoint export failed: {exc}")
        return 1
    print(
        f"{result['date']} {result['pack']}: {result['rows']} row(s); "
        f"{result['enrichments_reused']} cached enrichment(s); "
        f"{'reused workbook' if result['file_reused'] else 'wrote workbook'}: {result['path']}"
    )
    return 0
