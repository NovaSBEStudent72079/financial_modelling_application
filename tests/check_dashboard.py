"""Checks the dashboard's numbers against strategy.py on synthetic data, then runs app.py once.

No network needed: tests/fakes.py serves data in the formats of the real sources.

Usage:  python tests/check_dashboard.py
"""
import itertools
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "tests")]

import fakes  # noqa: E402

fakes.install()

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

import dashboard as d  # noqa: E402
import strategy as s  # noqa: E402

data_all, cpi, etf = s.load_french(), s.load_cpi(), s.load_etfs()
SHORT = {v: k for k, v in d.MEASURES.items()}
worst = 0.0


def same(table, frame, columns):
    """A table from the document equals the DataFrame from strategy.py (to the 6 digits that are sent)."""
    global worst
    for key, row in table.items():
        for col, name in columns.items():
            want, got = frame.loc[SHORT[key], name], row[col]
            if pd.isna(want):
                assert got is None, (key, col, got)
                continue
            worst = max(worst, abs(want - got))
            assert abs(want - got) < 1e-6, (key, col, want, got)


FOUR = {"portfolio": "Portfolio", "energy": "Energy", "food": "Food", "mkt": "Market"}
settings = itertools.product([(1960, 2026), (1970, 2010), (1990, 2026)], "MQA", [None, 0, 37, 100], [0, 10, 50])
count = 0
for years, freq, weight, tc in settings:
    ask = {"years": list(years), "split": 1994, "freq": freq, "calibrated": weight is None, "weight": weight, "tc": tc, "threshold": 5.0}
    doc = d.build(data_all, cpi, ask, etf)
    json.dumps(doc, allow_nan=False)
    a = doc["assumptions"]
    data = data_all.loc[f"{a['years'][0]}-01-01":f"{a['years'][1]}-12-31"]
    split = f"{a['split']}-12-31"

    # the weight is the notebook rule's weight
    w_rule, _, _, feasible = s.calibrate_weight(data, split, freq)
    assert a["weightCal"] == round(w_rule * 100) and a["feasible"] == feasible, (ask, a)
    w = a["weight"] / 100
    assert w == (w_rule if weight is None else weight / 100)

    # performance tables, gross and net, for the full sample and both parts
    bt, results = s.run_backtest(data, w, freq, tc / 1e4)
    ins, oos = s.split_sample(data, split)
    for basis, frame in (("gross", results), ("net", results.assign(portfolio=bt["net"]))):
        for part, rows in (("full", frame), ("ins", frame.loc[ins.index]), ("oos", frame.loc[oos.index])):
            same(doc[basis]["perf"][part], s.performance_table(rows), FOUR)
        # growth curve and drawdown
        curve = s.cumulative(frame["portfolio"])
        assert np.allclose(doc[basis]["growth"], curve.to_numpy(), atol=1e-5 * curve.max())
        lows = [v for v in doc[basis]["dd"]["full"]["portfolio"] if v is not None]
        assert abs(min(lows) - doc[basis]["perf"]["full"]["mdd"]["portfolio"]) < 1e-6
    same(doc["costs"]["table"], s.cost_table(bt, data), {"gross": "Gross", "net": "Net of costs"})
    assert abs(doc["costs"]["turnover"] - s.average_turnover(bt)) < 1e-6

    # the return split adds up
    att = doc["attribution"]
    assert abs(att["energy"] + att["food"] + att["drift"] - att["gross"]) < 5e-6
    assert abs(att["gross"] + att["costs"] - att["net"]) < 5e-6

    # inflation regimes and episodes
    _, high = s.inflation_regime(cpi, data.index, 0.05)
    regimes = s.regime_table(results, high)
    for who in FOUR:
        for key, name in (("high", "High inflation"), ("low", "Low inflation")):
            got = doc["gross"]["inflation"]["regimes"][who][key]
            assert (got is None and name not in regimes) or abs(got - regimes.loc[who, name]) < 1e-6
    episodes = s.episode_table(results)
    for e in doc["gross"]["inflation"]["episodes"]:
        assert abs(e["portfolio"] - episodes.loc["portfolio", e["label"]]) < 1e-6

    # ETF check
    if "error" not in doc["etf"]:
        _, impl, _ = s.etf_comparison(data, etf, w, freq, tc / 1e4)
        same(doc["etf"]["perf"], impl, {"french": "Portfolio (French data)", "etf": "Portfolio (ETFs)", "mkt": "Market"})
    count += 1

print(f"{count} settings: document equals strategy.py (largest difference {worst:.1e})")

