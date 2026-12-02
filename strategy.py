"""Inflation Portfolio Strategy, Group AK (2270 Financial Modeling, Nova SBE).

Calculation code behind the Streamlit app. Part 2 holds the functions from
section 6 of the notebook, copied without changes. Parts 3 to 5 follow the
notebook cells they name, so the app and the notebook return the same numbers
for the same inputs.
"""

import re

import numpy as np
import pandas as pd
import requests
from pandas_datareader.famafrench import FamaFrenchReader
from pandas_datareader.fred import FredReader

# ---------- 1) Notebook defaults (sections 2 and 13) ----------
START = "1960-01-01"      # first month of the sample
END   = "2026-06-30"      # last month of the sample
SPLIT = "1994-12-31"      # last month of the in-sample period

ENERGY = "Oil"            # French 49-industry column: Petroleum and Natural Gas
FOOD   = "Food"           # French 49-industry column: Food Products

REBAL_FREQ = "Q"          # "M" monthly, "Q" quarterly, "A" annual
TC = 0.001                # transaction cost per unit traded (0.001 = 0.10 %)
INFL_THRESHOLD = 0.05     # year-on-year CPI inflation above this = high-inflation month

ETF_ENERGY = "XLE"        # Energy Select Sector SPDR Fund
ETF_FOOD   = "XLP"        # Consumer Staples Select Sector SPDR Fund (proxy for food)
ETF_START  = "1999-01-01" # both ETFs trade from December 1998

EPISODES = {"1973–1981": ("1973-01-01", "1981-12-31"),
            "2021–2022": ("2021-01-01", "2022-12-31")}

# The French files are rebuilt from a newer CRSP database every month or so, and past returns can
# then change in the last digits. The notebook's saved outputs, and with them the prospectus,
# come from this one. The notebook prints it in section 3.
DATA_VERSION = "202609"


# ---------- 2) Notebook functions (section 6, unchanged) ----------
def is_rebalance_month(dates, freq):
    """True at month-ends where the portfolio is reset to target weights."""
    if freq == "M":
        return pd.Series(True, index=dates)
    if freq == "Q":
        return pd.Series(dates.month % 3 == 0, index=dates)
    if freq == "A":
        return pd.Series(dates.month == 12, index=dates)
    raise ValueError("freq must be 'M', 'Q' or 'A'")


def portfolio_returns(returns, w_target, freq="Q", tc=0.0):
    """
    Backtest a fixed-weight portfolio with periodic rebalancing.
    Weights drift with returns between rebalancing dates. At each rebalancing
    month-end the portfolio is reset to target weights and costs are charged.
    Only information up to month t is used to set the weights for month t+1.
    Returns a DataFrame with gross return, net return and turnover per month.
    """
    w_target = np.asarray(w_target, dtype=float)
    rebal = is_rebalance_month(returns.index, freq)
    w = w_target.copy()                      # weights at the start of the first month
    out = []
    for date, r in returns.iterrows():
        r = r.values
        gross = float(w @ r)
        w_drift = w * (1 + r) / (1 + gross)  # weights at month-end before rebalancing
        if rebal[date]:
            turnover = float(np.abs(w_target - w_drift).sum())
            w = w_target.copy()
        else:
            turnover = 0.0
            w = w_drift
        out.append((date, gross, gross - tc * turnover, turnover))
    return pd.DataFrame(out, columns=["date", "gross", "net", "turnover"]).set_index("date")


def ols_alpha_beta(y, x):
    """OLS of y on a constant and x. Returns alpha, beta and the t-statistic of alpha."""
    X = np.column_stack([np.ones(len(x)), x])
    coef, *_ = np.linalg.lstsq(X, y, rcond=None)
    resid = y - X @ coef
    sigma2 = resid @ resid / (len(y) - 2)
    se = np.sqrt(np.diag(sigma2 * np.linalg.inv(X.T @ X)))
    return coef[0], coef[1], coef[0] / se[0]


