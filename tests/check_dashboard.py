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

# app.py runs, also with a request from the page.
from streamlit.testing.v1 import AppTest  # noqa: E402

at = AppTest.from_file(str(ROOT / "app.py"), default_timeout=120).run()
assert not at.exception, at.exception
at.session_state["dashboard"] = {"a": {"freq": "M", "tc": 25}, "etf": True, "n": 3}
at.run()
assert not at.exception, at.exception
print("app.py runs")