# Odd requests are pulled back into range instead of failing.
for ask in ({"years": [2025, 1900], "split": 1800}, {"freq": "X", "tc": 999, "threshold": -3}, {"calibrated": False, "weight": None}, None):
    doc = d.build(data_all, cpi, ask, etf)
    a = doc["assumptions"]
    assert a["years"][1] - a["years"][0] >= 2 * d.MIN_YEARS and a["years"][0] + d.MIN_YEARS - 1 <= a["split"] <= a["years"][1] - d.MIN_YEARS
    assert a["freq"] in d.FREQS and 0 <= a["tc"] <= 50 and 2 <= a["threshold"] <= 10
assert d.build(data_all, None, None)["gross"]["inflation"] is None
print("out-of-range requests and missing CPI handled")

# CPI: when FRED does not answer the way the notebook asks, the other routes deliver the same series.
import requests  # noqa: E402

truth = s.load_cpi()
assert truth.attrs["route"] == "FRED"
raw = s._cpi_reader("1959-01-01", s.END)


class Reply:
    def __init__(self, body):
        self.body = body

    def raise_for_status(self):
        pass

    def json(self):
        return self.body


def fred_api(url, params=None, timeout=None):
    rows = raw.loc[params["observation_start"]:params["observation_end"]]
    return Reply({"observations": [{"date": day.strftime("%Y-%m-%d"), "value": f"{v:.3f}"} for day, v in rows.items()]})


def bls_api(url, json=None, timeout=None):
    rows = raw.loc[f"{json['startyear']}-01-01":f"{json['endyear']}-12-31"]
    data = [{"year": str(day.year), "period": f"M{day.month:02d}", "value": f"{v:.3f}"} for day, v in rows.items()]
    return Reply({"status": "REQUEST_SUCCEEDED", "Results": {"series": [{"data": data[::-1]}]}})


def closed(*args, **kwargs):
    raise requests.ConnectionError("https://example.org/?api_key=SECRET")


keep = s._cpi_reader, requests.get, requests.post
s._cpi_reader, requests.get, requests.post = closed, fred_api, bls_api
for key, route in (("KEY", "FRED API"), (None, "BLS API")):
    other = s.load_cpi(fred_key=key)
    assert other.attrs["route"] == route and other.index.equals(truth.index) and (other - truth).abs().max() < 1e-9
    assert s.inflation_regime(other, data_all.index)[1].equals(s.inflation_regime(truth, data_all.index)[1])
requests.get = requests.post = closed
try:
    s.load_cpi(fred_key="KEY")
    raise AssertionError("should have failed")
except ConnectionError as error:
    assert "SECRET" not in str(error) and "http" not in str(error), error     # the message names routes, never addresses or keys
s._cpi_reader, requests.get, requests.post = keep
print("CPI fallback routes return the same series")

# store.py: downloads in the background, pages kept, a failed source left alone for a while.
import time  # noqa: E402

import store  # noqa: E402

store.start()
assert all(store._jobs[name].result() is not None for name in store.SOURCES) and set(store.statuses().values()) == {"ready"}
request = json.dumps(d.normalise({"freq": "M"}), sort_keys=True)
assert not store.cached(request)
first = store.answer(request, {"github": "x"})
began = time.perf_counter()
assert store.answer(request) is first and time.perf_counter() - began < 0.01 and store.cached(request)
page = json.loads(first)
assert page["assumptions"]["freq"] == "M" and page["sources"] == {"french": "ready", "cpi": "ready", "etf": "ready"} and page["cpiNote"] == "FRED"
assert page["etf"]["perf"]["ret"]["etf"] is not None and page["check"]["weight"] == round(s.calibrate_weight(data_all, s.SPLIT, s.REBAL_FREQ)[0] * 100)

real = s.load_etfs
s.load_etfs = closed
store._jobs.pop("etf")
store.start()
store._jobs["etf"].exception()
failed = store._jobs["etf"]
assert store.status("etf") == "ConnectionError"
store.start()
assert store._jobs["etf"] is failed                        # left alone for RETRY_AFTER seconds
assert json.loads(store.page(request))["etf"] == {"error": "ConnectionError"}
assert store.live()["sources"]["etf"]["state"] == "failed" and store.live()["sources"]["etf"]["error"] == "ConnectionError"
s.load_etfs = real
store.retry()
store.start()
assert store._jobs["etf"] is not failed and store._jobs["etf"].result() is not None and store.status("etf") == "ready"
store.prepare([json.dumps(d.normalise({"tc": 35}), sort_keys=True)])
for _ in range(100):
    if store.cached(json.dumps(d.normalise({"tc": 35}), sort_keys=True)):
        break
    time.sleep(0.05)
