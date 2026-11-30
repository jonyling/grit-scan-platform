"""The daily lane (spec 42): a rolling daily run per pack, fed by the feed register, one GDELT artlist query per standing
condition and active management request, and one Currents query for the same. No model, apart from one embedding per new page.

For each pack and day:
1. Start the run DATE-PACK-daily (kind DAILY). Weekly and monthly code ignores DAILY runs.
2. Read each active feed for the pack, add the week's source-sweep results for its stale and blocked sources, and send the
   pack's daily Currents queries. Every item becomes a signal and a sighting in the run, as a scanned page does.
3. Ask GDELT's artlist for the same conditions and requests, capped, with a timeout. Sphera event messages,
   fetched once for the day, are added to every pack. Sphera's own scores are not read.
4. Embed new pages, then run the same deterministic assessment as a weekly scan: link ladder, keep rule, tier, conditions,
   harm and RED.
5. Queue every kept page for the pack's next weekly or monthly scan, whose rules assess it again for the brief.
6. Draft RED alerts. When mail is configured, send each new draft to the R&A duty team. A named person forwards it.
7. Write the run's kept signals to output/runs/DATE-PACK-daily/DATE-PACK-daily-signals.csv, most important first.
"""

from __future__ import annotations

import csv
import hashlib
import json
import os
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from time import sleep
from typing import Any, Callable, Mapping, Sequence

from grit.daily.feeds import FEEDS, Feed, active, read_feed, swept
from grit.pool import Pool, utc_now

LOOKBACK_DAYS = 2  # a missed day is caught up the next day
CURRENTS_DAILY_MAX = 25
GDELT_DAILY_MAX = 8  # artlist queries per pack; the DOC API answers HTTP 429 when asked too often
GDELT_PAUSE_SECONDS = 5.0
GDELT_RETRY_DELAYS = (5.0, 15.0)
BRAVE_DAILY_MAX = 10
SPHERA_DAILY_MAX = 10
SWEEP_DAYS = int(os.environ.get("SWEEP_DAYS", "28") or 28)  # each stale or blocked source is swept once in this many days
SWEEP_RESULTS = 20


def daily_run_id(day: date, pack: str) -> str:
    return f"{day.isoformat()}-{pack}-daily"


def daily_packs(packs: Sequence[str] | None = None) -> list[str]:
    """Every governed pack with a scan plan gets a daily run."""
    from grit.copilot.scope import pack_labels

    found = sorted(pack_labels())
    return [pack for pack in found if not packs or pack in packs]


def due_sweeps(pool: Pool, day: date, feeds: Sequence[Feed] | None = None) -> list[Feed]:
    """Stale and blocked sources not swept in the last SWEEP_DAYS. A failed sweep is tried again the next day."""
    due = []
    for feed in feeds if feeds is not None else swept():
        row = pool.one("SELECT MAX(day) AS last FROM source_sweeps WHERE feed_id = ? AND status != 'FAILED'", (feed.feed_id,))
        last = (row or {}).get("last")
        if last is None or (day - date.fromisoformat(last)).days >= SWEEP_DAYS:
            due.append(feed)
    return due


