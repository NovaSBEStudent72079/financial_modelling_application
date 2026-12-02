"""Builds the one JSON document the dashboard reads.

Every figure that also exists in the notebook comes from strategy.py. This file
adds views the notebook does not have (rolling measures, drawdowns, calendar
years, decades, the weight curve) and packs everything for the browser.

Index convention: growth curves start at 1 one month before the first return, as
in the notebook. Every other monthly list gets an empty first slot, so index i
means the same month everywhere. A period "from a to b" starts from the value at a.
"""
import math

import numpy as np
import pandas as pd

import strategy as s

MIN_YEARS = 5      # shortest in-sample and out-of-sample period
WINDOW = 36        # months in the rolling measures
FREQS = ("M", "Q", "A")
FIRST_YEAR, LAST_YEAR = pd.Timestamp(s.START).year, pd.Timestamp(s.END).year
GRID = np.round(np.arange(0, 1.001, 0.01), 2)
ROOT12 = np.sqrt(12)

# The notebook settings.
DEFAULTS = {"years": [FIRST_YEAR, LAST_YEAR], "split": pd.Timestamp(s.SPLIT).year, "freq": s.REBAL_FREQ,
            "calibrated": True, "weight": None, "tc": round(s.TC * 10_000), "threshold": s.INFL_THRESHOLD * 100}

MOMENTS = [("1973-10-31", "Oil embargo"), ("1979-01-31", "Second oil shock"), ("1987-10-31", "Black Monday"),
           ("2000-03-31", "Dot-com peak"), ("2008-09-30", "Lehman collapse"), ("2014-06-30", "Oil price slide"),
           ("2020-03-31", "Covid crash"), ("2022-02-28", "Russia invades Ukraine")]

MEASURES = {"Annualised return": "ret", "Annualised volatility": "vol", "Sharpe ratio": "sharpe",
            "Alpha (annualised)": "alpha", "t-stat alpha": "t", "Beta": "beta", "Tracking error": "te",
            "Information ratio": "ir", "Max drawdown": "mdd"}
COLUMNS = {"Portfolio": "portfolio", "Energy": "energy", "Food": "food", "Market": "mkt",
           "Portfolio (French data)": "french", "Portfolio (ETFs)": "etf", "Gross": "gross", "Net of costs": "net"}


def normalise(a):
    """Assumptions from the browser, pulled back inside what the data allows. Anything unreadable becomes the notebook setting."""
    try:
        return _clean(a if isinstance(a, dict) else {})
    except (TypeError, ValueError):
        return _clean({})


def _clean(a):
    a = {**DEFAULTS, **{k: v for k, v in a.items() if k in DEFAULTS}}
    first, last = sorted(int(v) for v in a["years"])
    first = min(max(first, FIRST_YEAR), LAST_YEAR - 2 * MIN_YEARS)
    last = min(max(last, first + 2 * MIN_YEARS), LAST_YEAR)
    return {
        "years": [first, last],
        "split": min(max(int(a["split"]), first + MIN_YEARS - 1), last - MIN_YEARS),
        "freq": a["freq"] if a["freq"] in FREQS else s.REBAL_FREQ,
        "calibrated": bool(a["calibrated"]) or a["weight"] is None,
        "weight": None if a["weight"] is None else min(max(int(round(float(a["weight"]))), 0), 100),
        "tc": min(max(int(round(float(a["tc"]))), 0), 50),
        "threshold": min(max(round(float(a["threshold"]) * 2) / 2, 2.0), 10.0),
    }


