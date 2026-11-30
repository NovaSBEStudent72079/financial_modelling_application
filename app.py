"""Streamlit app for the Inflation Portfolio Strategy (Group AK, 2270 Financial Modeling, Nova SBE).

Run locally with:  streamlit run app.py
"""
from pathlib import Path

import pandas as pd
import streamlit as st

import strategy as s
import ui

GITHUB = "https://github.com/NovaSBEStudent72079/financial_modelling_application"
FREQ = {"Monthly": "M", "Quarterly": "Q", "Annual": "A"}
VIEWS = ["Performance", "Inflation", "Weights and costs", "ETF implementation", "Method"]
PERIODS = ["Full sample", "In-sample", "Out-of-sample"]
FIRST_YEAR, LAST_YEAR = pd.Timestamp(s.START).year, pd.Timestamp(s.END).year
MIN_YEARS = 5      # shortest in-sample and out-of-sample period

# The notebook settings. "Reset" returns to these.
DEFAULTS = {"years": (FIRST_YEAR, LAST_YEAR), "split": pd.Timestamp(s.SPLIT).year, "freq": "Quarterly",
            "calibrated": True, "weight": None, "tc": round(s.TC * 10_000), "threshold": s.INFL_THRESHOLD * 100,
            "view": VIEWS[0], "period": PERIODS[0], "returns": "Gross", "log": True, "sectors": False}

st.set_page_config(page_title="Inflation Portfolio Strategy", layout="wide",
                   page_icon=str(Path(__file__).parent / "static" / "favicon.png"))
ui.load_css()

for name, value in DEFAULTS.items():
    st.session_state.setdefault(name, value)
    st.session_state[name] = st.session_state[name]     # keeps settings of views that are off screen


def reset():
    """Back to the notebook's assumptions. The open view and chart options stay as they are."""
    for name in ("years", "split", "freq", "calibrated", "weight", "tc", "threshold"):
        st.session_state[name] = DEFAULTS[name]


def keep_years_apart():
    """The sample needs room for an in-sample and an out-of-sample period."""
    first, last = st.session_state.years
    if last - first < 2 * MIN_YEARS:
        first = min(first, LAST_YEAR - 2 * MIN_YEARS)
        st.session_state.years = (first, first + 2 * MIN_YEARS)


# ---------- Data, loaded once and kept for 12 hours ----------
@st.cache_data(ttl="12h", show_spinner=False)
def french():
    return s.load_french()


@st.cache_data(ttl="12h", show_spinner=False)
def cpi():
    return s.load_cpi()


@st.cache_data(ttl="12h", show_spinner=False)
def etfs():
    return s.load_etfs()


def sample(first, last):
    return french().loc[f"{first}-01-01":f"{last}-12-31"]


@st.cache_data(ttl="12h", show_spinner=False)
def calibration(first, last, split, freq):
    return s.calibrate_weight(sample(first, last), f"{split}-12-31", freq)


try:
    with st.spinner("Loading returns from the Kenneth French Data Library"):
        french()
except Exception as error:
    ui.header("2270 Financial Modeling · Group AK · Nova SBE", "Inflation Portfolio Strategy", "")
    st.error(f"The Kenneth French Data Library did not answer ({type(error).__name__}). Try again in a moment.")
    st.button("Try again")
    st.stop()

# ---------- Sidebar: the assumptions ----------
with st.sidebar:
    st.html("<p class='ak-side-title'>Assumptions</p>")
    st.slider("Sample period", FIRST_YEAR, LAST_YEAR, key="years", on_change=keep_years_apart,
              help="January of the first year to December of the last. 2026 ends in June, as in the notebook.")
    first, last = st.session_state.years

    split_min, split_max = first + MIN_YEARS - 1, last - MIN_YEARS
    st.session_state.split = min(max(st.session_state.split, split_min), split_max)
    st.slider("In-sample ends", split_min, split_max, key="split",
              help="The weight is set on data up to December of this year. The years after it are the out-of-sample test.")

    st.segmented_control("Rebalancing", list(FREQ), key="freq", required=True,
                         help="How often the portfolio is reset to its target weights.")
    freq = FREQ[st.session_state.freq]

    with st.spinner("Setting the weight on in-sample data"):
        w_cal, vol_grid, mkt_vol, feasible = calibration(first, last, st.session_state.split, freq)

    st.toggle("Set the weight in-sample", key="calibrated",
              help="On: the highest energy weight whose in-sample volatility stays at or below the market's. "
                   "Off: choose the weight yourself.")
    if st.session_state.calibrated or st.session_state.weight is None:
        st.session_state.weight = round(w_cal * 100)
    st.slider("Energy weight", 0, 100, key="weight", format="%d%%", disabled=st.session_state.calibrated)
    w = st.session_state.weight / 100
    ui.weight_bar(w)

    st.slider("Transaction costs", 0, 50, key="tc", format="%d bps",
              help="Charged on the amount traded at every rebalancing date. 10 bps = 0.10%.")
    st.slider("High-inflation threshold", 2.0, 10.0, step=0.5, key="threshold", format="%.1f%%",
              help="A month counts as high inflation when year-on-year CPI inflation is above this value.")
    st.button("Reset to notebook settings", on_click=reset, width="stretch")