def sweep_sources(pool: Pool, day: date, *, feeds: Sequence[Feed] | None = None, getter: Callable[..., Any] | None = None, usage_path: Any = None,
                  log: Callable[[str], None] = print) -> dict[str, list[dict[str, Any]]]:
    """The weekly source sweep: one Brave News query restricted to each due source's site, for the last week. Returns
    feed id -> pages from that site. Skipped without a Brave key, and when Brave is within 10% of its monthly limit."""
    from types import SimpleNamespace
    from urllib.parse import urlparse

    from grit.acquisition.brave import BraveFetchError
    from grit.acquisition.brave_plan import canonical_url, collect_plan
    from grit.copilot.web import brave_near_limit

    due = due_sweeps(pool, day, feeds)
    if not due:
        return {}
    if getter is None and not os.environ.get("BRAVE_SEARCH_API_KEY", "").strip():
        log("  Source sweep skipped: BRAVE_SEARCH_API_KEY is not set.")
        return {}
    if getter is None and brave_near_limit(usage_path):
        log("  Source sweep skipped: Brave is within 10% of its monthly limit.")
        return {}
    answered: dict[str, list[dict[str, Any]]] = {}
    specs = [SimpleNamespace(query_id=f"sweep-{feed.feed_id}", query=feed.sweep, exact=False) for feed in due]
    try:
        collect_plan(specs, fetched_at=utc_now(), freshness="pw", count=SWEEP_RESULTS, getter=getter,
                     on_search=lambda entry: answered.__setitem__(entry["query_id"], entry["results"]), **({"usage_path": usage_path} if usage_path else {}))
    except BraveFetchError as exc:
        log(f"  Source sweep stopped: {exc}")
    out: dict[str, list[dict[str, Any]]] = {}
    for feed in due:
        results = answered.get(f"sweep-{feed.feed_id}")
        site = feed.sweep.split()[0].removeprefix("site:")
        pages = [
            {"url": canonical_url(item["url"]), "title": item["title"], "text": item.get("text") or "", "publisher": item.get("publisher"), "published_at": item.get("published_at")}
            for item in results or [] if item.get("url") and item.get("title") and (urlparse(item["url"]).netloc.lower() == site or urlparse(item["url"]).netloc.lower().endswith(f".{site}"))
        ]
        status = "FAILED" if results is None else "OK" if pages else "EMPTY"
        pool.upsert("source_sweeps", {"feed_id": feed.feed_id, "day": day.isoformat(), "query": feed.sweep, "results": len(pages), "status": status}, ["feed_id", "day"])
        if pages:
            out[feed.feed_id] = pages
        log(f"  sweep {feed.feed_id:18} {len(pages):>3} pages" + ("  (not answered; tried again tomorrow)" if status == "FAILED" else ""))
    return out


def currents_specs(pool: Pool, run: Any) -> list[Any]:
    """One query per standing condition/theme and active management request, from the pack's own scan plan."""
    from grit.pipeline.reader_scan import plan, target_of

    chosen, seen = [], set()
    for spec in plan(pool, run):
        if spec.lane not in {"CONDITION", "THEME", "REQUEST"}:
            continue
        target = target_of(spec) or spec.query_id
        if (spec.lane, target) in seen:
            continue
        seen.add((spec.lane, target))
        chosen.append(spec)
    return chosen


@dataclass
class DailyResult:
    pack: str
    run_id: str
    feeds: dict[str, Any] = field(default_factory=dict)
    currents: dict[str, Any] = field(default_factory=dict)
    signals: int = 0
    new_signals: int = 0
    kept: int = 0
    queued: int = 0
    red_drafts: int = 0
    csv: str | None = None
    gdelt: dict[str, Any] = field(default_factory=dict)
    brave: dict[str, Any] = field(default_factory=dict)
    sphera: dict[str, Any] = field(default_factory=dict)
    red_mail: dict[str, Any] = field(default_factory=dict)

    def as_record(self) -> dict[str, Any]:
        return dict(self.__dict__)


def _add(pool: Pool, run_id: str, item: dict[str, Any], *, lane: str, query_id: str, query: str, sighting_lane: str, target_id: str | None, rank: int | None, result: DailyResult) -> None:
    before = pool.one("SELECT 1 FROM signals WHERE url = ?", (item["url"],))
    content = hashlib.sha256(f"{item['title']}\n{item.get('text') or ''}".encode("utf-8")).hexdigest()
    signal_id = pool.add_signal(url=item["url"], title=item["title"], text=item.get("text") or "", publisher=item.get("publisher"), published_at=item.get("published_at"), lane=lane, content_hash=content)
    pool.add_sighting(signal_id, run_id, query_id=query_id, query=query, lane=sighting_lane, target_id=target_id, rank=rank)
    result.signals += 1
    result.new_signals += 0 if before else 1


