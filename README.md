# Inflation Portfolio Strategy

Streamlit app for the group assignment in 2270 Financial Modeling at Nova SBE, Group AK.

The app reruns the backtest from our notebook with assumptions you can change, and shows the result next to the market benchmark.

- Live app: https://financialmodellingapplication-cnmyjsf6gtmrg3e6sg7gga.streamlit.app
- Source: https://github.com/NovaSBEStudent72079/financial_modelling_application

## Pages

| Page | What it shows |
|---|---|
| Overview | The seven headline measures against the market. Each one opens its own chart. Scorecard of checks against the market, the target weights, returns by decade and by inflation regime |
| Performance | All measures with the split by sample and sector, calendar years, decades, a replay of the growth curve with key dates |
| Risk | Tail measures, drawdowns with the five deepest, rolling volatility, beta, Sharpe ratio and alpha, the distribution of monthly returns |
| Inflation | CPI and high-inflation months, the lead over the market by regime, the two inflation episodes, inflation against the lead by year |
| Allocation | The target weights, volatility, return and Sharpe ratio for every weight, the weight between rebalancing dates |
| Costs | Return by source, rebalancing frequencies side by side, net return by cost level, turnover |
| ETF check | The same weights and rule with XLE and XLP |
| Method | Data sources, the calculation in five steps, the notebook table with four decimals, the scorecard rules |

Period (full sample, in-sample, out-of-sample) and gross or net returns are switched in the top bar. The chip next to the page name shows the months on screen.

Every chart over time zooms: drag across it. A chip above the chart then names the months and leads back to the whole period.

## Live status

The button "Live" at the bottom left opens the status menu. For each of the three data sources it shows whether the source answers, the response time of a connection test, how many months it delivered for which period, and when and how fast the download ran. "Ping" repeats the connection test. The test sends one small request to each host from the app's server, by the route the data came through.

## What you can change

| Assumption | Notebook setting |
|---|---|
| Sample period | 1960-01 to 2026-06 |
| End of the in-sample period | 1994-12 |
| Energy weight | set in-sample: the highest weight whose volatility stays at or below the market's |
| Rebalancing | quarterly (monthly and annual also available) |
| Transaction costs | 10 bps per unit traded |
| High-inflation threshold | 5% year-on-year CPI inflation |

## Run it locally

Python 3.12 or 3.13.

```
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
streamlit run app.py
```

The app opens at http://localhost:8501. It needs internet access, because the data comes from the sources below at run time. The repository holds no data files. Node.js is not needed to run it: the built page is in `frontend/dist`.

## Deploy on Streamlit Community Cloud

1. Sign in at https://share.streamlit.io with the GitHub account that owns this repository.
2. Create app, then "Deploy a public app from GitHub". Repository `NovaSBEStudent72079/financial_modelling_application`, branch `main`, main file `app.py`.
3. Under "Advanced settings" choose Python 3.13, then deploy.

Only the owner of the repository can deploy it. Everyone else just opens the link: an app deployed from a public repository is public. The setting is under App settings, Sharing.

Optional: a free FRED API key makes the CPI download independent of FRED's website. Get one at https://fred.stlouisfed.org/docs/api/api_key.html and enter it under App settings, Secrets as `FRED_API_KEY = "your key"`. The key never goes into this repository.

## Loading

The app sleeps after 12 hours without a visitor. Streamlit then shows its own wake-up page, and the restart takes up to a few minutes. That part is Streamlit's and cannot be changed from here.

After a restart the three sources are downloaded once, in the background and at the same time. The page shows its frame and the loading steps from the first second. The data then stays in memory for as long as the app is awake.

Every calculated page is kept too, and the saved views are calculated ahead of the first click. A change of an assumption takes one calculation of about 0.2 seconds on a laptop, more on Streamlit's servers. Meanwhile a line under the top bar moves and the cards are marked as updating.

## Files

| File | Purpose |
|---|---|
| `app.py` | Hands the numbers to the page and takes the chosen assumptions back |
| `store.py` | Downloads the data in the background and keeps it, together with the calculated pages |
| `strategy.py` | Data loading, backtest and performance measures, taken from the notebook |
| `dashboard.py` | Packs all numbers for the page. Adds the views the notebook does not have |
| `frontend/src/` | The page: React components, charts and styles |
| `frontend/dist/` | The built page that Streamlit serves |
| `assets/frame.css` | Lets the page fill the Streamlit window |
| `.streamlit/config.toml` | Theme of the Streamlit frame |
| `tests/` | Checks described below |

Python does every calculation behind the figures. The page draws them. It rebases curves to the start of the chosen period, divides the portfolio curve by the market curve for the relative line, takes differences to the market and applies the scorecard rules listed on the Method page.

To change the page, edit `frontend/src`, then:

```
cd frontend
npm install
npm run build
```

## Data

| Source | Series | Access |
|---|---|---|
| Kenneth French Data Library | 49 Industry Portfolios (Oil, Food; value-weighted, monthly), Fama/French factors (market return, 1-month T-bill) | `pandas_datareader` |
| FRED | CPIAUCSL, US consumer price index | `pandas_datareader`, as in the notebook. If FRED does not answer: FRED's API (with a key), then the BLS API for the same series (CUSR0000SA0). The status menu names the route that was used |
| Yahoo Finance | XLE (energy) and XLP (consumer staples, the proxy for food), adjusted closing prices | `yfinance` |

The data is downloaded when the app starts, so it is the current state of each source. The French files name the CRSP database they were built from. The notebook prints it in section 3, the app shows it in the status menu and on the Method page. The notebook's saved outputs, and with them the prospectus, use 202609. When the library moves to a newer database, past returns can change in the last digits. The Method page then says so.

## Consistency with the notebook

`strategy.py` contains the functions of section 6 of the notebook without changes and follows the notebook's cells for data, weight, backtest and tables. The notebook itself is submitted through Moodle and is not part of this repository.

```
pip install matplotlib
python tests/check_consistency.py path/to/AK_Inflation_Portfolio.ipynb
python tests/check_dashboard.py
```

`tests/check_consistency.py` executes the notebook's own code cells and `strategy.py` on the same data and requires every table to be identical. `tests/check_dashboard.py` builds the page's numbers for 108 combinations of settings and requires them to equal the output of `strategy.py`. It also checks that the other CPI routes return the same series, the loading and caching in `store.py` and the connection test behind the status menu. Both replace the three data hosts with synthetic files in the original formats, so they run offline.

To check a deployment against real data, open the Method page. It lists the full-sample table at notebook settings with four decimals, the format of section 9 in the notebook.

## Beyond the notebook

These views use the notebook's return series and definitions, but the notebook does not print them: rolling 36-month measures, the drawdown list, calendar years and decades, the return distribution with value at risk, up and down capture, real returns, 12-month returns after key dates, the return split into sectors, drift and costs, volatility, return and Sharpe ratio for every weight, the comparison of rebalancing frequencies, the cost levels and the break-even cost. A figure from one of them that goes into the prospectus should be added to the notebook first.

## AI use

The app was written with Claude (Anthropic) as coding assistant. The strategy is the group's own. The app takes its calculation from the group's notebook: `strategy.py` holds the notebook's functions. The two tests above are how the app's output was checked. The page was also opened in a browser on synthetic data and every page, control and period was clicked through. AI use for the notebook and the prospectus is disclosed in those two documents.

## Credits

React (MIT), Motion (MIT), Lucide icons (ISC), Inter typeface (SIL Open Font License, `frontend/Inter-OFL.txt`). The look follows the Arc component library, https://uiarc.dev.