# ---------- Backtest with the current settings ----------
data = sample(first, last)
split = f"{st.session_state.split}-12-31"
tc, threshold = st.session_state.tc / 10_000, st.session_state.threshold / 100
bt, results = s.run_backtest(data, w, freq, tc)
ins, oos = s.split_sample(data, split)

try:
    infl, high = s.inflation_regime(cpi(), data.index, threshold)
except Exception:
    infl = high = None      # FRED is down: the inflation views say so, the rest still works

ui.header("2270 Financial Modeling · Group AK · Nova SBE", "Inflation Portfolio Strategy",
          "Energy and food stocks at fixed weights. Change an assumption on the left and compare the result with the market.")
ui.facts([("energy", f"{w:.0%}"), ("food", f"{1 - w:.0%}"), ("rebalancing", st.session_state.freq),
          ("per unit traded", f"{st.session_state.tc} bps"),
          ("sample", f"{ui.month(data.index[0])} to {ui.month(data.index[-1])}"),
          ("end of in-sample period", ui.month(ins.index[-1]))])
st.segmented_control("View", VIEWS, key="view", required=True, label_visibility="collapsed")


# ---------- Views ----------
def performance_view():
    with st.container(horizontal=True, key="filters"):
        st.segmented_control("Period", PERIODS, key="period", required=True, label_visibility="collapsed")
        st.segmented_control("Returns", ["Gross", "Net of costs"], key="returns", required=True,
                             label_visibility="collapsed")
    period, net = st.session_state.period, st.session_state.returns != "Gross"
    index = {"Full sample": data.index, "In-sample": ins.index, "Out-of-sample": oos.index}[period]
    r = (results.assign(portfolio=bt["net"]) if net else results).loc[index]
    perf = s.performance_table(r)
    p, m = perf["Portfolio"], perf["Market"]

    tiles = [("Annualised return", ui.pct(p["Annualised return"]),
              f"{ui.pp(p['Annualised return'] - m['Annualised return'])} vs market"),
             ("Volatility", ui.pct(p["Annualised volatility"]), f"Market {ui.pct(m['Annualised volatility'])}"),
             ("Sharpe ratio", ui.num(p["Sharpe ratio"]), f"Market {ui.num(m['Sharpe ratio'])}"),
             ("Alpha", ui.pct(p["Alpha (annualised)"]), f"t-statistic {ui.num(p['t-stat alpha'])}"),
             ("Beta", ui.num(p["Beta"]), "Not annualised"),
             ("Information ratio", ui.num(p["Information ratio"]), f"Tracking error {ui.pct(p['Tracking error'])}")]
    ui.tiles(tiles)

    with st.container(key="card_growth"):
        bands = f" Grey bands are months with CPI inflation above {threshold * 100:g}%." if high is not None else ""
        ui.heading("Growth of 1 invested",
                   f"{period}, {ui.month(index[0])} to {ui.month(index[-1])}, "
                   f"{'net of' if net else 'before'} transaction costs. Every line starts at 1.{bands}")
        with st.container(horizontal=True):
            st.toggle("Log scale", key="log")
            st.toggle("Show sectors", key="sectors")
        lines = {"Portfolio": s.cumulative(r["portfolio"]), "Market": s.cumulative(r["mkt"])}
        if st.session_state.sectors:
            lines |= {"Energy": s.cumulative(r["energy"]), "Food": s.cumulative(r["food"])}
        ui.line_chart(lines, shade=None if high is None else high.loc[index], shade_label="High inflation",
                      log=st.session_state.log, key="growth")

    with st.container(key="card_measures"):
        ui.heading("Performance measures", f"{period}, monthly returns. Benchmark: US market from the Kenneth French Data Library.")
        ui.table(perf, first="Measure")
        ui.note("Means are annualised with × 12, standard deviations with × √12. Alpha and beta come from a regression "
                "of portfolio excess returns on market excess returns. Alpha is annualised, beta is not. "
                "For the market itself, tracking error and information ratio are not defined.")