def performance(rp, rb, rf):
    """
    Performance measures from monthly returns (decimals).
    Annualisation: means x 12, standard deviations x sqrt(12), arithmetic.
    Alpha and beta from (rp - rf) = alpha + beta (rb - rf) + e;
    alpha is annualised (x 12), beta is not annualised.
    """
    ex_p, ex_b, active = rp - rf, rb - rf, rp - rb
    alpha, beta, t_alpha = ols_alpha_beta(ex_p.values, ex_b.values)
    wealth = (1 + rp).cumprod()
    te = active.std() * np.sqrt(12)
    if te < 1e-10:                           # portfolio identical to benchmark
        te, t_alpha = np.nan, np.nan
    return pd.Series({
        "Annualised return":     rp.mean() * 12,
        "Annualised volatility": rp.std() * np.sqrt(12),
        "Sharpe ratio":          ex_p.mean() / ex_p.std() * np.sqrt(12),
        "Alpha (annualised)":    alpha * 12,
        "t-stat alpha":          t_alpha,
        "Beta":                  beta,
        "Tracking error":        te,
        "Information ratio":     active.mean() * 12 / te,
        "Max drawdown":          (wealth / wealth.cummax() - 1).min(),
    })


def cumulative(r):
    """Cumulative value of 1 invested, starting at 1 one month before the first return."""
    start = r.index[0] - pd.offsets.MonthEnd(1)
    return pd.concat([pd.Series(1.0, index=[start]), (1 + r).cumprod()])


# ---------- 3) Data (sections 3, 4 and 13) ----------
BROWSER = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
           "Chrome/131.0 Safari/537.36")
CPI_SERIES = "CPIAUCSL"          # the series name at FRED
CPI_SERIES_BLS = "CUSR0000SA0"   # the same series at its source, the Bureau of Labor Statistics
TIMEOUT = 8                      # seconds one request to FRED or the BLS may take
PING_TIMEOUT = 6                 # seconds a connection test may take


def _session(full=False):
    """Browser user agent: the data hosts sometimes turn the default one away."""
    session = requests.Session()
    session.headers["User-Agent"] = BROWSER if full else "Mozilla/5.0"
    if full:
        session.headers["Accept"] = "text/csv,text/plain,*/*"
        session.headers["Accept-Language"] = "en-US,en;q=0.9"
    return session


def _french_file(name, start, end):
    """First table of one French file (for the industries: value-weighted, monthly)."""
    # the reader behind web.DataReader(name, "famafrench"), called directly so a time limit can be set
    reader = FamaFrenchReader(name, start=start, end=end, retry_count=2, pause=0.5, timeout=25, session=_session())
    tables = reader.read()
    df = tables[0].copy()
    df.index = df.index.to_timestamp(how="end").normalize()       # Period 1970-01 -> 1970-01-31
    df.columns = df.columns.str.strip()                            # French pads names with spaces ("Food  ")
    # the file's description names the CRSP database it was built from: "... using the 202609 CRSP database"
    built = re.search(r"using the (\d{6}) CRSP database", str(tables.get("DESCR", "")))
    df.attrs["version"] = built.group(1) if built else None
    return df


def load_french(start=START, end=END, pool=None):
    """
    Monthly returns of energy, food, the market and the T-bill, in decimals.
    With a thread pool the two files are downloaded at the same time.
    data.attrs["version"] is the CRSP database behind the industry file, None if the file does not say.
    """
    names = ("49_Industry_Portfolios", "F-F_Research_Data_Factors")
    fetch = pool.map if pool else map
    vw, ff = fetch(lambda name: _french_file(name, start, end), names)
    version = vw.attrs.get("version")
    vw = vw.replace([-99.99, -999], np.nan)

    ind = vw / 100
    rf  = ff["RF"] / 100
    mkt = (ff["Mkt-RF"] + ff["RF"]) / 100

    data = pd.concat({"energy": ind[ENERGY], "food": ind[FOOD], "mkt": mkt, "rf": rf}, axis=1)
    data = data.loc[start:end]
    if data.empty or data.isna().sum().sum() > 0:
        raise ValueError("The French data has missing months in the sample.")
    if data.abs().max().max() >= 1:
        raise ValueError("Returns look like percent, not decimals.")
    data.attrs["version"] = version
    return data