def pack(x, digits=6):
    """Plain JSON types: lists, rounded floats, None for missing, ISO dates."""
    if isinstance(x, dict):
        return {str(k): pack(v, digits) for k, v in x.items()}
    if isinstance(x, pd.DatetimeIndex):
        return x.strftime("%Y-%m-%d").tolist()
    if isinstance(x, (pd.Series, pd.Index)):
        x = x.to_numpy()
    if isinstance(x, np.ndarray):
        if x.dtype.kind == "f":             # a whole series at once: much faster than number by number
            rounded = np.round(x, digits)
            values = rounded.tolist()
            return values if np.isfinite(rounded).all() else [v if math.isfinite(v) else None for v in values]
        return [pack(v, digits) for v in x.tolist()]
    if isinstance(x, (list, tuple)):
        return [pack(v, digits) for v in x]
    if isinstance(x, pd.Timestamp):
        return x.strftime("%Y-%m-%d")
    if isinstance(x, (bool, np.bool_)):
        return bool(x)
    if isinstance(x, (int, np.integer)):
        return int(x)
    if isinstance(x, (float, np.floating)):
        return round(float(x), digits) if math.isfinite(x) else None
    return x


def table(df):
    """A notebook table as {measure: {column: value}} with short keys."""
    return {MEASURES.get(row, row): {COLUMNS.get(col, col): df.loc[row, col] for col in df.columns} for row in df.index}


# ---------- Weights ----------
def grid_returns(assets, freq):
    """Monthly gross returns for all 101 weights at once: portfolio_returns, vectorised over the weights."""
    r = assets.to_numpy()
    rebal = s.is_rebalance_month(assets.index, freq).to_numpy()
    target = np.column_stack([GRID, 1 - GRID])
    w, out = target.copy(), np.empty((len(r), len(GRID)))
    for t in range(len(r)):
        gross = w @ r[t]
        out[t] = gross
        w = target.copy() if rebal[t] else w * (1 + r[t]) / (1 + gross)[:, None]
    return out


def weight_curve(data, split, freq):
    """Risk and return for every weight, and the weight the notebook rule picks."""
    assets = data[["energy", "food"]]
    runs = grid_returns(assets, freq)
    n = len(data.loc[:split])
    mkt, rf = data["mkt"].to_numpy(), data["rf"].to_numpy()

    def side(rows, m, f):
        vol = rows.std(axis=0, ddof=1) * ROOT12
        excess = rows - f[:, None]
        return {"vol": vol, "ret": rows.mean(axis=0) * 12,
                "sharpe": excess.mean(axis=0) / excess.std(axis=0, ddof=1) * ROOT12,
                "mkt": {"vol": m.std(ddof=1) * ROOT12, "ret": m.mean() * 12}}

    ins, oos = side(runs[:n], mkt[:n], rf[:n]), side(runs[n:], mkt[n:], rf[n:])
    mkt_vol = data.loc[:split, "mkt"].std() * ROOT12
    ok = ins["vol"] <= mkt_vol
    weight, feasible = (float(GRID[ok].max()), True) if ok.any() else (float(GRID[ins["vol"].argmin()]), False)

    # the notebook's own function has the last word on the edge of the rule
    def notebook_vol(w):
        return s.portfolio_returns(assets.loc[:split], [w, 1 - w], freq)["gross"].std() * ROOT12
    edge = feasible and notebook_vol(weight) <= mkt_vol and (weight >= 1 or notebook_vol(round(weight + 0.01, 2)) > mkt_vol)
    if not edge:
        weight, _, _, feasible = s.calibrate_weight(data, split, freq)
    return weight, feasible, {"weights": GRID * 100, "ins": ins, "oos": oos, "mktVol": mkt_vol}


def attribution(data, w, freq, bt):
    """Splits the annualised return into the two sectors, the drift between rebalancing dates and costs."""
    r = data[["energy", "food"]].to_numpy()
    rebal = s.is_rebalance_month(data.index, freq).to_numpy()
    target = np.array([w, 1 - w])
    held, path = target.copy(), np.empty(len(r))
    for t in range(len(r)):
        path[t] = held[0]
        held = target.copy() if rebal[t] else held * (1 + r[t]) / (1 + held @ r[t])
    static = target * r.mean(axis=0) * 12
    gross, net = bt["gross"].mean() * 12, bt["net"].mean() * 12
    return {"energy": static[0], "food": static[1], "drift": gross - static.sum(), "gross": gross,
            "costs": net - gross, "net": net, "market": data["mkt"].mean() * 12, "energyWeight": path}


