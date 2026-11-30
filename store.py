"""What the server keeps between page views: the downloads and the pages already calculated.

Streamlit runs app.py again on every interaction. This module is imported once,
so its contents stay for as long as the app is awake. The three sources load
in the background and at the same time. Nothing here imports Streamlit.
"""
import json
import queue
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor

SOURCES = ("french", "cpi", "etf")
RETRY_AFTER = 120     # seconds a failed source is left alone before the next try
CPI_PATIENCE = 6      # seconds the first page waits for CPI before it goes ahead without it
KEEP = 160            # calculated pages kept in memory, about 230 KB each

_loaders = ThreadPoolExecutor(max_workers=3, thread_name_prefix="load")
_files = ThreadPoolExecutor(max_workers=2, thread_name_prefix="french")
_lock = threading.Lock()
_jobs = {}            # source -> Future
_began = {}           # source -> time its download started
_failed = {}          # source -> time it failed
_pages = OrderedDict()  # (assumptions, source states) -> JSON of the page
_once = {}            # the notebook table, calculated one time
_ahead = queue.Queue()  # pages to calculate before anyone asks
_queued = set()
_waiting = 0          # page views being answered right now
_settings = {}        # set by app.py: the optional FRED key


def configure(**settings):
    _settings.update(settings)


# ---------- Downloads ----------
def _load(name):
    import strategy as s   # pandas and the readers are imported here, off the first page view

    try:
        if name == "french":
            return s.load_french(pool=_files)
        return s.load_cpi(fred_key=_settings.get("fred_key")) if name == "cpi" else s.load_etfs()
    except Exception:
        _failed[name] = time.time()
        raise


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
    doc = d.build(
        value("french"),
        value("cpi") if cpi == "ready" else None,
        json.loads(assumptions),
        value("etf") if etf == "ready" else None,
        None if etf in ("ready", "loading") else etf,
    )
    doc.update(check=_check(), sources={"french": "ready", "cpi": cpi, "etf": etf}, cpiNote=note("cpi"), **(extra or {}))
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
    while True:
        assumptions, extra = _ahead.get()
        while _waiting > 0:
            time.sleep(0.05)
        try:
            page(assumptions, extra)
        except Exception:
            pass          # a page nobody asked for yet: it is built again when someone does
        time.sleep(0.05)


def prepare(requests, extra=None):
    """Calculate these pages in the background, one after the other."""
    for assumptions in requests:
        if assumptions not in _queued and len(_queued) < 40:
            _queued.add(assumptions)
            _ahead.put((assumptions, extra))
    if requests and not any(t.name == "ahead" for t in threading.enumerate()):
        threading.Thread(target=_work, name="ahead", daemon=True).start()