def inflation_view():
    if infl is None:
        st.warning("FRED did not answer, so the inflation views are not available right now. Everything else still works.")
        return
    regimes = s.regime_table(results, high)
    names = {"portfolio": "Portfolio", "energy": "Energy", "food": "Food", "mkt": "Market"}
    if "High inflation" not in regimes or "Low inflation" not in regimes:
        ui.note("With this threshold every month falls into one regime, so there is nothing to compare. Move the threshold.")
        return

    gap = regimes.loc["portfolio", "High inflation"] - regimes.loc["mkt", "High inflation"]
    tiles = [("High-inflation months", f"{int(high.sum())} of {len(high)}", f"{high.mean():.1%} of the sample"),
             ("Portfolio, high inflation", ui.pct(regimes.loc["portfolio", "High inflation"]), "Average annualised return"),
             ("Market, high inflation", ui.pct(regimes.loc["mkt", "High inflation"]), "Average annualised return"),
             ("Difference", ui.pp(gap), "Portfolio minus market")]
    ui.tiles(tiles)

    with st.container(key="card_cpi"):
        ui.heading("US CPI inflation, year on year",
                   "The regimes are used to judge the results afterwards. They are never a trading signal.")
        ui.inflation_chart(infl, threshold, high, key="cpi")

    left, right = st.columns([5, 4])
    with left, st.container(key="card_regimes"):
        ui.heading("Average annualised return by regime", "Gross returns over the whole sample.")
        ui.regime_chart(regimes, key="regimes")
    with right, st.container(key="card_episodes"):
        ui.heading("In numbers")
        ui.table(regimes.rename(index=names), first="Average return", keys=False, percent_all=True)
        episodes = s.episode_table(results)
        if not episodes.empty:
            ui.table(episodes.rename(index=names), first="Cumulative return", keys=False, percent_all=True)
        else:
            ui.note("Neither inflation episode (1973–1981, 2021–2022) lies inside this sample.")


def weights_view():
    left, right = st.columns(2)
    with left, st.container(key="card_weight"):
        ui.heading("How the weight is set",
                   "The highest energy weight whose in-sample volatility stays at or below the market's.")
        ui.calibration_chart(vol_grid, mkt_vol, w, key="calibration")
        rule = (f"The rule gives {w_cal:.0%} energy on data from {ui.month(ins.index[0])} to {ui.month(ins.index[-1])}."
                if feasible else
                "No weight keeps volatility at or below the market's in this period, so the rule falls back "
                f"to the lowest-volatility weight, {w_cal:.0%} energy.")
        ui.note(rule + ("" if st.session_state.calibrated else f" You have set {w:.0%} by hand."))

    with right, st.container(key="card_costs"):
        ui.heading("Transaction costs",
                   f"{st.session_state.tc} bps on the amount traded at each rebalancing date. "
                   f"Average turnover is {s.average_turnover(bt):.1%} a year.")
        ui.table(s.cost_table(bt, data), first="Full sample", keys=False)

    with st.container(key="card_frequency"):
        ui.heading("Rebalancing frequency", f"Same weight ({w:.0%} energy), three rules, net of costs, full sample.")
        rows = {}
        for label, code in FREQ.items():
            run = s.portfolio_returns(data[["energy", "food"]], [w, 1 - w], code, tc)
            measures = s.performance(run["net"], data["mkt"], data["rf"])
            rows[label] = pd.concat([pd.Series({"Turnover per year": s.average_turnover(run)}),
                                     measures[["Annualised return", "Annualised volatility", "Sharpe ratio", "Max drawdown"]]])
        ui.table(pd.DataFrame(rows), first="Net of costs", keys=False)


