"""What the server keeps between page views: the downloads and the pages already calculated.

Streamlit runs app.py again on every interaction. This module is imported once,
so its contents stay for as long as the app is awake. The three sources load
in the background and at the same time. For the status menu it also notes what
every download brought and can test the connections. Nothing here imports Streamlit.
"""
import json
import os
import queue
import sys
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor

OWN = ("store", "strategy", "dashboard")   # the app's own modules


def files():
    """When each of the app's modules was last written."""
    folder = os.path.dirname(os.path.abspath(__file__))
    return tuple(os.stat(os.path.join(folder, f"{name}.py")).st_mtime_ns for name in OWN)


FILES = files()                 # the files this copy was loaded from. app.py compares them with the disk to notice an update
_this = sys.modules[__name__]   # this copy of the module

SOURCES = ("french", "cpi", "etf")
RETRY_AFTER = 120     # seconds a failed source is left alone before the next try
CPI_PATIENCE = 6      # seconds the first page waits for CPI before it goes ahead without it
KEEP = 160            # calculated pages kept in memory, about 230 KB each
PING_PAUSE = 10       # seconds between two connection tests
BLS_PAUSE = 900       # the BLS allows 25 requests a day without a key, so its test is repeated less often

_loaders = ThreadPoolExecutor(max_workers=3, thread_name_prefix="load")
_files = ThreadPoolExecutor(max_workers=2, thread_name_prefix="french")
_checks = ThreadPoolExecutor(max_workers=3, thread_name_prefix="ping")
_lock = threading.Lock()
_jobs = {}            # source -> Future
_began = {}           # source -> time its download started
_failed = {}          # source -> time it failed
_pages = OrderedDict()  # (assumptions, source states) -> JSON of the page
_once = {}            # the notebook table, calculated one time
_ahead = queue.Queue()  # pages to calculate before anyone asks
_worker = None        # the thread that works through them
_queued = set()
_waiting = 0          # page views being answered right now
_settings = {}        # set by app.py: the optional FRED key
_meta = {}            # source -> what its download brought: time, seconds, months, first and last month
_pings = {}           # source -> its last connection test: ok, milliseconds, time
_ping_jobs = []       # the connection tests that are running
_pinged = 0.0         # time the last connection test began


def configure(**settings):
    _settings.update(settings)


# ---------- Downloads ----------
def _load(name):
    import strategy as s   # pandas and the readers are imported here, off the first page view

    began = time.time()
    try:
        if name == "french":
            data = s.load_french(pool=_files)
        else:
            data = s.load_cpi(fred_key=_settings.get("fred_key")) if name == "cpi" else s.load_etfs()
    except Exception as error:
        _failed[name] = time.time()
        _meta[name] = {"at": round(time.time(), 3), "seconds": round(time.time() - began, 2), "error": type(error).__name__}
        raise
    months = data.dropna(how="all").index
    _meta[name] = {"at": round(time.time(), 3), "seconds": round(time.time() - began, 2), "rows": len(months),
                   "first": months[0].strftime("%Y-%m"), "last": months[-1].strftime("%Y-%m")}
    if data.attrs.get("version"):
        _meta[name]["version"] = data.attrs["version"]    # French files: the CRSP database they were built from
    return data


def start():
    """Begin every download that is neither done nor running nor freshly failed. Returns at once."""
    with _lock:
        for name in SOURCES:
            job = _jobs.get(name)
            if job is not None and (not job.done() or job.exception() is None):
                continue
            if time.time() - _failed.get(name, 0) < RETRY_AFTER:
                continue
            _began[name] = time.time()
            _jobs[name] = _loaders.submit(_load, name)


def retry():
    """Forget the failures, so the next start() tries those sources again."""
    _failed.clear()


def status(name):
    """'loading', 'ready' or the name of the error."""
    job = _jobs.get(name)
    if job is None or not job.done():
        return "loading"
    error = job.exception()
    return "ready" if error is None else type(error).__name__


def statuses():
    return {name: status(name) for name in SOURCES}


def note(name):
    """For CPI: the route that delivered it, or which routes failed and how. Otherwise nothing."""
    job = _jobs.get(name)
    if name != "cpi" or job is None or not job.done():
        return None
    error = job.exception()
    return job.result().attrs.get("route") if error is None else str(error)[:240]


