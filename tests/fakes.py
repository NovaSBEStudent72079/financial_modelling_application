"""Synthetic stand-ins for the three data hosts. For the tests only; the app never imports this file.

Builds payloads in the real file formats so pandas_datareader parses them with
its own code: two Kenneth French zip files, the FRED CSV, and a yfinance frame.
"""
import io
import zipfile

import numpy as np
import pandas as pd
import requests

INDUSTRIES = ("Agric,Food ,Soda ,Beer ,Smoke,Toys ,Fun  ,Books,Hshld,Clths,Hlth ,MedEq,Drugs,Chems,"
              "Rubbr,Txtls,BldMt,Cnstr,Steel,FabPr,Mach ,ElcEq,Autos,Aero ,Ships,Guns ,Gold ,Mines,"
              "Coal ,Oil  ,Util ,Telcm,PerSv,BusSv,Hardw,Softw,Chips,LabEq,Paper,Boxes,Trans,Whlsl,"
              "Rtail,Meals,Banks,Insur,RlEst,Fin  ,Other").split(",")

_rng = np.random.default_rng(7)
_months = pd.period_range("1926-07", "2026-09", freq="M")
_n = len(_months)

# annual inflation path with the two episodes the notebook looks at
_infl_year = pd.Series(0.022, index=_months)
_infl_year[(_months >= "1966-01") & (_months <= "1972-12")] = 0.042
_infl_year[(_months >= "1973-01") & (_months <= "1981-12")] = 0.092
_infl_year[(_months >= "1982-01") & (_months <= "1990-12")] = 0.041
_infl_year[(_months >= "2021-04") & (_months <= "2022-12")] = 0.071
_infl_m = _infl_year.values / 12 + _rng.normal(0, 0.0015, _n)

_rf = np.clip(0.0015 + 0.6 * _infl_year.values / 12 + _rng.normal(0, 0.0004, _n), 0, None)
_mkt_ex = _rng.normal(0.0062, 0.044, _n) - 2.0 * (_infl_m - _infl_m.mean())
_ind = {}
for name in INDUSTRIES:
    key = name.strip()
    beta = {"Oil": 0.83, "Food": 0.67}.get(key, _rng.uniform(0.7, 1.3))
    idio = {"Oil": 0.047, "Food": 0.032}.get(key, _rng.uniform(0.03, 0.06))
    tilt = {"Oil": 6.0, "Food": 1.5}.get(key, 0.0)          # energy gains when inflation runs hot
    _ind[name] = (_rf + beta * _mkt_ex + tilt * (_infl_m - _infl_m.mean())
                  + _rng.normal(0.0012, idio, _n))
_ind = pd.DataFrame(_ind, index=_months).clip(-0.6, 0.6)
_ind.loc[_months < "1963-07", "Soda "] = np.nan


def _zip(name, text):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(name, text.replace("\n", "\r\n"))
    return buf.getvalue()


def _industry_zip():
    def table(df, title, fmt="{:7.2f}"):
        lines = ["  " + title, "," + ",".join(df.columns)]
        for idx, row in zip(df.index, df.values):
            lines.append(idx + "," + ",".join(fmt.format(-99.99 if np.isnan(v) else v) for v in row))
        return "\n".join(lines)

    monthly = (_ind * 100).round(2)
    monthly.index = [p.strftime("%Y%m") for p in _months]
    annual = ((1 + _ind.fillna(0)).groupby(_months.year).prod() - 1) * 100
    annual.index = [f"  {y}" for y in annual.index]
    head = ("This file was created by CMPT_IND_RETS using the 202609 CRSP database.\n"
            "It contains value- and equal-weighted returns for 49 industry portfolios.\n"
            "The portfolios are constructed at the end of June.\n"
            "The annual returns are from January to December.\n"
            "Missing data are indicated by -99.99 or -999.")
    parts = [head,
             table(monthly, "Average Value Weighted Returns -- Monthly"),
             table(monthly * 1.02, "Average Equal Weighted Returns -- Monthly"),
             table(annual, "Average Value Weighted Returns -- Annual"),
             table(annual * 1.02, "Average Equal Weighted Returns -- Annual")]
    return _zip("49_Industry_Portfolios.csv", "\n\n".join(parts) + "\n\nCopyright 2026 Eugene F. Fama and Kenneth R. French\n")


