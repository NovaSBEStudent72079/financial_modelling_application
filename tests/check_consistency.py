"""Runs the notebook's own code cells and strategy.py on the same data and compares every number.

Offline, on the synthetic data in fakes.py.  Usage: python tests/check_consistency.py <notebook.ipynb>
"""
import json
import sys
import time
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import numpy as np
import pandas as pd

import fakes

fakes.install()
nb_path, repo = sys.argv[1], str(Path(__file__).resolve().parent.parent)
sys.path.insert(0, repo)
import strategy as s

# ---- 1) the functions in strategy.py are the notebook's, character for character
nb = json.load(open(nb_path))
code = ["".join(c["source"]) for c in nb["cells"] if c["cell_type"] == "code"]
fn_cell = next(c for c in code if c.startswith("def is_rebalance_month"))
assert fn_cell in open(f"{repo}/strategy.py").read(), "section 6 differs from strategy.py"
print("section 6 copied verbatim: OK")

# ---- 2) execute the notebook cells (pip line dropped, display silenced)
ns = {"display": lambda *a, **k: None}
for c in code:
    exec("\n".join(l for l in c.splitlines() if not l.startswith("!")), ns)

# ---- 3) the same steps through strategy.py with the notebook defaults
t0 = time.perf_counter()
data = s.load_french()
cpi = s.load_cpi()
etf = s.load_etfs()
t1 = time.perf_counter()
w, vol_grid, mkt_vol, found = s.calibrate_weight(data, s.SPLIT, s.REBAL_FREQ)
t2 = time.perf_counter()
bt, results = s.run_backtest(data, w, s.REBAL_FREQ, s.TC)
ins, oos = s.split_sample(data, s.SPLIT)
infl, high = s.inflation_regime(cpi, data.index, s.INFL_THRESHOLD)
tracking, impl, curves = s.etf_comparison(data, etf, w, s.REBAL_FREQ, s.TC)

worst = 0.0


def same(name, a, b):
    global worst
    a, b = pd.DataFrame(a), pd.DataFrame(b)
    assert a.shape == b.shape, f"{name}: shape {a.shape} vs {b.shape}"
    assert list(a.index) == list(b.index) and list(a.columns) == list(b.columns), f"{name}: labels differ"
    x, y = a.to_numpy(dtype=float), b.to_numpy(dtype=float)
    assert (np.isnan(x) == np.isnan(y)).all(), f"{name}: NaN pattern differs"
    d = np.nanmax(np.abs(x - y)) if x.size else 0.0
    worst = max(worst, d)
    assert d == 0.0, f"{name}: max abs diff {d:.3e}"
    print(f"{name:<34} identical  {a.shape}")


same("data", ns["data"], data)
same("cpi", ns["cpi"].to_frame(), cpi.to_frame())
same("inflation", ns["infl"].to_frame(), infl.to_frame())
same("high-inflation flag", ns["high_infl"].astype(float).to_frame(), high.astype(float).to_frame())
same("volatility grid", ns["vol_grid"].to_frame(), vol_grid.to_frame())
assert ns["W_ENERGY"] == w and ns["mkt_vol_ins"] == mkt_vol and found
print(f"{'calibrated energy weight':<34} identical  {w:.2f}")
same("backtest (gross, net, turnover)", ns["bt"], bt)
same("results", ns["results"], results)
for name, idx in {"Full sample": data.index, "In-sample": ins.index, "Out-of-sample": oos.index}.items():
    same(f"performance: {name}", ns["tables"][name], s.performance_table(results.loc[idx]))
same("regime table", ns["regime_table"], s.regime_table(results, high))
same("episode table", ns["ep_table"], s.episode_table(results))
same("cost table", ns["tc_table"], s.cost_table(bt, data))
assert ns["avg_turnover"] == s.average_turnover(bt)
print(f"{'average turnover':<34} identical  {s.average_turnover(bt):.4f}")
same("ETF monthly returns", ns["etf"], etf)
same("ETF tracking table", ns["tracking"], tracking)
same("ETF implementation table", ns["impl_table"], impl)
same("ETF curve (French)", ns["cumulative"](ns["bt_fr"]["net"]).to_frame("Portfolio (French data)"), curves[["Portfolio (French data)"]])

# ---- 4) spot check against the real numbers printed in the notebook (results.head())
head = pd.DataFrame({"energy": [-0.0749, -0.0348, -0.0072, -0.0429, -0.0362],
                     "food": [-0.0416, 0.0348, -0.0168, 0.0104, 0.0763]},
                    index=pd.to_datetime(["1960-01-31", "1960-02-29", "1960-03-31", "1960-04-30", "1960-05-31"]))
got = s.portfolio_returns(head, [0.64, 0.36], "Q")["gross"].round(4).tolist()
print("first five real months:", got, "notebook: [-0.0629, -0.0092, -0.0109, -0.0237, 0.0057]")

print(f"\nALL IDENTICAL (largest difference {worst:.1e}).  load {t1 - t0:.2f}s, calibration {t2 - t1:.2f}s")