def run_daily(
    pool: Pool, pack: str, day: date, *, feeds: Sequence[Feed] | None = None, feed_getter: Callable[[str], bytes] | None = None,
    currents_getter: Callable[..., Any] | None = None, use_currents: bool = True, lookback_days: int = LOOKBACK_DAYS, embedder: Any | None = None,
    score_harm_fn: Callable[..., dict[str, Any]] | None = None, profiles: Sequence[Any] | None = None, log: Callable[[str], None] = print,
    swept_pages: Mapping[str, Sequence[dict[str, Any]]] | None = None, use_gdelt: bool = False, gdelt_getter: Callable[..., Any] | None = None,
    gdelt_pause: float = GDELT_PAUSE_SECONDS, gdelt_retry_delays: Sequence[float] = GDELT_RETRY_DELAYS,
    send_mail: bool = False, sphera_pages: Sequence[Mapping[str, Any]] | None = None,
    brave_getter: Callable[..., Any] | None = None, use_brave: bool = True, brave_usage_path: Any = None,
    sphera_stopped: str | None = None,
) -> DailyResult:
    """swept_pages: the source sweep's results, feed id -> pages, shared by every pack the source serves."""
    from grit.pipeline import reader_scan
    from grit.pipeline.reader_scan import ReaderRun, target_of

    run = ReaderRun(daily_run_id(day, pack), day, pack)
    if pool.run(run.run_id) is None:
        pool.start_run(run.run_id, run_date=day.isoformat(), pack=pack, kind="DAILY", config={"lane": "daily"})
    run.folder.mkdir(parents=True, exist_ok=True)
    result = DailyResult(pack, run.run_id)
    since = datetime.combine(day - timedelta(days=lookback_days), time.min, tzinfo=timezone.utc)
    for feed in feeds if feeds is not None else active([pack]):
        if pack not in feed.packs:
            continue
        try:
            items = read_feed(feed, since=since, getter=feed_getter)
        except Exception as exc:  # a feed that fails today is reported, and the others still run
            result.feeds[feed.feed_id] = f"failed: {str(exc)[:80] or type(exc).__name__}"
            log(f"  {pack:7} feed {feed.feed_id:18} failed: {exc}")
            continue
        for rank, item in enumerate(items, start=1):
            _add(pool, run.run_id, item, lane="FEED", query_id=f"feed-{feed.feed_id}", query=feed.name, sighting_lane="FEED", target_id=None, rank=rank, result=result)
        result.feeds[feed.feed_id] = len(items)
        log(f"  {pack:7} feed {feed.feed_id:18} {len(items):>3} items")
    have_currents = currents_getter is not None or bool(os.environ.get("CURRENTS_API_KEY", "").strip())
    if use_currents and have_currents:
        from grit.acquisition.currents import CurrentsFetchError, collect_currents

        answered = {row["query_id"] for row in pool.rows("SELECT DISTINCT query_id FROM sightings WHERE run_id = ?", (run.run_id,))}
        answered |= {
            row["query_id"]
            for row in pool.rows(
                "SELECT DISTINCT query_id FROM searches WHERE run_id = ? AND engine = 'CURRENTS'",
                (run.run_id,),
            )
        }
        for feed in [item for item in FEEDS if item.currents and pack in item.packs and f"source-{item.feed_id}" not in answered]:
            try:
                candidates = collect_currents(feed.currents, fetched_at=utc_now(), max_records=20, getter=currents_getter)
            except (CurrentsFetchError, ValueError) as exc:
                log(f"  {pack:7} source {feed.feed_id:16} Currents failed: {exc}")
                continue
            for rank, candidate in enumerate(candidates, start=1):
                if candidate.url and candidate.title:
                    item = {"url": candidate.url, "title": candidate.title, "text": candidate.text, "publisher": candidate.publisher, "published_at": candidate.published_at}
                    _add(pool, run.run_id, item, lane="CURRENTS", query_id=f"source-{feed.feed_id}", query=feed.currents, sighting_lane="SOURCE", target_id=None, rank=rank, result=result)
            pool.record_search(
                run.run_id,
                query_id=f"source-{feed.feed_id}",
                engine="CURRENTS",
                query=feed.currents,
                lane="SOURCE",
                target_id=None,
                canonical_lob=None,
                results=len(candidates),
                fetched_at=utc_now(),
            )
            result.feeds[f"currents:{feed.feed_id}"] = len(candidates)
            log(f"  {pack:7} source {feed.feed_id:16} {len(candidates):>3} news items (Currents)")
    by_id = {feed.feed_id: feed for feed in FEEDS}
    for feed_id, pages in (swept_pages or {}).items():
        feed = by_id.get(feed_id)
        if feed is None or pack not in feed.packs:
            continue
        for rank, item in enumerate(pages, start=1):
            _add(pool, run.run_id, dict(item), lane="BRAVE", query_id=f"sweep-{feed_id}", query=feed.sweep or feed.name, sighting_lane="SWEEP", target_id=None, rank=rank, result=result)
        result.feeds[f"sweep:{feed_id}"] = len(pages)
    have_currents = currents_getter is not None or bool(os.environ.get("CURRENTS_API_KEY", "").strip())
    if use_currents and have_currents:
        from grit.acquisition.currents import CurrentsFetchError, collect_currents

        cap = int(os.environ.get("CURRENTS_DAILY_MAX", CURRENTS_DAILY_MAX) or CURRENTS_DAILY_MAX)
        plan = currents_specs(pool, run)
        plan_ids = {spec.query_id for spec in plan}
        answered = {row["query_id"] for row in pool.rows("SELECT DISTINCT query_id FROM sightings WHERE run_id = ?", (run.run_id,))}
        answered |= {
            row["query_id"]
            for row in pool.rows(
                "SELECT DISTINCT query_id FROM searches WHERE run_id = ? AND engine = 'CURRENTS'",
                (run.run_id,),
            )
        }
        remaining = max(0, cap - sum(query_id in plan_ids for query_id in answered))
        specs = [spec for spec in plan if spec.query_id not in answered][:remaining]
        sent = 0
        for spec in specs:
            try:
                candidates = collect_currents(spec.query, fetched_at=utc_now(), max_records=20, getter=currents_getter)
            except (CurrentsFetchError, ValueError) as exc:
                log(f"  {pack:7} Currents stopped: {exc}")
                result.currents["stopped"] = str(exc)[:80]
                break
            sent += 1
            pool.record_search(
                run.run_id,
                query_id=spec.query_id,
                engine="CURRENTS",
                query=spec.query,
                lane=spec.lane,
                target_id=target_of(spec),
                canonical_lob=getattr(spec, "canonical_lob", None),
                results=len(candidates),
                fetched_at=utc_now(),
            )
            for rank, candidate in enumerate(candidates, start=1):
                if candidate.url and candidate.title:
                    item = {"url": candidate.url, "title": candidate.title, "text": candidate.text, "publisher": candidate.publisher, "published_at": candidate.published_at}
                    _add(pool, run.run_id, item, lane="CURRENTS", query_id=spec.query_id, query=spec.query, sighting_lane=spec.lane, target_id=target_of(spec), rank=rank, result=result)
        result.currents.update({"sent": sent, "queries": len(specs)})
        log(f"  {pack:7} Currents {sent} queries")
    elif use_currents:
        result.currents["skipped"] = "CURRENTS_API_KEY is not set."
    if use_brave:
        _brave(pool, run, result, getter=brave_getter, usage_path=brave_usage_path, log=log)
    if use_gdelt:
        _gdelt(
            pool,
            run,
            result,
            lookback_days=lookback_days,
            getter=gdelt_getter,
            pause=gdelt_pause,
            retry_delays=gdelt_retry_delays,
            log=log,
        )
    if sphera_pages is not None or sphera_stopped:
        sphera_cap = int(os.environ.get("SPHERA_DAILY_MAX", SPHERA_DAILY_MAX) or SPHERA_DAILY_MAX)
        chosen_sphera = list(sphera_pages or [])[:sphera_cap]
        for rank, item in enumerate(chosen_sphera, start=1):
            if item.get("url") and item.get("title"):
                _add(pool, run.run_id, dict(item), lane="SPHERA", query_id="sphera-events", query="Sphera event messages", sighting_lane="SPHERA", target_id=None, rank=rank, result=result)
        result.sphera = {"messages": len(chosen_sphera), "stopped": sphera_stopped}
        if sphera_stopped:
            log(f"  {pack:7} Sphera stopped: {sphera_stopped}")
        else:
            log(f"  {pack:7} Sphera {result.sphera['messages']} event messages")
    reader_scan.embed(pool, run, embedder=embedder)
    options = {"score_harm_fn": score_harm_fn} if score_harm_fn is not None else {}
    assessed = reader_scan.assess(pool, run, window_days=lookback_days + 1, **options)
    pool.finish_run(run.run_id)
    result.kept = int(assessed.get("kept") or 0)
    result.queued = queue_kept(pool, run.run_id, pack)
    result.csv = str(write_signals_csv(pool, run.run_id, run.folder))
    if profiles is not None:
        ontology = reader_scan._load_pack(pack)
        if ontology.report_kind == "wsh-digest":
            from grit.wsh.alerts import draft_wsh_alerts

            result.red_drafts = len(draft_wsh_alerts(pool, run.run_id, ontology, list(profiles), run.folder / "alerts"))
        else:
            from grit.report.red import draft_red_alerts

            result.red_drafts = len(draft_red_alerts(pool, run.run_id, pack, list(profiles), run.folder / "alerts"))
            if send_mail:
                from grit.report.red_mail import send_daily_red_alerts

                result.red_mail = send_daily_red_alerts(pool, run.run_id)
                log(f"  {pack:7} RED mail {result.red_mail.get('status')} ({result.red_mail.get('sent', 0)} sent)")
    pool.log(actor_type="FUNCTION", actor="DailyLane", status="SUCCEEDED", run_id=run.run_id, detail=result.as_record())
    return result