def _cpi_reader(start, end, session=None):
    """FRED through pandas_datareader, the call the notebook makes, with a time limit."""
    reader = FredReader(CPI_SERIES, start=start, end=end, retry_count=0, timeout=TIMEOUT, session=session)
    return reader.read()[CPI_SERIES]


def _cpi_fred_api(start, end, key):
    """FRED's official API. Needs a free key, see the README."""
    response = requests.get("https://api.stlouisfed.org/fred/series/observations", timeout=TIMEOUT,
                            params={"series_id": CPI_SERIES, "api_key": key, "file_type": "json",
                                    "observation_start": start, "observation_end": end})
    response.raise_for_status()
    rows = response.json()["observations"]
    return pd.Series({pd.Timestamp(row["date"]): float(row["value"]) for row in rows if row["value"] != "."})


def _cpi_bls(start, end):
    """The public API of the Bureau of Labor Statistics: no key, ten years per request."""
    first, last = pd.Timestamp(start).year, pd.Timestamp(end).year
    values = {}
    for year in range(first, last + 1, 10):
        response = requests.post("https://api.bls.gov/publicAPI/v1/timeseries/data/", timeout=TIMEOUT,
                                 json={"seriesid": [CPI_SERIES_BLS], "startyear": str(year),
                                       "endyear": str(min(year + 9, last))})
        response.raise_for_status()
        body = response.json()
        if body.get("status") != "REQUEST_SUCCEEDED":
            raise ValueError("the BLS turned the request down")
        for row in body["Results"]["series"][0]["data"]:
            if row["period"][0] == "M" and row["period"] != "M13" and row["value"] not in ("-", ""):
                values[pd.Timestamp(year=int(row["year"]), month=int(row["period"][1:]), day=1)] = float(row["value"])
    return pd.Series(values)


def _whole_months(cpi, start, end):
    """One row per month, empty where the source has none: the shape of the FRED file."""
    months = pd.date_range(pd.Timestamp(start).replace(day=1), end, freq="MS")
    return cpi.sort_index().reindex(months).rename(CPI_SERIES)


def load_cpi(start=START, end=END, fred_key=None):
    """
    US CPI (CPIAUCSL), starting 12 months early for year-on-year inflation.

    First FRED the way the notebook asks for it. FRED does not always answer servers
    in the cloud, so the same series is then asked for in other ways. `attrs["route"]`
    of the result names the one that worked.
    """
    cpi_start = (pd.Timestamp(start) - pd.DateOffset(months=12)).strftime("%Y-%m-%d")
    routes = [
        ("FRED", lambda: _cpi_reader(cpi_start, end)),
        ("FRED, browser user agent", lambda: _cpi_reader(cpi_start, end, _session(full=True))),
        ("BLS API", lambda: _whole_months(_cpi_bls(cpi_start, end), cpi_start, end)),
    ]
    if fred_key:
        routes.insert(0, ("FRED API", lambda: _whole_months(_cpi_fred_api(cpi_start, end, fred_key), cpi_start, end)))

    failed = []
    for name, route in routes:
        try:
            cpi = route().astype(float)
            if cpi.notna().sum() < 0.9 * len(cpi) or len(cpi) < 24 or not 5 < cpi.dropna().iloc[0] < cpi.dropna().iloc[-1] < 2000:
                raise ValueError("the series looks incomplete")
        except Exception as error:                       # this route is closed, try the next one
            failed.append(f"{name}: {type(error).__name__}")
            continue
        cpi.index = cpi.index + pd.offsets.MonthEnd(0)   # FRED: 1970-01-01 -> 1970-01-31
        cpi.attrs["route"] = name
        return cpi
    raise ConnectionError("; ".join(failed))