def waited(name):
    """Seconds since the download of this source began."""
    return time.time() - _began.get(name, time.time())


def value(name):
    return _jobs[name].result()


# ---------- Status menu ----------
def _ping(name):
    import strategy as s

    route = note("cpi") if name == "cpi" and status("cpi") == "ready" else None
    last = _pings.get(name)
    if route == "BLS API" and last and last["ok"] and time.time() - last["at"] < BLS_PAUSE:
        return                                                     # the last answer stands
    began = time.perf_counter()
    try:
        result = {"ok": True, "code": s.ping(name, route=route, fred_key=_settings.get("fred_key"))}
    except Exception as error:
        result = {"ok": False, "error": type(error).__name__}      # the name only: a message could hold an address
    _pings[name] = {**result, "ms": round((time.perf_counter() - began) * 1000), "at": round(time.time(), 3)}


def pinging():
    return any(not job.done() for job in _ping_jobs)


def ping():
    """Test the connection to the three hosts now, in the background. False when a test ran a moment ago."""
    global _pinged
    with _lock:
        if pinging() or time.time() - _pinged < PING_PAUSE:
            return False
        _pinged = time.time()
        _ping_jobs[:] = [_checks.submit(_ping, name) for name in SOURCES]
    return True


def live():
    """What the status menu shows: every download and its last connection test."""
    sources = {}
    for name in SOURCES:
        state = status(name)
        entry = {"state": state if state in ("loading", "ready") else "failed", **_meta.get(name, {})}
        if name in _pings:
            entry["ping"] = _pings[name]
        sources[name] = entry
    if sources["cpi"]["state"] == "ready":
        sources["cpi"]["route"] = note("cpi")
    return {"sources": sources, "pinging": pinging(), "now": round(time.time(), 3)}


# ---------- Calculated pages ----------
def _key(assumptions):
    return assumptions, status("cpi"), status("etf")


def cached(assumptions):
    return _key(assumptions) in _pages


def _check():
    """The notebook table for the Method page. Calculated once."""
    if "check" not in _once:
        import dashboard as d

        _once["check"] = d.notebook_check(value("french"))
    return _once["check"]


def page(assumptions, extra=None):
    """
    JSON of the page for these assumptions (a JSON string from dashboard.normalise).
    Built from whatever sources are loaded at this moment, then kept.
    """
    key = _key(assumptions)
    with _lock:
        if key in _pages:
            _pages.move_to_end(key)
            return _pages[key]
    import dashboard as d

    _, cpi, etf = key
    began = time.perf_counter()
    doc = d.build(
        value("french"),
        value("cpi") if cpi == "ready" else None,
        json.loads(assumptions),
        value("etf") if etf == "ready" else None,
        None if etf in ("ready", "loading") else etf,
    )
    doc.update(check=_check(), sources={"french": "ready", "cpi": cpi, "etf": etf}, cpiNote=note("cpi"),
               seconds=round(time.perf_counter() - began, 3), **(extra or {}))   # seconds: how long this page took to calculate
    text = json.dumps(doc, allow_nan=False, separators=(",", ":"))
    with _lock:
        _pages[key] = text
        while len(_pages) > KEEP:
            _pages.popitem(last=False)
    return text


def answer(assumptions, extra=None):
    """page() for someone who is waiting. The background work steps aside meanwhile."""
    global _waiting
    _waiting += 1
    try:
        return page(assumptions, extra)
    finally:
        _waiting -= 1


# ---------- Pages calculated ahead ----------
def _work():
    # ends by itself once app.py has loaded a newer copy of this module in its place
    while sys.modules.get(__name__) is _this:
        try:
            assumptions, extra = _ahead.get(timeout=20)
        except queue.Empty:
            continue
        while _waiting > 0:
            time.sleep(0.05)
        try:
            page(assumptions, extra)
        except Exception:
            pass          # a page nobody asked for yet: it is built again when someone does
        time.sleep(0.05)


def prepare(requests, extra=None):
    """Calculate these pages in the background, one after the other."""
    global _worker
    for assumptions in requests:
        if assumptions not in _queued and len(_queued) < 40:
            _queued.add(assumptions)
            _ahead.put((assumptions, extra))
    if requests and (_worker is None or not _worker.is_alive()):
        _worker = threading.Thread(target=_work, name="ahead", daemon=True)
        _worker.start()