def _brave(
    pool: Pool,
    run: Any,
    result: DailyResult,
    *,
    getter: Callable[..., Any] | None,
    usage_path: Any,
    log: Callable[[str], None],
) -> None:
    """Send up to ten plan-driven Brave News queries for this pack and retain each page for deterministic assessment."""
    from types import SimpleNamespace

    from grit.acquisition.brave import BraveFetchError
    from grit.acquisition.brave_plan import collect_plan
    from grit.copilot.web import brave_near_limit
    from grit.pipeline.reader_scan import target_of

    cap = int(os.environ.get("BRAVE_DAILY_MAX", BRAVE_DAILY_MAX) or BRAVE_DAILY_MAX)
    if getter is None and not os.environ.get("BRAVE_SEARCH_API_KEY", "").strip():
        result.brave = {"sent": 0, "queries": 0, "pages": 0, "stopped": "NO_KEY"}
        log(f"  {run.pack:7} Brave skipped: BRAVE_SEARCH_API_KEY is not set.")
        return
    if getter is None and brave_near_limit():
        result.brave = {"sent": 0, "queries": 0, "pages": 0, "stopped": "NEAR_MONTHLY_LIMIT"}
        log(f"  {run.pack:7} Brave skipped: within 10% of the monthly limit.")
        return
    answered = {row["query_id"] for row in pool.rows("SELECT DISTINCT query_id FROM sightings WHERE run_id = ?", (run.run_id,))}
    searched = {row["query_id"] for row in pool.rows("SELECT DISTINCT query_id FROM searches WHERE run_id = ? AND engine = 'BRAVE'", (run.run_id,))}
    answered |= searched
    remaining = max(0, cap - sum(query_id.startswith("brave-") for query_id in searched))
    specs = [
        spec for spec in currents_specs(pool, run)
        if f"brave-{spec.query_id}" not in answered
    ][:remaining]
    if not specs:
        result.brave = {"sent": 0, "queries": 0, "pages": 0, "stopped": None}
        log(f"  {run.pack:7} Brave daily cap already used ({cap} queries).")
        return
    sent = pages = 0
    stopped = None
    for spec in specs:
        entries: list[dict[str, Any]] = []
        try:
            brave_spec = SimpleNamespace(
                query_id=f"brave-{spec.query_id}",
                query=spec.query,
                exact=bool(getattr(spec, "exact", False)),
            )
            options = {"usage_path": usage_path} if usage_path else {}
            brave_run = collect_plan(
                [brave_spec],
                fetched_at=utc_now(),
                freshness="pd",
                count=20,
                country="ALL",
                getter=getter,
                on_search=entries.append,
                sleep=lambda _seconds: None,
                **options,
            )
        except (BraveFetchError, ValueError) as exc:
            stopped = str(exc)[:120]
            log(f"  {run.pack:7} Brave stopped: {stopped}")
            break
        if brave_run.stopped:
            stopped = brave_run.stopped
            log(f"  {run.pack:7} Brave stopped: {stopped}")
            break
        sent += 1
        for entry in entries:
            pool.record_search(
                run.run_id,
                query_id=brave_spec.query_id,
                engine="BRAVE",
                query=spec.query,
                lane=spec.lane,
                target_id=target_of(spec),
                canonical_lob=getattr(spec, "canonical_lob", None),
                results=len(entry.get("results") or []),
                fetched_at=entry["fetched_at"],
            )
            for rank, candidate in enumerate(entry.get("results") or [], start=1):
                if not candidate.get("url") or not candidate.get("title"):
                    continue
                item = {
                    "url": candidate["url"],
                    "title": candidate["title"],
                    "text": candidate.get("text") or "",
                    "publisher": candidate.get("publisher"),
                    "published_at": candidate.get("published_at"),
                }
                _add(
                    pool,
                    run.run_id,
                    item,
                    lane="BRAVE",
                    query_id=f"brave-{spec.query_id}",
                    query=spec.query,
                    sighting_lane=spec.lane,
                    target_id=target_of(spec),
                    rank=rank,
                    result=result,
                )
                pages += 1
    result.brave = {"sent": sent, "queries": len(specs), "pages": pages, "stopped": stopped}
    log(f"  {run.pack:7} Brave {sent} queries, {pages} pages")