def load_etfs(end=END):
    """Monthly total returns of XLE and XLP from Yahoo Finance."""
    import yfinance as yf   # imported here: only the ETF check needs it, and it is slow to load

    px = yf.download([ETF_ENERGY, ETF_FOOD], start=ETF_START,
                     end=pd.Timestamp(end) + pd.Timedelta(days=1),   # yfinance treats `end` as exclusive
                     auto_adjust=True, progress=False)["Close"]
    if px.dropna(how="all").empty:
        raise ValueError("Yahoo Finance returned no prices.")
    etf = px.resample("ME").last().pct_change().dropna()
    return etf.rename(columns={ETF_ENERGY: "energy_etf", ETF_FOOD: "food_etf"})[["energy_etf", "food_etf"]]


def ping(source, route=None, fred_key=None):
    """
    Connection test: one small request to a data host, by the route the data came through.
    Returns the HTTP status where there is one and raises when the host does not answer.
    """
    if source == "etf":
        import yfinance as yf

        px = yf.download([ETF_ENERGY], period="5d", auto_adjust=True, progress=False)
        if px.dropna(how="all").empty:
            raise ValueError("Yahoo Finance returned no prices.")
        return None
    if source == "french":
        # stream=True: the answer's head is enough, the file is not downloaded again
        response = _session().get(FamaFrenchReader("49_Industry_Portfolios").url, timeout=PING_TIMEOUT, stream=True)
    elif route == "FRED API" and fred_key:
        response = requests.get("https://api.stlouisfed.org/fred/series", timeout=PING_TIMEOUT,
                                params={"series_id": CPI_SERIES, "api_key": fred_key, "file_type": "json"})
    elif route == "BLS API":
        response = requests.get("https://api.bls.gov/publicAPI/v1/timeseries/data/" + CPI_SERIES_BLS, timeout=PING_TIMEOUT)
    else:
        recent = (pd.Timestamp(END) - pd.DateOffset(months=6)).strftime("%Y-%m-%d")   # a few rows only
        response = _session(full=route == "FRED, browser user agent").get(
            FredReader(CPI_SERIES).url, timeout=PING_TIMEOUT, params={"id": CPI_SERIES, "cosd": recent})
    response.close()
    response.raise_for_status()
    return response.status_code


# ---------- 4) Strategy (sections 5 and 7 to 12) ----------
def split_sample(data, split):
    """In-sample up to `split`, out-of-sample from the month after."""
    ins = data.loc[:split]
    oos = data.loc[pd.Timestamp(split) + pd.offsets.MonthEnd(1):]
    return ins, oos


def calibrate_weight(data, split, freq=REBAL_FREQ):
    """
    Highest energy weight whose in-sample volatility stays at or below the market's.
    Returns the weight, the volatility for every weight on the grid, the market
    volatility and whether any weight met the rule. If none does, the weight with
    the lowest volatility is used.
    """
    assets = data[["energy", "food"]]
    ins = data.loc[:split]

    grid = np.round(np.arange(0, 1.001, 0.01), 2)
    vol_grid = pd.Series({
        w: portfolio_returns(assets.loc[:split], [w, 1 - w], freq)["gross"].std() * np.sqrt(12)
        for w in grid
    })
    mkt_vol_ins = ins["mkt"].std() * np.sqrt(12)

    feasible = vol_grid[vol_grid <= mkt_vol_ins]
    if feasible.empty:
        return float(vol_grid.idxmin()), vol_grid, mkt_vol_ins, False
    return float(feasible.index.max()), vol_grid, mkt_vol_ins, True


def run_backtest(data, w_energy, freq=REBAL_FREQ, tc=TC):
    """Monthly backtest (`bt`) and the returns table used everywhere else (`results`)."""
    W = np.array([w_energy, 1 - w_energy])
    bt = portfolio_returns(data[["energy", "food"]], W, freq, tc)
    results = pd.DataFrame({"portfolio": bt["gross"], "energy": data["energy"], "food": data["food"],
                            "mkt": data["mkt"], "rf": data["rf"]})
    return bt, results