def etf_view():
    if data.index[-1] < pd.Timestamp(s.ETF_START) + pd.DateOffset(years=2):
        with st.container(key="card_etf"):
            ui.heading("No ETF history in this sample",
                       "XLE and XLP started trading in December 1998. Move the end of the sample past 2000 to compare.")
        return
    try:
        with st.spinner("Loading XLE and XLP from Yahoo Finance"):
            tracking, impl, curves = s.etf_comparison(data, etfs(), w, freq, tc)
    except Exception as error:
        st.warning(f"Yahoo Finance did not answer ({type(error).__name__}). It often turns shared servers away. "
                   "The other views do not depend on it.")
        st.button("Try again")
        return

    with st.container(key="card_etf"):
        ui.heading("The same strategy with ETFs you can buy",
                   "The French industry portfolios cannot be bought. XLE (energy) and XLP (consumer staples) stand in "
                   f"for them, with the same weight and the same rebalancing rule, from {ui.month(curves.index[1])} "
                   f"to {ui.month(curves.index[-1])}. Net of transaction costs; ETF returns are also net of fund fees.")
        ui.line_chart({name: curves[name] for name in curves}, key="etf")

    left, right = st.columns([3, 2])
    with left, st.container(key="card_impl"):
        ui.heading("Performance measures")
        ui.table(impl, first="Measure")
    with right, st.container(key="card_tracking"):
        ui.heading("How closely the ETFs track")
        short = {"Energy (French vs. XLE)": "Energy vs. XLE", "Food (French vs. XLP)": "Food vs. XLP"}
        ui.table(tracking.rename(columns=short), first="French vs. ETF", keys=False)
        ui.note("XLP covers all consumer staples: food, beverages, tobacco and household products.")


def method_view():
    with st.container(key="card_method"):
        ui.heading("What the app does")
        st.markdown(f"""
The app reruns the backtest from the group's notebook with the settings in the sidebar.
`strategy.py` holds the notebook's functions without changes, so with the notebook settings
the app shows the notebook's numbers.

**Data**

- Kenneth French Data Library, through `pandas_datareader`: 49 Industry Portfolios (Oil and Food, value-weighted, monthly) and the Fama/French factors (market return and 1-month T-bill).
- FRED, through `pandas_datareader`: CPIAUCSL, the US consumer price index.
- Yahoo Finance, through `yfinance`: XLE and XLP, closing prices adjusted for dividends and splits.
- Sample: {s.START[:7]} to {s.END[:7]}, monthly. Returns include dividends.

**Calculation**

- Weights drift with returns between rebalancing dates and are reset to target at each one. Costs are charged on the amount traded.
- The weight for a month uses information up to the month before. The weight rule only sees the in-sample period.
- Annualised return is the mean monthly return × 12, volatility the monthly standard deviation × √12. The Sharpe ratio uses returns above the T-bill.
- Alpha and beta come from a regression of portfolio excess returns on market excess returns. Alpha is annualised, beta is not.
- The information ratio is the annualised mean active return over the tracking error.

**Source and AI use**

Source code: [{GITHUB.removeprefix("https://")}]({GITHUB}). The app was written with Claude (Anthropic) as
coding assistant. A test in `tests/` runs the notebook's own cells and `strategy.py` on the same data
and compares every table.
""")

    with st.container(key="card_check"):
        ui.heading("Check against the notebook",
                   "Notebook settings, full sample, before costs. These are the numbers of section 9 in the notebook.")
        base = french()
        w0 = calibration(FIRST_YEAR, LAST_YEAR, DEFAULTS["split"], s.REBAL_FREQ)[0]
        check = s.performance_table(s.run_backtest(base, w0, s.REBAL_FREQ, s.TC)[1])
        ui.table(check.map(lambda x: "NaN" if pd.isna(x) else f"{x:.4f}"), first=f"{w0:.0%} energy")


{"Performance": performance_view, "Inflation": inflation_view, "Weights and costs": weights_view,
 "ETF implementation": etf_view, "Method": method_view}[st.session_state.view]()

st.html(f"<footer class='ak-footer'>Group AK · 2270 Financial Modeling · Nova SBE · "
        f"<a href='{GITHUB}' target='_blank' rel='noopener'>Source on GitHub</a></footer>")