def _gdelt(
    pool: Pool,
    run: Any,
    result: DailyResult,
    *,
    lookback_days: int,
    getter: Callable[..., Any] | None,
    pause: float,
    retry_delays: Sequence[float],
    log: Callable[[str], None],
) -> None:
    """One artlist query per standing condition and active request. GDELT's seen time is the page date, so the keep rule
    can drop a page from after the run date or from outside the window. A transport failure stops the lane; a bad query does not."""
    from grit.acquisition.gdelt import GdeltFetchError, collect_wild_scan
    from grit.pipeline.reader_scan import target_of

    cap = int(os.environ.get("GDELT_DAILY_MAX", GDELT_DAILY_MAX) or GDELT_DAILY_MAX)
    answered = {row["query_id"] for row in pool.rows("SELECT DISTINCT query_id FROM sightings WHERE run_id = ?", (run.run_id,))}
    specs = [spec for spec in currents_specs(pool, run) if f"gdelt-{spec.query_id}" not in answered][:cap]
    sent = pages = skipped = 0
    timespan = f"{max(1, lookback_days)}d"
    stopped = None
    for index, spec in enumerate(specs):
        if index and pause:
            sleep(pause)
        attempts = 0
        try:
            while True:
                try:
                    candidates = collect_wild_scan(spec.query, fetched_at=utc_now(), timespan=timespan, max_records=15, getter=getter, pause_seconds=0)
                    break
                except GdeltFetchError as exc:
                    text = str(exc)
                    if "HTTP 429" not in text or attempts >= len(retry_delays):
                        raise
                    delay = retry_delays[attempts]
                    attempts += 1
                    log(f"  {run.pack:7} GDELT rate-limited; retry {attempts}/{len(retry_delays)} in {delay:g}s")
                    sleep(delay)
        except ValueError as exc:
            skipped += 1
            log(f"  {run.pack:7} GDELT skipped a query: {exc}")
            continue
        except GdeltFetchError as exc:
            text = str(exc)
            if text.startswith("GDELT request failed") or "HTTP 429" in text or "HTTP 5" in text:
                stopped = text[:80]
                log(f"  {run.pack:7} GDELT stopped: {stopped}")
                break
            skipped += 1
            log(f"  {run.pack:7} GDELT skipped a query: {text[:80]}")
            continue
        sent += 1
        for rank, candidate in enumerate(candidates, start=1):
            if not candidate.url or not candidate.title:
                continue
            # seendate is when GDELT saw the page. The artlist has no publication date, and the keep rule needs one.
            item = {"url": candidate.url, "title": candidate.title, "text": candidate.text, "publisher": candidate.publisher, "published_at": candidate.seen_at}
            _add(pool, run.run_id, item, lane="GDELT", query_id=f"gdelt-{spec.query_id}", query=spec.query, sighting_lane=spec.lane, target_id=target_of(spec), rank=rank, result=result)
            pages += 1
    result.gdelt = {"sent": sent, "queries": len(specs), "pages": pages, "skipped": skipped, "stopped": stopped}
    if stopped is None:
        log(f"  {run.pack:7} GDELT {sent} queries, {pages} pages")


