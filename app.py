"""Streamlit app for the Inflation Portfolio Strategy (Group AK, 2270 Financial Modeling, Nova SBE).

Python loads the data and runs the notebook's calculations (strategy.py, dashboard.py).
The page itself is a React app in frontend/, shown full screen as a Streamlit component.
It sends the chosen assumptions back, and Python answers with fresh numbers.

Run locally with:  streamlit run app.py
"""
import json
import time
from pathlib import Path

import streamlit as st
import streamlit.components.v1 as components

import dashboard as d
import strategy as s

ROOT = Path(__file__).parent
GITHUB = "https://github.com/NovaSBEStudent72079/financial_modelling_application"

st.set_page_config(page_title="Inflation Portfolio Strategy", layout="wide", initial_sidebar_state="collapsed",
                   page_icon=str(ROOT / "static" / "favicon.png"))
st.html(f"<style>{(ROOT / 'assets' / 'frame.css').read_text()}</style>")
page = components.declare_component("ak_dashboard", path=str(ROOT / "frontend" / "dist"))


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


@st.cache_data(ttl="12h", show_spinner=False)
def notebook_check():
    return d.notebook_check(french())


FAILED = {}   # loader name -> (time of the failure, name of the error)


def error_of(loader, pause=120):
    """None when the loader works, else the name of its error. After a failure the source is left alone for two minutes."""
    name = loader.__name__
    if name in FAILED and time.time() - FAILED[name][0] < pause:
        return FAILED[name][1]
    try:
        loader()
    except Exception as error:
        FAILED[name] = (time.time(), type(error).__name__)
        return FAILED[name][1]
    FAILED.pop(name, None)
    return None


@st.cache_data(ttl="12h", show_spinner=False, max_entries=300)
def document(assumptions, with_cpi, etf_state):
    """The JSON for one set of assumptions. The flags are part of the cache key, so an outage is never stored as a result."""
    doc = d.build(french(), cpi() if with_cpi else None, json.loads(assumptions),
                  etfs() if etf_state == "loaded" else None,
                  None if etf_state in ("loaded", "off") else etf_state)
    return json.dumps({**doc, "check": notebook_check(), "github": GITHUB}, allow_nan=False, separators=(",", ":"))


# What the page last sent: {"a": assumptions, "etf": bool, "n": request number, "retry": bool}.
ask = st.session_state.get("dashboard") or {}
if ask.get("retry") and st.session_state.get("retried") != ask.get("n"):
    FAILED.clear()                     # "Try again" on the page asks the sources once more
    st.session_state["retried"] = ask.get("n")

try:
    with st.spinner("Loading market data"):
        french()
except Exception as error:
    payload = json.dumps({"error": f"The Kenneth French Data Library did not answer ({type(error).__name__})."})
else:
    etf_state = (error_of(etfs) or "loaded") if ask.get("etf") else "off"
    payload = document(json.dumps(d.normalise(ask.get("a")), sort_keys=True), error_of(cpi) is None, etf_state)

page(payload=payload, n=ask.get("n", 0), key="dashboard", default=None)