def performance_table(r):
    """All measures for the portfolio, both sectors and the market over the rows of `r`."""
    return pd.DataFrame({
        "Portfolio": performance(r["portfolio"], r["mkt"], r["rf"]),
        "Energy":    performance(r["energy"],    r["mkt"], r["rf"]),
        "Food":      performance(r["food"],      r["mkt"], r["rf"]),
        "Market":    performance(r["mkt"],       r["mkt"], r["rf"]),
    })


def cost_table(bt, data):
    """Portfolio measures before and after transaction costs."""
    return pd.DataFrame({
        "Gross": performance(bt["gross"], data["mkt"], data["rf"]),
        "Net of costs": performance(bt["net"], data["mkt"], data["rf"]),
    })


def average_turnover(bt):
    """Average turnover per year."""
    return bt["turnover"].sum() / (len(bt) / 12)


def inflation_regime(cpi, index, threshold=INFL_THRESHOLD):
    """Year-on-year CPI inflation and a flag for months above the threshold."""
    infl = cpi.pct_change(12, fill_method=None).reindex(index)
    return infl, infl > threshold


def regime_table(results, high_infl):
    """Average annualised return in high- and low-inflation months."""
    regime = np.where(high_infl, "High inflation", "Low inflation")
    return (results[["portfolio", "energy", "food", "mkt"]]
            .groupby(regime).mean() * 12).T


def episode_table(results, episodes=EPISODES):
    """Cumulative return in the inflation episodes that lie inside the sample."""
    inside = {name: (a, b) for name, (a, b) in episodes.items()
              if results.index[0] <= pd.Timestamp(a) + pd.offsets.MonthEnd(0)
              and pd.Timestamp(b) <= results.index[-1]}
    return pd.DataFrame({
        name: (1 + results.loc[a:b, ["portfolio", "energy", "food", "mkt"]]).prod() - 1
        for name, (a, b) in inside.items()
    })


# ---------- 5) Implementation with investable ETFs (section 13) ----------
def etf_comparison(data, etf, w_energy, freq=REBAL_FREQ, tc=TC):
    """
    Same weights and rebalancing rule applied to XLE and XLP, next to the French
    portfolios over the months both have. Nothing is recalibrated.
    """
    W = np.array([w_energy, 1 - w_energy])
    comp = pd.concat([data[["energy", "food"]], etf], axis=1, join="inner")
    if len(comp) < 24:
        raise ValueError("The sample and the ETF history share fewer than 24 months.")

    tracking = pd.DataFrame({
        "Energy (French vs. XLE)": [comp["energy"].corr(comp["energy_etf"]),
                                    comp["energy"].mean() * 12, comp["energy_etf"].mean() * 12,
                                    (comp["energy_etf"] - comp["energy"]).std() * np.sqrt(12)],
        "Food (French vs. XLP)":   [comp["food"].corr(comp["food_etf"]),
                                    comp["food"].mean() * 12, comp["food_etf"].mean() * 12,
                                    (comp["food_etf"] - comp["food"]).std() * np.sqrt(12)],
    }, index=["Correlation", "Annualised return French", "Annualised return ETF", "Tracking error"])

    bt_etf = portfolio_returns(comp[["energy_etf", "food_etf"]], W, freq, tc)
    bt_fr  = portfolio_returns(comp[["energy", "food"]], W, freq, tc)
    mkt_c, rf_c = data.loc[comp.index, "mkt"], data.loc[comp.index, "rf"]

    impl_table = pd.DataFrame({
        "Portfolio (French data)": performance(bt_fr["net"],  mkt_c, rf_c),
        "Portfolio (ETFs)":        performance(bt_etf["net"], mkt_c, rf_c),
        "Market":                  performance(mkt_c,         mkt_c, rf_c),
    })
    curves = pd.DataFrame({
        "Portfolio (French data)": cumulative(bt_fr["net"]),
        "Portfolio (ETFs)":        cumulative(bt_etf["net"]),
        "Market":                  cumulative(mkt_c),
    })
    return tracking, impl_table, curves