CSV_COLUMNS = ("Published (UTC)", "Tier", "RED", "Risk level", "Trend", "Harm", "Link to STE", "Independent publishers", "Title", "Publisher",
               "Found by", "Why kept", "URL")


def write_signals_csv(pool: Pool, run_id: str, folder: Any) -> Any:
    """The run's kept signals, one row each, in the brief's order: tier, RED first, newest first. UTF-8 with a byte-order
    mark, so Excel shows Chinese titles correctly."""
    from pathlib import Path

    path = Path(folder) / f"{run_id}-signals.csv"
    path.parent.mkdir(parents=True, exist_ok=True)
    found = {row["signal_id"]: row["query"] for row in pool.rows(
        "SELECT signal_id, MIN(query) AS query FROM sightings WHERE run_id = ? GROUP BY signal_id", (run_id,))}
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        out = csv.writer(handle)
        out.writerow(CSV_COLUMNS)
        for row in pool.assessments(run_id, kept_only=True):
            priority = row.get("priority_json")
            priority = json.loads(priority) if isinstance(priority, str) and priority else priority or {}
            reasons = priority.get("reasons") if isinstance(priority, dict) else None
            why = "; ".join(str(reason) for reason in reasons) if isinstance(reasons, list) and reasons else row.get("relevance_basis") or ""
            out.writerow([
                (row.get("published_at") or "")[:16].replace("T", " "), row.get("tier") or "", "RED" if row.get("red") else "",
                row.get("risk_level") or "", row.get("trend") or "", row.get("harm_verdict") or "", row.get("rung") or "",
                "" if row.get("corroboration") is None else row["corroboration"], row.get("title") or "", row.get("publisher") or "",
                found.get(row["signal_id"], ""), why, row.get("url") or "",
            ])
    return path


