"""Look of the app: colours, HTML pieces and Plotly charts. No calculations here."""
from html import escape
from pathlib import Path

import numpy as np
import pandas as pd
import plotly.graph_objects as go
import streamlit as st

# Nova SBE brand colours on white. The market is the neutral reference line.
BLUE, RED, ORANGE, BURGUNDY, INK = "#009BD0", "#E42313", "#EB6012", "#8C1567", "#1A1A1A"
TEXT, MUTED, BORDER, GRID = "#111111", "#5F5F5F", "#E3E3E3", "#EFEFEF"
FONT = "Nunito, -apple-system, 'Segoe UI', sans-serif"
COLOURS = {"Portfolio": BLUE, "Market": INK, "Energy": ORANGE, "Food": BURGUNDY,
           "Portfolio (French data)": BLUE, "Portfolio (ETFs)": RED}
PLOT_CONFIG = {"displayModeBar": False, "scrollZoom": False, "doubleClick": False, "showTips": False}

PERCENT_ROWS = {"Annualised return", "Annualised volatility", "Alpha (annualised)", "Tracking error",
                "Max drawdown", "Annualised return French", "Annualised return ETF",
                "High inflation", "Low inflation", "Turnover per year"}


# ---------- Text ----------
def pct(x, digits=2):
    return "n/a" if pd.isna(x) else f"{round(x * 100, digits) + 0.0:.{digits}f}%"


def num(x, digits=2):
    return "n/a" if pd.isna(x) else f"{round(x, digits) + 0.0:.{digits}f}"


def pp(x, digits=2):
    """Signed difference in percentage points."""
    return f"{x * 100:+.{digits}f} pp"


def month(date):
    return f"{date:%Y-%m}"


# ---------- HTML pieces ----------
def load_css():
    st.html(f"<style>{(Path(__file__).parent / 'assets' / 'style.css').read_text()}</style>")


def header(eyebrow, title, lead):
    st.html(f"<header class='ak-header'><p class='ak-eyebrow'>{escape(eyebrow)}</p>"
            f"<h1>{escape(title)}</h1><p class='ak-lead'>{escape(lead)}</p></header>")


def heading(title, text=""):
    body = f"<p>{escape(text)}</p>" if text else ""
    st.html(f"<div class='ak-heading'><h2>{escape(title)}</h2>{body}</div>")


def note(text):
    st.html(f"<p class='ak-note'>{escape(text)}</p>")


def facts(items):
    """One line of settings, so a screenshot shows what the numbers rest on."""
    chips = "".join(f"<span><b>{escape(v)}</b> {escape(k)}</span>" for k, v in items)
    st.html(f"<div class='ak-facts'>{chips}</div>")


def tiles(items):
    """A row of headline numbers: (label, value, small print). The row wraps on narrow screens."""
    body = "".join(f"<div class='ak-tile'><p class='ak-tile-label'>{escape(label)}</p>"
                   f"<p class='ak-tile-value'>{escape(value)}</p><p class='ak-tile-sub'>{escape(sub)}</p></div>"
                   for label, value, sub in items)
    st.html(f"<div class='ak-tiles-wrap'><div class='ak-tiles n{len(items)}'>{body}</div></div>")


def weight_bar(w_energy):
    e, f = round(w_energy * 100), round((1 - w_energy) * 100)
    st.html(f"<div class='ak-weights'><div class='ak-weights-bar'>"
            f"<i style='flex:{max(e, 0.001)};background:{ORANGE}'></i>"
            f"<i style='flex:{max(f, 0.001)};background:{BURGUNDY}'></i></div>"
            f"<div class='ak-weights-legend'><span><i style='background:{ORANGE}'></i>Energy <b>{e}%</b></span>"
            f"<span><i style='background:{BURGUNDY}'></i>Food <b>{f}%</b></span></div></div>")


def table(df, first="", digits=2, keys=True, percent_all=False):
    """Plain HTML table. Column heads carry the colour key of their chart line."""
    def cell(label, x):
        if isinstance(x, str):
            return x
        return pct(x, digits) if percent_all or label in PERCENT_ROWS else num(x, digits)

    def head(col):
        key = f"<i class='ak-key' style='background:{COLOURS[col]}'></i>" if keys and col in COLOURS else ""
        return f"<th>{key}{escape(str(col))}</th>"

    rows = "".join(
        f"<tr><th scope='row'>{escape(str(label))}</th>"
        + "".join(f"<td>{escape(cell(label, x))}</td>" for x in row) + "</tr>"
        for label, row in zip(df.index, df.values))
    st.html(f"<div class='ak-table-wrap'><table class='ak-table'><thead><tr><th>{escape(first)}</th>"
            f"{''.join(head(c) for c in df.columns)}</tr></thead><tbody>{rows}</tbody></table></div>")