else:
    raise AssertionError("the page asked for ahead of time was not calculated")
print("store.py: background loading, kept pages, retry after a failure, pages prepared ahead")

# store.py: what the status menu shows, and the connection test.
live = store.live()
french = live["sources"]["french"]
assert set(live["sources"]) == set(store.SOURCES) and all(entry["state"] == "ready" for entry in live["sources"].values())
assert french["rows"] == len(store.value("french")) and (french["first"], french["last"]) == ("1960-01", "2026-06") and french["seconds"] >= 0
assert live["sources"]["cpi"]["route"] == "FRED" and live["sources"]["etf"]["first"] == "1999-02"
assert french["version"] == s.DATA_VERSION == page["check"]["data"] == page["check"]["saved"]    # the files say which CRSP database they come from
assert not live["pinging"] and page["seconds"] > 0
assert "ping" not in french
assert store.ping() and not store.ping()                   # a second test right away is turned down
for _ in range(200):
    if not store.pinging():
        break
    time.sleep(0.05)
tests = {name: store.live()["sources"][name]["ping"] for name in store.SOURCES}
assert all(t["ok"] and t["ms"] >= 0 for t in tests.values()) and tests["french"]["code"] == 200 and tests["etf"]["code"] is None, tests
real = s.ping
s.ping = closed
store._pinged = 0.0
assert store.ping()
for _ in range(200):
    if not store.pinging():
        break
    time.sleep(0.05)
assert store.live()["sources"]["cpi"]["ping"] == {**store.live()["sources"]["cpi"]["ping"], "ok": False, "error": "ConnectionError"}
s.ping = real
print("store.py: status of the downloads, connection test")

# app.py: a loading status first, then the numbers, then an answer to changed assumptions.
from streamlit.testing.v1 import AppTest  # noqa: E402


def sent(at, part="payload"):
    """The JSON the script handed to the page."""
    element = next(el for el in at.main if getattr(el, "type", "") == "component_instance")
    return json.loads(json.loads(element.proto.json_args)[part])


store._pages.clear()
at = AppTest.from_file(str(ROOT / "app.py"), default_timeout=120).run()
assert not at.exception, at.exception
assert sent(at) == {"boot": True, "stage": "build", "sources": {"french": "ready", "cpi": "ready", "etf": "ready"}}
at.session_state["dashboard"] = {"boot": True, "stage": "build", "n": 1}
at.run()
assert not at.exception and sent(at)["assumptions"]["freq"] == "Q" and "boot" not in sent(at)
at.session_state["dashboard"] = {"a": {"freq": "A", "tc": 25}, "n": 2, "warm": [{"freq": "M"}, "junk"]}
at.run()
assert not at.exception and sent(at)["assumptions"]["freq"] == "A" and sent(at)["assumptions"]["tc"] == 25
at.session_state["dashboard"] = "junk"
at.run()
assert not at.exception and sent(at)["assumptions"]["freq"] == "Q"
assert sent(at, "live")["sources"]["french"]["state"] == "ready" and sent(at, "live")["sources"]["cpi"]["ping"]["ok"] is False
store._pinged = 0.0
at.session_state["dashboard"] = {"a": {}, "n": 3, "ping": True}
at.run()
at.run()                                                   # the same request again starts no second test
for _ in range(200):
    if not store.pinging():
        break
    time.sleep(0.05)
at.session_state["dashboard"] = {"a": {}, "n": 4}
at.run()
assert not at.exception and all(sent(at, "live")["sources"][name]["ping"]["ok"] for name in store.SOURCES)
print("app.py: loading status, numbers, changed assumptions, connection test")

# An update of the files under a running app: the copies in memory are replaced, whoever is connected.
import os  # noqa: E402
import types  # noqa: E402

before = types.ModuleType("store")                          # a copy from before this check existed
sys.modules["store"] = before
at = AppTest.from_file(str(ROOT / "app.py"), default_timeout=120).run()
fresh = sys.modules["store"]
assert not at.exception and fresh is not before and fresh is not store and sent(at)["boot"] is True
os.utime(ROOT / "strategy.py")                              # a newer file, as after a push
at.run()
assert not at.exception and sys.modules["store"] is not fresh and sys.modules["store"].FILES == sys.modules["store"].files()
latest = sys.modules["store"]
at.run()
assert not at.exception and sys.modules["store"] is latest  # nothing changed: the copy stays
print("app.py: modules replaced after an update of the files")

