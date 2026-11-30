# Inflation Portfolio Strategy

Streamlit app for the group assignment in 2270 Financial Modeling at Nova SBE, Group AK.

The app reruns the backtest from our notebook with assumptions you can change, and shows the result next to the market benchmark.

- Live app: add the Streamlit link here after deployment
- Source: https://github.com/NovaSBEStudent72079/financial_modelling_application

## What you can change

| Assumption | Notebook setting |
|---|---|
| Sample period | 1960-01 to 2026-06 |
| End of the in-sample period | 1994-12 |
| Energy weight | set in-sample: the highest weight whose volatility stays at or below the market's |
| Rebalancing | quarterly (monthly and annual also available) |
| Transaction costs | 10 bps per unit traded |
| High-inflation threshold | 5% year-on-year CPI inflation |

The views show cumulative performance against the market (both starting at 1), annualised return, volatility, Sharpe ratio, alpha, beta and information ratio, returns in high and low inflation, the effect of costs and rebalancing, and the same strategy with the ETFs XLE and XLP.

## Run it locally

Python 3.12 or 3.13.

```
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
streamlit run app.py
```

The app opens at http://localhost:8501. It needs internet access, because the data comes from the sources below at run time. The repository holds no data files.

## Deploy on Streamlit Community Cloud

1. Sign in at https://share.streamlit.io with the GitHub account that owns this repository.
2. Create app, then "Deploy a public app from GitHub". Repository `NovaSBEStudent72079/financial_modelling_application`, branch `main`, main file `app.py`.
3. Under "Advanced settings" choose Python 3.13, then deploy.

## Files

| File | Purpose |
|---|---|
| `app.py` | The page: sidebar, views, caching |
| `strategy.py` | Data loading, backtest and performance measures, taken from the notebook |
| `ui.py` | Charts, tables and other page elements |
| `assets/style.css` | Page styles |
| `.streamlit/config.toml` | Theme and server settings |
| `static/` | Font and icon |
| `tests/` | Checks described below |

## Data

| Source | Series | Access |
|---|---|---|
| Kenneth French Data Library | 49 Industry Portfolios (Oil, Food; value-weighted, monthly), Fama/French factors (market return, 1-month T-bill) | `pandas_datareader` |
| FRED | CPIAUCSL, US consumer price index | `pandas_datareader` |
| Yahoo Finance | XLE and XLP, adjusted closing prices | `yfinance` |

## Consistency with the notebook

`strategy.py` contains the functions of section 6 of the notebook without changes and follows the notebook's cells for data, weight, backtest and tables. The notebook itself is submitted through Moodle and is not part of this repository.

`tests/check_consistency.py` executes the notebook's own code cells and `strategy.py` on the same data and requires every table to be identical. It replaces the three data hosts with synthetic files in the original formats, so it runs offline.

```
pip install matplotlib
python tests/check_consistency.py path/to/AK_Inflation_Portfolio.ipynb
python tests/click_through.py
```

`tests/click_through.py` opens every view with a range of settings and fails on any error.

To check a deployment against real data, open the Method view. It lists the full-sample table at notebook settings with four decimals, the format of section 9 in the notebook.

## AI use

The app was written with Claude (Anthropic) as coding assistant. The strategy, the notebook and its functions are the group's work. The two tests above are how the app's output was checked.

## Credits

Typeface: Nunito, SIL Open Font License (`static/Nunito-OFL.txt`). Colours follow the Nova SBE brand book.