# ---------- Charts ----------
def _layout(height, right=24, **extra):
    axis = dict(showline=True, linecolor=BORDER, linewidth=1, tickfont=dict(color=MUTED, size=12),
                zeroline=False, fixedrange=True, title_font=dict(color=MUTED, size=12))
    layout = dict(
        height=height, margin=dict(l=52, r=right, t=44, b=36),
        font=dict(family=FONT, size=13, color=TEXT),
        paper_bgcolor="rgba(0,0,0,0)", plot_bgcolor="rgba(0,0,0,0)",
        hovermode="x unified", dragmode=False,
        hoverlabel=dict(bgcolor="#FFFFFF", bordercolor=BORDER, font=dict(family=FONT, size=13, color=TEXT)),
        legend=dict(orientation="h", x=0, y=1.02, xanchor="left", yanchor="bottom", itemclick=False,
                    itemdoubleclick=False, font=dict(size=13, color=TEXT), bgcolor="rgba(0,0,0,0)"),
        xaxis=dict(axis, showgrid=False, ticks="outside", ticklen=4, tickcolor=BORDER,
                   showspikes=True, spikemode="across", spikethickness=1, spikecolor="#9B9B9B", spikedash="solid"),
        yaxis=dict(axis, showline=False, showgrid=True, gridcolor=GRID, gridwidth=1, automargin=True),
        transition=dict(duration=240, easing="cubic-in-out"),
    )
    layout.update(extra)
    return layout


def _bands(flag):
    """Merge neighbouring flagged months into (start, end) spans."""
    spans, start, last = [], None, None
    for date, on in flag.items():
        if on and start is None:
            start = date - pd.offsets.MonthEnd(1)
        if not on and start is not None:
            spans.append((start, last))
            start = None
        last = date
    if start is not None:
        spans.append((start, last))
    return spans


def _shade(fig, flag, label):
    for i, (a, b) in enumerate(_bands(flag)):
        fig.add_shape(type="rect", xref="x", yref="paper", x0=a, x1=b, y0=0, y1=1,
                      fillcolor="rgba(26,26,26,0.09)", line_width=0, layer="below",
                      name=label, showlegend=i == 0, legendgroup="bands")


def _log_ticks(lo, hi):
    steps = [1] if hi / lo >= 300 else [1, 2, 5]
    ticks = [m * 10.0 ** e for e in range(-3, 7) for m in steps]
    return [t for t in ticks if lo * 0.999 <= t <= hi * 1.001]


def line_chart(lines, shade=None, shade_label="", log=False, height=400, value=",.2f", key=None):
    """Lines over time with a crosshair tooltip, a legend and labels at the line ends."""
    fig = go.Figure()
    for name, s in lines.items():
        fig.add_trace(go.Scatter(
            x=s.index, y=s.values, name=name, mode="lines",
            line=dict(color=COLOURS[name], width=2, shape="linear"),
            hovertemplate=f"<b>%{{y:{value}}}</b>  {name}<extra></extra>"))
    if shade is not None and shade.any():
        _shade(fig, shade, shade_label)

    # label a line end only where it has room; the legend and tooltip carry the rest
    lo, hi = min(s.min() for s in lines.values()), max(s.max() for s in lines.values())
    scale = np.log10 if log else (lambda v: v)
    span = (scale(hi) - scale(lo)) or 1.0
    spot = {n: (scale(s.iloc[-1]) - scale(lo)) / span * (height - 90) for n, s in lines.items()}
    order = sorted(spot, key=spot.get)
    tight = {n for a, b in zip(order, order[1:]) if spot[b] - spot[a] < 18 for n in (a, b)}
    for name, s in lines.items():
        fig.add_trace(go.Scatter(
            x=[s.index[-1]], y=[s.iloc[-1]], mode="markers" if name in tight else "markers+text",
            text=[name], textposition="middle right", textfont=dict(color=TEXT, size=13),
            marker=dict(size=10, color=COLOURS[name], line=dict(color="#FFFFFF", width=2)),
            cliponaxis=False, hoverinfo="skip", showlegend=False))

    longest = max((len(n) for n in lines if n not in tight), default=0)
    fig.update_layout(_layout(height, right=24 + round(longest * 7.4)))
    first, last = min(s.index[0] for s in lines.values()), max(s.index[-1] for s in lines.values())
    fig.update_xaxes(hoverformat="%b %Y", range=[first, last + (last - first) * 0.012])
    if log:
        ticks = _log_ticks(lo, hi)
        fig.update_yaxes(type="log", tickmode="array", tickvals=ticks, ticktext=[f"{t:,.6g}" for t in ticks])
    st.plotly_chart(fig, width="stretch", theme=None, config=PLOT_CONFIG, key=key)