def queue_kept(pool: Pool, run_id: str, pack: str) -> int:
    """Queue this run's kept pages and withdraw pending daily candidates that the latest assessment dropped."""
    from grit.copilot.web import DAILY_LANE

    kept_ids = {row["signal_id"] for row in pool.assessments(run_id, kept_only=True)}
    current_ids = {row["signal_id"] for row in pool.signals_for_run(run_id)}
    withdrawn_ids = sorted(current_ids - kept_ids)
    if withdrawn_ids:
        marks = ",".join("?" for _ in withdrawn_ids)
        with pool.transaction() as conn:
            conn.execute(
                f"UPDATE pool_additions SET status = 'WITHDRAWN' WHERE pack = ? AND added_by = ? "
                f"AND status = 'PENDING' AND signal_id IN ({marks})",
                (pack, DAILY_LANE, *withdrawn_ids),
            )
    with pool.transaction() as conn:
        conn.execute(
            """WITH latest AS (
                   SELECT a.signal_id, a.decision,
                          ROW_NUMBER() OVER (PARTITION BY a.signal_id ORDER BY r.run_date DESC, a.assessed_at DESC) AS rn
                   FROM assessments a JOIN runs r ON r.run_id = a.run_id
                   WHERE a.pack = ? AND r.kind = 'DAILY'
               )
               UPDATE pool_additions
                  SET status = 'WITHDRAWN'
                WHERE pack = ? AND added_by = ? AND status = 'PENDING'
                  AND signal_id IN (SELECT signal_id FROM latest WHERE rn = 1 AND decision = 'DROP')""",
            (pack, pack, DAILY_LANE),
        )
    queued = 0
    for signal_id in kept_ids:
        existing = pool.one("SELECT status FROM pool_additions WHERE signal_id = ? AND pack = ?", (signal_id, pack))
        if existing and existing["status"] == "WITHDRAWN":
            with pool.transaction() as conn:
                conn.execute(
                    "UPDATE pool_additions SET status = 'PENDING', run_id = NULL WHERE signal_id = ? AND pack = ?",
                    (signal_id, pack),
                )
            queued += 1
            continue
        if existing:
            continue
        pool.insert("pool_additions", {"signal_id": signal_id, "pack": pack, "added_by": DAILY_LANE, "added_at": utc_now(), "status": "PENDING", "run_id": None})
        queued += 1
    return queued
