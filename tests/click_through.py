"""Opens every view of the app with a range of settings and fails on any error.

Runs offline on the synthetic data in fakes.py.  Usage: python tests/click_through.py
"""
import os
import re
import sys
from pathlib import Path

import fakes

fakes.install()
from streamlit.testing.v1 import AppTest

repo = Path(__file__).resolve().parent.parent
os.chdir(repo)
at = AppTest.from_file(str(repo / "app.py"), default_timeout=60).run()
problems = []


def check(label):
    found = [e.value[:300] for e in at.exception] + [e.value[:200] for e in at.error] + [w.value[:200] for w in at.warning]
    tiles = [m for h in at.get("html") for m in re.findall(r"ak-tile-value[^>]*>([^<]*)<", h.proto.body)][:3]
    print(f"{label:<40} {'ok' if not found else 'PROBLEM'}  {tiles}")
    problems.extend((label, text) for text in found)


def view(name):
    at.segmented_control(key="view").set_value(name).run()


check("notebook settings")
for name in ["Inflation", "Weights and costs", "ETF implementation", "Method", "Performance"]:
    view(name)
    check(f"view: {name}")

at.segmented_control(key="period").set_value("Out-of-sample").run()
at.segmented_control(key="returns").set_value("Net of costs").run()
at.toggle(key="sectors").set_value(True).run()
at.toggle(key="log").set_value(False).run()
check("out-of-sample, net, sectors, linear")

at.toggle(key="calibrated").set_value(False).run()
for weight in (0, 100, 64):
    at.slider(key="weight").set_value(weight).run()
    check(f"energy weight {weight}%")
for freq in ("Monthly", "Annual"):
    at.segmented_control(key="freq").set_value(freq).run()
    check(f"rebalancing: {freq}")
at.slider(key="tc").set_value(50).run()
check("costs 50 bps")

view("Inflation")
for threshold in (10.0, 2.0):
    at.slider(key="threshold").set_value(threshold).run()
    check(f"threshold {threshold}%")

for years in ((1960, 1990), (2016, 2026)):
    at.slider(key="years").set_value(years).run()
    for name in ("Inflation", "ETF implementation", "Weights and costs", "Performance"):
        view(name)
        check(f"sample {years[0]}-{years[1]}: {name}")

at.button[0].click().run()
check("after reset")
assert at.session_state["years"] == (1960, 2026) and at.session_state["split"] == 1994 and at.session_state["tc"] == 10

print("\nno errors" if not problems else f"\n{len(problems)} problem(s): {problems}")
sys.exit(1 if problems else 0)