def cost_views(data, w, freq, tc, bt):
    gross, turnover = bt["gross"].mean() * 12, s.average_turnover(bt)
    market = data["mkt"].mean() * 12
    by_freq = {}
    for f in FREQS:
        run = bt if f == freq else s.portfolio_returns(data[["energy", "food"]], [w, 1 - w], f, tc)
        m = s.performance(run["net"], data["mkt"], data["rf"])
        by_freq[f] = {"turnover": s.average_turnover(run), "ret": m["Annualised return"],
                      "vol": m["Annualised volatility"], "sharpe": m["Sharpe ratio"], "mdd": m["Max drawdown"]}
    by_year = bt["turnover"].groupby(bt.index.year).sum()
    return {"table": table(s.cost_table(bt, data)), "turnover": turnover, "byFreq": by_freq,
            "sensitivity": [{"bps": b, "net": gross - b / 1e4 * turnover} for b in range(0, 51, 5)],
            "breakeven": (gross - market) / turnover * 1e4 if turnover > 0 else None,
            "turnoverYears": {"year": by_year.index, "value": by_year.values}}


# ---------- Views of one return series (gross or net) ----------
def rolling(r):
    ex_p, ex_m = r["portfolio"] - r["rf"], r["mkt"] - r["rf"]
    beta = ex_p.rolling(WINDOW).cov(ex_m) / ex_m.rolling(WINDOW).var()
    mean = lambda x: x.rolling(WINDOW).mean()
    std = lambda x: x.rolling(WINDOW).std()
    return {"vol": {"portfolio": std(r["portfolio"]) * ROOT12, "mkt": std(r["mkt"]) * ROOT12},
            "sharpe": {"portfolio": mean(ex_p) / std(ex_p) * ROOT12, "mkt": mean(ex_m) / std(ex_m) * ROOT12},
            "beta": beta, "alpha": (mean(ex_p) - beta * mean(ex_m)) * 12}


def drawdown(r):
    """Loss from the previous high, on the wealth index the notebook uses for max drawdown."""
    wealth = (1 + r).cumprod()
    return wealth / wealth.cummax() - 1


def worst_drawdowns(dd, shift=0, top=5):
    values, spans, peak = dd.to_numpy(), [], None
    for i, v in enumerate(values):
        if v < 0 and peak is None:
            peak = i - 1
        elif v >= 0 and peak is not None:
            spans.append((peak, i))
            peak = None
    if peak is not None:
        spans.append((peak, None))
    rows = []
    for p, q in spans:
        part = values[p + 1:q if q is not None else len(values)]
        t = p + 1 + int(part.argmin())
        rows.append({"from": p + 1 + shift, "trough": t + 1 + shift, "to": None if q is None else q + 1 + shift,
                     "depth": part.min(), "down": t - p, "up": None if q is None else q - t})
    return sorted(rows, key=lambda row: row["depth"])[:top]


def calendar_years(r, infl):
    cols = ["portfolio", "mkt", "energy", "food"]
    year = r.index.year
    total = (1 + r[cols]).groupby(year).prod() - 1
    out = {"year": total.index, "months": r.groupby(year).size().values, **{c: total[c].values for c in cols}}
    if infl is not None:
        out["infl"] = infl.groupby(year).last().values
    return out


