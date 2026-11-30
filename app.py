"""Streamlit app for the Inflation Portfolio Strategy (Group AK, 2270 Financial Modeling, Nova SBE).

The page is a React app in frontend/, shown full screen as a Streamlit component.
Python loads the data, runs the notebook's calculations (strategy.py, dashboard.py)
and keeps both between page views (store.py). The page sends the chosen assumptions
and gets the numbers back.

While the data is still loading, the page gets a short status instead and asks again
a moment later. That way it can show what is happening from the first second.

Run locally with:  streamlit run app.py
"""
import json
import os
from pathlib import Path

import streamlit as st
import streamlit.components.v1 as components

import store

ROOT = Path(__file__).parent
EXTRA = {"github": "https://github.com/NovaSBEStudent72079/financial_modelling_application"}

st.set_page_config(page_title="Inflation Portfolio Strategy", layout="wide", initial_sidebar_state="collapsed",
                   page_icon=str(ROOT / "static" / "favicon.png"))
st.html(f"<style>{(ROOT / 'assets' / 'frame.css').read_text()}</style>")
page = components.declare_component("ak_dashboard", path=str(ROOT / "frontend" / "dist"))


def secret(name):
    """A value from the app's secrets or the environment. None when it is not set."""
    try:
        return st.secrets[name]
    except Exception:
        return os.environ.get(name)


def show(payload, n):
    """Hand the JSON to the page, together with the state of the data sources, and end this run."""
    page(payload=payload, n=n, live=json.dumps(store.live()), key="dashboard", default=None)
    st.stop()


# What the page last sent: {"a": assumptions, "n": request number} and, when they apply,
# "boot" (it has no numbers yet), "stage", "retry", "ping" and "warm" (pages worth preparing).
ask = st.session_state.get("dashboard")
ask = ask if isinstance(ask, dict) else {}
n = ask.get("n", 0)
if ask.get("retry") and st.session_state.get("retried") != n:
    store.retry()                                   # "Try again" on the page
    st.session_state["retried"] = n
store.configure(fred_key=secret("FRED_API_KEY"))    # optional, see the README
store.start()                                       # returns at once, the downloads run in the background
if ask.get("ping") and st.session_state.get("pinged") != n:
    store.ping()                                    # "Test connection" in the status menu, also in the background
    st.session_state["pinged"] = n

sources = store.statuses()
booting = not ask or bool(ask.get("boot"))
wait_for_cpi = booting and sources["cpi"] == "loading" and store.waited("cpi") < store.CPI_PATIENCE
if sources["french"] == "loading" or wait_for_cpi:
    show(json.dumps({"boot": True, "stage": "load", "sources": sources}), n)
if sources["french"] != "ready":
    show(json.dumps({"error": "The Kenneth French Data Library did not answer.", "detail": sources["french"], "sources": sources}), n)

import dashboard as d  # noqa: E402  pandas is loaded by now, the download imported it

request = json.dumps(d.normalise(ask.get("a")), sort_keys=True)
if booting and not store.cached(request) and ask.get("stage") != "build":
    show(json.dumps({"boot": True, "stage": "build", "sources": sources}), n)   # the page shows this step and asks again at once
payload = store.answer(request, EXTRA)
warm = ask.get("warm")
if isinstance(warm, list):
    store.prepare([json.dumps(d.normalise(a), sort_keys=True) for a in warm[:12]], EXTRA)
show(payload, n)