def inflation_chart(infl, threshold, high, key=None):
    """Year-on-year CPI inflation with the threshold that defines a high-inflation month."""
    fig = go.Figure(go.Scatter(x=infl.index, y=infl.values * 100, mode="lines", name="CPI inflation",
                               line=dict(color=INK, width=2),
                               hovertemplate="<b>%{y:.1f}%</b>  CPI inflation<extra></extra>"))
    if high.any():
        _shade(fig, high, "High inflation")
    fig.add_hline(y=threshold * 100, line=dict(color=RED, width=1.5, dash="dash"))
    fig.add_annotation(x=0, xref="paper", y=threshold * 100, text=f"Threshold {threshold * 100:g}%",
                       xanchor="left", yanchor="bottom", xshift=6, yshift=2, showarrow=False,
                       font=dict(color=TEXT, size=12), bgcolor="rgba(255,255,255,0.8)")
    fig.update_layout(_layout(300))
    fig.update_xaxes(hoverformat="%b %Y")
    fig.update_yaxes(ticksuffix="%")
    st.plotly_chart(fig, width="stretch", theme=None, config=PLOT_CONFIG, key=key)


def regime_chart(regimes, key=None):
    """Average annualised return per regime, one bar per asset."""
    names = {"portfolio": "Portfolio", "mkt": "Market", "energy": "Energy", "food": "Food"}
    fig = go.Figure()
    for row, name in names.items():
        fig.add_trace(go.Bar(x=list(regimes.columns), y=regimes.loc[row].values * 100, name=name,
                             marker=dict(color=COLOURS[name], line=dict(color="#FFFFFF", width=2)),
                             hovertemplate=f"<b>%{{y:.2f}}%</b>  {name}<extra></extra>"))
    fig.update_layout(_layout(330, barmode="group", bargap=0.5, bargroupgap=0, barcornerradius=4))
    fig.update_xaxes(showspikes=False, ticks="")
    fig.update_yaxes(ticksuffix="%", zeroline=True, zerolinecolor=BORDER, zerolinewidth=1)
    st.plotly_chart(fig, width="stretch", theme=None, config=PLOT_CONFIG, key=key)


def calibration_chart(vol_grid, mkt_vol, w_used, key=None):
    """In-sample volatility for every energy weight, the market's volatility and the weight in use."""
    x, y = vol_grid.index.values * 100, vol_grid.values * 100
    fig = go.Figure(go.Scatter(x=x, y=y, mode="lines", name="Portfolio volatility",
                               line=dict(color=BLUE, width=2),
                               hovertemplate="<b>%{y:.2f}%</b>  volatility<extra></extra>"))
    fig.add_trace(go.Scatter(x=[x[0], x[-1]], y=[mkt_vol * 100] * 2, mode="lines", name="Market volatility",
                             line=dict(color=INK, width=1.5, dash="dash"), hoverinfo="skip"))
    used = float(np.interp(w_used * 100, x, y))
    fig.add_trace(go.Scatter(x=[w_used * 100], y=[used], mode="markers+text", name="Weight in use",
                             text=[f"{w_used * 100:.0f}% energy"], textposition="top left",
                             textfont=dict(color=TEXT, size=13), hoverinfo="skip", showlegend=False,
                             marker=dict(size=11, color=BLUE, line=dict(color="#FFFFFF", width=2))))
    fig.update_layout(_layout(340))
    fig.update_xaxes(ticksuffix="%", title_text="Energy weight", title_standoff=10, hoverformat=".0f")
    fig.update_yaxes(ticksuffix="%")
    st.plotly_chart(fig, width="stretch", theme=None, config=PLOT_CONFIG, key=key)