def decades(r):
    rows = []
    for start in range(r.index[0].year // 10 * 10, r.index[-1].year + 1, 10):
        part = r.loc[f"{start}-01-01":f"{start + 9}-12-31"]
        if len(part) < 24:
            continue
        p, m = s.performance(part["portfolio"], part["mkt"], part["rf"]), s.performance(part["mkt"], part["mkt"], part["rf"])
        pick = lambda x: {"ret": x["Annualised return"], "vol": x["Annualised volatility"],
                          "sharpe": x["Sharpe ratio"], "mdd": x["Max drawdown"]}
        rows.append({"label": f"{start}s", "from": r.index.get_loc(part.index[0]), "to": r.index.get_loc(part.index[-1]) + 1,
                     "months": len(part), "portfolio": pick(p), "mkt": pick(m), "alpha": p["Alpha (annualised)"], "beta": p["Beta"]})
    return rows


def distribution(r):
    edges = np.round(np.arange(-0.30, 0.3001, 0.02), 2)
    p, m = r["portfolio"], r["mkt"]

    def tail(x):
        var = x.quantile(0.05)
        return {"best": x.max(), "worst": x.min(), "positive": (x > 0).mean(), "skew": x.skew(), "kurt": x.kurt(),
                "var": var, "cvar": x[x <= var].mean()}
    count = lambda x: np.histogram(x.clip(edges[0], edges[-1] - 1e-9), edges)[0]
    up, down = m > 0, m < 0
    return {"edges": edges, "portfolio": count(p), "mkt": count(m), "stats": {"portfolio": tail(p), "mkt": tail(m)},
            "capture": {"up": p[up].mean() / m[up].mean(), "down": p[down].mean() / m[down].mean(), "hit": (p > m).mean()}}


def key_moments(r):
    rows = []
    for date, title in MOMENTS:
        i = int(r.index.searchsorted(pd.Timestamp(date)))
        if i >= len(r) or r.index[i] != pd.Timestamp(date):
            continue
        year = r.iloc[i:i + 12]
        rows.append({"i": i + 1, "title": title, "months": len(year),
                     "portfolio": (1 + year["portfolio"]).prod() - 1, "mkt": (1 + year["mkt"]).prod() - 1})
    return rows


def inflation_views(r, cpi, threshold):
    infl, high = s.inflation_regime(cpi, r.index, threshold)
    regimes = s.regime_table(r, high)
    episodes = s.episode_table(r)
    monthly = cpi.ffill().pct_change(fill_method=None).reindex(r.index).fillna(0)
    real = lambda x: ((1 + x) / (1 + monthly) - 1).mean() * 12
    cell = lambda row, col: regimes.loc[row, col] if col in regimes else None
    return {"count": int(high.sum()), "share": high.mean(), "months": len(r),
            "regimes": {row: {"high": cell(row, "High inflation"), "low": cell(row, "Low inflation")} for row in regimes.index},
            "episodes": [{"label": name, "from": int(r.index.searchsorted(pd.Timestamp(a))),
                          "to": int(r.index.searchsorted(pd.Timestamp(b), side="right")),
                          **{row: episodes.loc[row, name] for row in episodes.index}}
                         for name, (a, b) in s.EPISODES.items() if name in episodes],
            "real": {"portfolio": real(r["portfolio"]), "mkt": real(r["mkt"]), "inflation": monthly.mean() * 12}}


def measures(parts, reuse=None):
    """Notebook measures per part of the sample. Costs change only the portfolio column, the rest can be reused."""
    if reuse is None:
        return {name: s.performance_table(part) for name, part in parts.items()}
    return {name: reuse[name].assign(Portfolio=s.performance(part["portfolio"], part["mkt"], part["rf"]))
            for name, part in parts.items()}


def views(r, ins, oos, cpi, threshold, infl, frames):
    """Everything that depends on the portfolio's return series, for the full sample and both parts of it."""
    parts = {"full": r, "ins": r.loc[ins], "oos": r.loc[oos]}
    # Drawdowns restart in the out-of-sample part, as the notebook's max drawdown does when it gets only those months.
    dd = {name: {c: drawdown(part[c]) for c in ("portfolio", "mkt")} for name, part in parts.items()}
    shift = {"full": 0, "ins": 0, "oos": len(ins)}
    return {"growth": s.cumulative(r["portfolio"]),
            "perf": {name: table(frame) for name, frame in frames.items()},
            "rolling": rolling(r),
            "dd": {name: {c: dd[name][c].reindex(r.index) for c in dd[name]} for name in ("full", "oos")},
            "worst": {name: {c: worst_drawdowns(dd[name][c], shift[name]) for c in dd[name]} for name in parts},
            "dist": {name: distribution(part) for name, part in parts.items()},
            "years": calendar_years(r, infl), "decades": decades(r),
            "moments": key_moments(r), "inflation": None if cpi is None else inflation_views(r, cpi, threshold)}


# ---------- The document ----------
def build(data_all, cpi, assumptions, etf=None, etf_error=None):
    a = normalise(assumptions)
    first, last = a["years"]
    data = data_all.loc[f"{first}-01-01":f"{last}-12-31"]
    split = f"{a['split']}-12-31"
    tc, threshold = a["tc"] / 1e4, a["threshold"] / 100

    w_cal, feasible, curve = weight_curve(data, split, a["freq"])
    weight = round(w_cal * 100) if a["calibrated"] else a["weight"]
    w = weight / 100
    bt, results = s.run_backtest(data, w, a["freq"], tc)
    ins, oos = (part.index for part in s.split_sample(data, split))
    infl, high = (None, None) if cpi is None else s.inflation_regime(cpi, data.index, threshold)
    net = results.assign(portfolio=bt["net"])
    parts = lambda r: {"full": r, "ins": r.loc[ins], "oos": r.loc[oos]}
    gross_frames = measures(parts(results))
    net_frames = measures(parts(net), reuse=gross_frames)

    doc = {
        "assumptions": {**a, "weight": weight, "weightCal": round(w_cal * 100), "feasible": feasible},
        "limits": {"years": [FIRST_YEAR, LAST_YEAR], "minYears": MIN_YEARS, "defaults": DEFAULTS},
        "dates": s.cumulative(data["mkt"]).index, "splitIndex": len(ins), "window": WINDOW,
        "growth": {c: s.cumulative(data[c]) for c in ("mkt", "energy", "food")},
        "infl": infl, "high": None if high is None else high.astype(int),
        "gross": views(results, ins, oos, cpi, threshold, infl, gross_frames),
        "net": views(net, ins, oos, cpi, threshold, infl, net_frames),
        "curve": curve, "attribution": attribution(data, w, a["freq"], bt),
        "costs": cost_views(data, w, a["freq"], tc, bt),
    }
    doc = lead(pack(doc), len(data))
    # The ETF part has its own, shorter time axis and is attached as it is.
    doc["etf"] = None
    if etf_error:
        doc["etf"] = {"error": etf_error}
    elif etf is not None:
        doc["etf"] = pack(etf_views(data, etf, w, a["freq"], tc))
    return doc


def lead(x, months):
    """Monthly lists get an empty first slot, so they line up with the growth curves that start one month early."""
    if isinstance(x, dict):
        return {k: lead(v, months) for k, v in x.items()}
    if isinstance(x, list):
        if len(x) == months and not any(isinstance(v, (dict, list)) for v in x):
            return [None] + x
        return [lead(v, months) for v in x]
    return x


def etf_views(data, etf, w, freq, tc):
    try:
        tracking, impl, curves = s.etf_comparison(data, etf, w, freq, tc)
    except ValueError:
        return {"error": "overlap"}
    short = {"Energy (French vs. XLE)": "energy", "Food (French vs. XLP)": "food"}
    keys = {"Correlation": "corr", "Annualised return French": "french", "Annualised return ETF": "etf", "Tracking error": "te"}
    return {"dates": curves.index, "curves": {COLUMNS[c]: curves[c] for c in curves},
            "perf": table(impl),
            "tracking": {short[c]: {keys[row]: tracking.loc[row, c] for row in tracking.index} for c in tracking}}


def notebook_check(data_all):
    """
    Full-sample table at notebook settings, for comparison with section 9 of the notebook.
    "data" is the CRSP database behind the files loaded now, "saved" the one behind the notebook's outputs.
    """
    w, _, _ = weight_curve(data_all, s.SPLIT, s.REBAL_FREQ)   # the notebook rule, see weight_curve
    return pack({"weight": round(w * 100), "table": table(s.performance_table(s.run_backtest(data_all, w, s.REBAL_FREQ, s.TC)[1])),
                 "data": data_all.attrs.get("version"), "saved": s.DATA_VERSION})