def _factor_zip():
    ff = pd.DataFrame({"Mkt-RF": _mkt_ex, "SMB": _rng.normal(0.002, 0.03, _n),
                       "HML": _rng.normal(0.003, 0.03, _n), "RF": _rf}, index=_months) * 100
    rows = ["{},{:8.2f},{:8.2f},{:8.2f},{:8.2f}".format(p.strftime("%Y%m"), *v) for p, v in zip(_months, ff.round(2).values)]
    ann = ff.groupby(_months.year).sum()
    arows = ["  {},{:8.2f},{:8.2f},{:8.2f},{:8.2f}".format(y, *v) for y, v in zip(ann.index, ann.values)]
    text = ("This file was created by CMPT_ME_BEME_RETS using the 202609 CRSP database.\n"
            "The 1-month TBill rate data until 202405 are from Ibbotson Associates.\n\n"
            ",Mkt-RF,SMB,HML,RF\n" + "\n".join(rows) + "\n\n"
            " Annual Factors: January-December \n,Mkt-RF,SMB,HML,RF\n" + "\n".join(arows) + "\n\n"
            "Copyright 2026 Eugene F. Fama and Kenneth R. French\n")
    return _zip("F-F_Research_Data_Factors.csv", text)


def _cpi_csv():
    level = 10.0 * np.cumprod(1 + _infl_m)
    dates = _months.to_timestamp(how="start")
    keep = dates >= "1947-01-01"
    return ("observation_date,CPIAUCSL\n" + "\n".join(
        f"{d:%Y-%m-%d},{v:.3f}" for d, v in zip(dates[keep], level[keep])) + "\n").encode()


_PAYLOADS = {"49_Industry_Portfolios": _industry_zip(), "F-F_Research_Data_Factors": _factor_zip(),
             "fredgraph": _cpi_csv()}


class _Response:
    status_code = 200
    encoding = "utf-8"

    def __init__(self, content, url):
        self.content, self.url = content, url
        self.text = content.decode("utf-8", "ignore")

    def raise_for_status(self):
        return None

    def close(self):
        return None


def _fake_get(self, url, **kwargs):
    for key, payload in _PAYLOADS.items():
        if key in url:
            return _Response(payload, url)
    raise requests.ConnectionError(f"offline test kit: no payload for {url}")


def fake_download(tickers, start=None, end=None, **kwargs):
    """Daily closes whose month-end returns follow the French sectors plus tracking noise."""
    src = {"XLE": "Oil  ", "XLP": "Food "}
    days = pd.bdate_range("1998-12-22", "2026-09-30")
    rng = np.random.default_rng(11)
    cols = {}
    for t in sorted(tickers):
        noise = {"XLE": 0.011, "XLP": 0.024}[t]
        m = (_ind[src[t]] + rng.normal(0, noise, _n)).clip(-0.6, 0.6)
        m.index = _months.to_timestamp(how="end").normalize()
        per_day = np.log1p(m.reindex(days.to_period("M").to_timestamp(how="end").normalize()).values)
        per_day = per_day / pd.Series(1, index=days).groupby(days.to_period("M")).transform("sum").values
        cols[("Close", t)] = 25 * np.exp(np.cumsum(per_day))
        cols[("Volume", t)] = 1_000_000.0
    px = pd.DataFrame(cols, index=days)
    px.columns = pd.MultiIndex.from_tuples(px.columns, names=["Price", "Ticker"])
    px.index.name = "Date"
    if start is not None:
        px = px[px.index >= pd.Timestamp(start)]
    if end is not None:
        px = px[px.index < pd.Timestamp(end)]
    return px


def install():
    import yfinance as yf
    requests.Session.get = _fake_get
    yf.download = fake_download
