// Inflation, Allocation, Costs, ETF check and Method.
import { Activity, ExternalLink, RotateCcw } from "lucide-react";
import {
  C, NAMES, isNum, money, num, num2, num4, pct, pct1, pp, ratio, rebase, runs, signed, spct, sub, tnum, tpct,
} from "./lib.js";
import { BarList, Bars, LineChart, Ring, Scatter, Waterfall } from "./charts.jsx";
import { Badge, Button, Card, Counter, Delta, KV, Legend, Skeleton, Stat } from "./ui.jsx";
import { FREQS, MEASURES, Mark, RULES, Span, Vs, useWindow } from "./parts.jsx";

const FOUR = ["portfolio", "energy", "food", "mkt"];

// ---------- Inflation ----------
// What a page shows in place of numbers from a source that is not there (yet).
function Missing({ state, name, note, retry, pending }) {
  if (state === "loading") {
    return (
      <Card title={`Loading ${name}`}>
        <div style={{ display: "grid", gap: 12 }}>
          {[100, 92, 96, 70].map((w, i) => <Skeleton key={i} width={`${w}%`} height={i === 0 ? 180 : 14} delay={i * 0.08} />)}
        </div>
      </Card>
    );
  }
  return (
    <Card>
      <div className="empty" style={{ gap: 12 }}>
        <span>{name} did not load. The other pages work without it.</span>
        {note && <span className="mono">{note}</span>}
        <Button onClick={retry} disabled={pending}><RotateCcw size={14} />Try again</Button>
      </div>
    </Card>
  );
}

export function Inflation({ doc, view, retry, pending }) {
  const win = useWindow([0, doc.dates.length - 1]);
  const inf = view.inflation;
  if (!inf || !doc.infl) {
    return <Missing state={doc.sources?.cpi} name="CPI data" note={doc.cpiNote} retry={retry} pending={pending} />;
  }
  const threshold = doc.assumptions.threshold / 100;
  const bands = runs(doc.high).map((r) => ({ ...r, tone: "warn" }));
  const rel = ratio(rebase(view.growth, win.shown[0]), rebase(doc.growth.mkt, win.shown[0]));
  const reg = inf.regimes;
  // Both regimes on one scale, so the bars can be compared across them.
  const shared = FOUR.flatMap((who) => [reg[who].high, reg[who].low]).filter(isNum);
  const years = view.years;
  const points = [];
  years.year.forEach((year, j) => {
    const x = years.infl?.[j];
    if (years.months[j] < 12 || !isNum(x)) return;
    const y = years.portfolio[j] - years.mkt[j];
    points.push({ key: String(year), x, y, color: y >= 0 ? C.up : C.down, r: 4, j });
  });
  const tally = (list) => `${list.filter((p) => p.y > 0).length} of ${list.length}`;
  const hot = points.filter((p) => p.x > threshold);
  const calm = points.filter((p) => p.x <= threshold);
  const leadHigh = sub(reg.portfolio.high, reg.mkt.high);
  const leadLow = sub(reg.portfolio.low, reg.mkt.low);
  const toneOf = (v) => (!isNum(v) || Math.abs(v) < 5e-4 ? null : v > 0 ? "up" : "down");

  return (
    <>
      <div className="stats boxed" style={{ "--n": 5 }}>
        <Stat label="High-inflation months" value={inf.count} format={(v) => String(v)} sub={<span>{pct(inf.share, 0)} of months</span>} />
        <Stat label="Lead, high inflation" title="Return p.a. minus the market's in high-inflation months" value={leadHigh} format={(v) => pp(v, 1)} tone={toneOf(leadHigh)} sub={<span>vs market</span>} />
        <Stat label="Lead, low inflation" title="Return p.a. minus the market's in all other months" value={leadLow} format={(v) => pp(v, 1)} tone={toneOf(leadLow)} sub={<span>vs market</span>} />
        <Stat label="Real return" title="Annualised return after inflation" value={inf.real.portfolio} format={(v) => pct(v, 1)} sub={<Vs value={sub(inf.real.portfolio, inf.real.mkt)} digits={1} />} />
        <Stat label="Inflation" title="Average annual CPI inflation over the sample" value={inf.real.inflation} format={(v) => pct(v, 1)} sub={<span>CPI p.a.</span>} />
      </div>

      <Card
        title="CPI"
        sub="Change on a year earlier"
        tools={(
          <>
            <Span dates={doc.dates} win={win} />
            <Legend items={[{ label: "High-inflation months", color: C.warn, box: true, opacity: 0.35 }]} />
          </>
        )}
      >
        <LineChart
          x={doc.dates}
          domain={win.shown}
          onZoom={win.set}
          height={220}
          zero
          label="CPI inflation year on year"
          yFormat={tpct}
          tipFormat={(v) => pct(v, 1)}
          bands={bands}
          hlines={[{ y: threshold, label: "Threshold", side: "left" }]}
          series={[{ key: "cpi", label: "CPI", color: C.warn, values: doc.infl }]}
        />
        <div className="card-head" style={{ padding: "8px 0 0" }}>
          <div className="card-titles">
            <h2 className="card-title">Portfolio relative to market</h2>
            <span className="card-sub">Rising: ahead of the market</span>
          </div>
        </div>
        <LineChart
          x={doc.dates}
          domain={win.shown}
          onZoom={win.set}
          height={220}
          label="Portfolio relative to market"
          yFormat={tnum}
          tipFormat={num2}
          bands={bands}
          hlines={[{ y: 1 }]}
          series={[{ key: "portfolio", label: "Portfolio / Market", color: C.portfolio, values: rel, area: true }]}
        />
      </Card>

      <div className="cols">
        <Card title="Regimes" sub="Return p.a.">
          <div className="stack">
            {[["high", "High inflation"], ["low", "Low inflation"]].map(([k, name]) => (
              <div key={k}>
                <div className="field-value" style={{ marginBottom: 8 }}>{name}</div>
                <BarList sign={false} domain={shared} format={(v) => spct(v, 1)} rows={FOUR.map((who) => ({ key: who, label: NAMES[who], value: reg[who][k], color: C[who] }))} />
              </div>
            ))}
          </div>
        </Card>
        <Card title="Episodes" sub="Total return">
          {inf.episodes.length === 0 && <div className="empty">No episode inside this sample</div>}
          <div className="stack">
            {inf.episodes.map((e) => (
              <div key={e.label}>
                <div className="field-value" style={{ marginBottom: 8 }}>{e.label}</div>
                <BarList sign={false} format={(v) => spct(v, 0)} rows={FOUR.map((k) => ({ key: k, label: NAMES[k], value: e[k], color: C[k] }))} />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card title="Years" sub="Inflation against the lead over the market" flush>
        <div className="inner-split">
          <div style={{ padding: "0 18px 12px", minWidth: 0 }}>
            <Scatter
              height={320}
              label="Inflation and return difference by calendar year"
              points={points}
              xFormat={tpct}
              yFormat={tpct}
              xTitle="Inflation in December, year on year"
              yTitle="Portfolio minus market"
              hlines={[{ y: 0, label: "Market" }]}
              vlines={[{ x: threshold, label: "Threshold" }]}
              zones={[{ x0: threshold, label: "High inflation", tone: "warn" }]}
              tip={(p) => ({
                head: p.key,
                rows: [
                  { label: "Inflation", value: pct(p.x, 1) },
                  { label: "Portfolio", value: spct(years.portfolio[p.j], 1) },
                  { label: "Market", value: spct(years.mkt[p.j], 1) },
                  { label: "Difference", value: pp(p.y, 1) },
                ],
              })}
            />
          </div>
          <div className="aside" style={{ padding: "10px 16px" }}>
            <div className="side-label" style={{ padding: "0 0 6px" }}>Years ahead of the market</div>
            <KV label="Above threshold">{hot.length ? tally(hot) : "–"}</KV>
            <KV label="At or below">{calm.length ? tally(calm) : "–"}</KV>
            <div style={{ marginTop: 12 }}>
              <Legend items={[{ label: "Ahead", color: C.up, box: true }, { label: "Behind", color: C.down, box: true }]} />
            </div>
          </div>
        </div>
      </Card>
    </>
  );
}

// ---------- Allocation ----------
export function Allocation({ doc }) {
  const drift = useWindow([0, doc.dates.length - 1], (r) => [Math.max(r[0], r[1] - 120), r[1]]);
  const a = doc.assumptions;
  const w = a.weight;
  const cv = doc.curve;
  const marks = cv.weights.map((v, i) => ({ i, label: `${v}%` })).filter((t) => t.i % 20 === 0);
  const head = (i) => `${cv.weights[i]}% energy, ${100 - cv.weights[i]}% food`;
  const allowed = [];
  cv.ins.vol.forEach((v, i) => {
    if (v > cv.mktVol) return;
    const last = allowed[allowed.length - 1];
    if (last && last.to === i - 1) last.to = i;
    else allowed.push({ from: i, to: i, tone: "up" });
  });
  const curve = (part) => cv.weights.map((_, k) => ({ x: cv[part].vol[k], y: cv[part].ret[k] }));
  const dot = (part, k, extra) => ({
    key: `${part}${k}`, x: cv[part].vol[k], y: cv[part].ret[k], color: part === "ins" ? C.portfolio : C.mkt, r: 3, part, k, ...extra,
  });
  const tens = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].filter((k) => k !== w);
  const points = [
    ...tens.map((k) => dot("oos", k)),
    ...tens.map((k) => dot("ins", k, k === 0 ? { label: "Food" } : k === 100 ? { label: "Energy" } : {})),
    dot("oos", w, { r: 6, ring: true }),
    dot("ins", w, { r: 6, ring: true, label: "Target" }),
    { key: "mkt-oos", x: cv.oos.mkt.vol, y: cv.oos.mkt.ret, color: C.fg3, r: 5, market: "oos", label: "Market, out-of-sample", faint: true },
    { key: "mkt-ins", x: cv.ins.mkt.vol, y: cv.ins.mkt.ret, color: C.fg, r: 5, market: "ins", label: "Market" },
  ];
  const partName = { ins: "In-sample", oos: "Out-of-sample" };
  const vline = w > 0 && w < 100 ? [{ i: w, label: "Target" }] : [];

  return (
    <>
      <div className="cols">
        <Card title="Target weights" sub={a.calibrated ? "Volatility rule" : "Manual"}>
          <div className="hero">
            <div className="alloc">
              <Ring value={w} colors={[C.energy, C.food]}>
                <div className="ring-value"><Counter value={w} format={(v) => `${v}%`} /></div>
                <div className="ring-label">Energy</div>
              </Ring>
              <Legend items={[{ label: "Energy", color: C.energy, box: true }, { label: "Food", color: C.food, box: true }]} />
            </div>
            <div className="hero-side">
              <table className="table tight inset">
                <thead><tr><th>Volatility p.a.</th><th>In-sample</th><th>Out-of-sample</th></tr></thead>
                <tbody>
                  <tr><td>Portfolio</td><td>{pct(cv.ins.vol[w])}</td><td>{pct(cv.oos.vol[w])}</td></tr>
                  <tr><td>Market</td><td>{pct(cv.mktVol)}</td><td>{pct(cv.oos.mkt.vol)}</td></tr>
                </tbody>
              </table>
              {!a.calibrated && <KV label="Rule would set">{a.feasible ? `${a.weightCal}% energy` : "no weight"}</KV>}
              {a.calibrated && !a.feasible && <KV label="Rule"><Badge tone="watch">No weight qualifies</Badge></KV>}
            </div>
          </div>
        </Card>
        <Card
          title="Volatility by weight"
          sub="Shaded: allowed by the rule"
          tools={<Legend items={[{ label: "In-sample", color: C.portfolio }, { label: "Out-of-sample", color: C.mkt, dashed: true }]} />}
        >
          <LineChart
            x={cv.weights}
            height={330}
            label="Volatility for every energy weight"
            xTicks={marks}
            xLabel={head}
            yFormat={tpct}
            tipFormat={pct}
            bands={allowed}
            hlines={[{ y: cv.mktVol, label: "Market, in-sample" }]}
            vlines={vline}
            series={[
              { key: "oos", label: "Out-of-sample", color: C.mkt, values: cv.oos.vol, dashed: true },
              { key: "ins", label: "In-sample", color: C.portfolio, values: cv.ins.vol },
            ]}
          />
        </Card>
      </div>

      <Card
        title="Risk and return by weight"
        sub="Food to energy in steps of 1%"
        tools={<Legend items={[{ label: "In-sample", color: C.portfolio }, { label: "Out-of-sample", color: C.mkt, dashed: true }]} />}
      >
        <Scatter
          height={360}
          label="Volatility and return for every weight"
          xFormat={tpct}
          yFormat={tpct}
          xTitle="Volatility p.a."
          yTitle="Return p.a."
          lines={[{ key: "oos", color: C.mkt, dashed: true, pts: curve("oos") }, { key: "ins", color: C.portfolio, pts: curve("ins") }]}
          points={points}
          zones={[{ x1: cv.mktVol, label: "At or below market volatility, in-sample", tone: "up" }]}
          tip={(p) => (p.market
            ? { head: `Market, ${partName[p.market].toLowerCase()}`, rows: [{ label: "Volatility", value: pct(p.x) }, { label: "Return", value: pct(p.y) }] }
            : {
              head: `${p.k}% energy, ${partName[p.part].toLowerCase()}`,
              rows: [{ label: "Volatility", value: pct(p.x) }, { label: "Return", value: pct(p.y) }, { label: "Sharpe ratio", value: num2(cv[p.part].sharpe[p.k]) }],
            })}
        />
      </Card>

      <div className="cols">
        <Card title="Sharpe by weight" tools={<Legend items={[{ label: "In-sample", color: C.portfolio }, { label: "Out-of-sample", color: C.mkt, dashed: true }]} />}>
          <LineChart
            x={cv.weights}
            height={240}
            label="Sharpe ratio for every energy weight"
            xTicks={marks}
            xLabel={head}
            yFormat={tnum}
            tipFormat={num2}
            vlines={vline.map((v) => ({ ...v, low: true }))}
            series={[
              { key: "oos", label: "Out-of-sample", color: C.mkt, values: cv.oos.sharpe, dashed: true },
              { key: "ins", label: "In-sample", color: C.portfolio, values: cv.ins.sharpe },
            ]}
          />
        </Card>
        <Card title="Drift" sub="Energy share" tools={<Span dates={doc.dates} win={drift} />}>
          <LineChart
            x={doc.dates}
            domain={drift.shown}
            onZoom={drift.set}
            height={240}
            label="Energy weight over time"
            yFormat={tpct}
            tipFormat={pct1}
            hlines={[{ y: w / 100, label: "Target" }]}
            series={[{ key: "weight", label: "Energy weight", color: C.energy, values: doc.attribution.energyWeight, width: 1.5 }]}
          />
        </Card>
      </div>
    </>
  );
}

// ---------- Costs ----------
const BY_FREQ = [
  ["turnover", "Turnover", (v) => pct(v, 1)],
  ["ret", "Return", pct],
  ["vol", "Volatility", pct],
  ["sharpe", "Sharpe", num2],
  ["mdd", "Max drawdown", pct],
];

export function Costs({ doc, change }) {
  const att = doc.attribution;
  const costs = doc.costs;
  const a = doc.assumptions;
  const w = a.weight;
  const steps = [
    { key: "energy", label: "Energy", value: att.energy, hint: `${w}% of the sector's return` },
    { key: "food", label: "Food", value: att.food, hint: `${100 - w}% of the sector's return` },
    { key: "drift", label: "Drift", value: att.drift, hint: "Weights move between rebalancing dates" },
    { key: "gross", label: "Gross", value: att.gross, total: true, hint: "Before costs" },
    { key: "costs", label: "Costs", value: att.costs, hint: `${a.tc} bps on ${pct(costs.turnover, 1)} turnover` },
    { key: "net", label: "Net", value: att.net, total: true, hint: "After costs" },
  ];
  const sens = costs.sensitivity;
  const at = sens.findIndex((row) => row.bps === a.tc);
  const years = costs.turnoverYears;
  const even = isNum(costs.breakeven) && costs.breakeven > 0 ? costs.breakeven : null;

  return (
    <>
      <Card title="Return by source" sub="Per year">
        <Waterfall
          height={300}
          label="Return by source"
          steps={steps}
          format={tpct}
          totalFormat={pct}
          stepFormat={(v) => pp(v)}
          hline={{ y: att.market, label: `Market ${pct(att.market)}` }}
        />
      </Card>

      <Card title="Rebalancing" sub="Net of costs" flush>
        <div className="table-scroll">
          <table className="table pick-table">
            <thead>
              <tr>
                <th />
                {FREQS.map((f) => (
                  <th key={f.value}>
                    <button type="button" className="col-pick" aria-pressed={a.freq === f.value} onClick={() => change({ freq: f.value })}>{f.label}</button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {BY_FREQ.map(([key, name, f]) => (
                <tr key={key}>
                  <td>{name}</td>
                  {FREQS.map((q) => <td key={q.value} className={a.freq === q.value ? "" : "muted"}>{f(costs.byFreq[q.value][key])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="cols">
        <Card title="Cost levels" sub={even ? `Net return p.a., break-even at ${num(even, 0)} bps` : "Net return p.a."}>
          <LineChart
            x={sens.map((row) => row.bps)}
            height={240}
            label="Net return for trading costs from 0 to 50 basis points"
            xTicks={sens.map((row, i) => ({ i, label: `${row.bps} bps` })).filter((t) => t.i % 2 === 0)}
            xLabel={(i) => `${sens[i].bps} bps`}
            yFormat={tpct}
            tipFormat={pct}
            hlines={[{ y: att.market, label: "Market" }]}
            vlines={at > 0 ? [{ i: at, label: "Current" }] : []}
            series={[{ key: "net", label: "Net return", color: C.portfolio, values: sens.map((row) => row.net) }]}
          />
        </Card>
        <Card title="Turnover" sub="By year">
          <Bars
            height={240}
            label="Turnover per calendar year"
            labels={years.year.map(String)}
            yFormat={tpct}
            maxBar={14}
            fill={0.7}
            series={[{ key: "turnover", label: "Turnover", color: C.portfolio, values: years.value }]}
          />
        </Card>
      </div>
    </>
  );
}

// ---------- ETF check ----------
const ETF_ERRORS = { overlap: "This sample ends before XLE and XLP have two years of history." };
// What the two funds hold. XLP is wider than the food sector it stands in for.
const XLE = "Energy Select Sector SPDR Fund";
const XLP = "Consumer Staples Select Sector SPDR Fund: food, beverages, household products, tobacco and staples retail";

export function Etfs({ doc, pending, retry }) {
  const e = doc.etf;
  const win = useWindow([0, (e?.dates?.length ?? 2) - 1]);
  if (!e) {
    return (
      <>
        <div className="stats boxed" style={{ "--n": 4 }}>
          {[0, 1, 2, 3].map((k) => <div key={k} className="stat"><Skeleton width="70%" height={12} delay={k * 0.08} /><Skeleton width="55%" height={24} delay={k * 0.08} /><Skeleton width="45%" height={12} delay={k * 0.08} /></div>)}
        </div>
        <Card title="Growth of 1" sub="Loading XLE and XLP from Yahoo Finance"><Skeleton height={300} /></Card>
      </>
    );
  }
  if (e.error === "overlap") {
    return <Card><div className="empty">{ETF_ERRORS.overlap}</div></Card>;
  }
  if (e.error) {
    return <Missing state="failed" name="ETF prices" note={`Yahoo Finance: ${e.error}`} retry={retry} pending={pending} />;
  }
  const t = e.tracking;
  const perf = e.perf;
  return (
    <>
      <div className="stats boxed" style={{ "--n": 4 }}>
        <Stat label="Correlation, XLE" title={XLE} value={t.energy.corr} format={num2} sub={<span>With the energy sector</span>} />
        <Stat label="Tracking error, XLE" title={XLE} value={t.energy.te} format={(v) => pct(v, 1)} sub={<span>Per year</span>} />
        <Stat label="Correlation, XLP" title={XLP} value={t.food.corr} format={num2} sub={<span>With the food sector</span>} />
        <Stat label="Tracking error, XLP" title={XLP} value={t.food.te} format={(v) => pct(v, 1)} sub={<span>Per year</span>} />
      </div>

      <Card
        title="Growth of 1"
        sub="Net of costs, same weights and rule"
        tools={(
          <>
            <Span dates={e.dates} win={win} />
            <Legend items={[{ label: "French portfolios", color: C.portfolio }, { label: "XLE and XLP", color: C.fg }, { label: "Market", color: C.mkt }]} />
          </>
        )}
      >
        <LineChart
          x={e.dates}
          domain={win.shown}
          onZoom={win.set}
          height={320}
          label="Growth of 1 with French portfolios and with ETFs"
          yFormat={tnum}
          tipFormat={money}
          hlines={[{ y: 1 }]}
          series={[
            { key: "mkt", label: "Market", color: C.mkt, values: rebase(e.curves.mkt, win.shown[0]), width: 1.5 },
            { key: "french", label: "French portfolios", color: C.portfolio, values: rebase(e.curves.french, win.shown[0]), area: true },
            { key: "etf", label: "XLE and XLP", color: C.fg, values: rebase(e.curves.etf, win.shown[0]), width: 1.6 },
          ]}
        />
      </Card>

      <Card title="Measures" flush>
        <div className="table-scroll">
          <table className="table tight">
            <thead><tr><th /><th>French portfolios</th><th>XLE and XLP</th><th>Difference</th><th>Market</th></tr></thead>
            <tbody>
              {MEASURES.map((m) => {
                const row = perf[m.key];
                const d = sub(row.etf, row.french);
                return (
                  <tr key={m.key}>
                    <td>{m.label}</td>
                    <td>{m.f(row.french)}</td>
                    <td>{m.f(row.etf)}</td>
                    <td>{m.good ? <Delta value={d} text={m.d(d)} good={m.good} /> : <span className="muted">{m.f === pct ? pp(d) : signed(d)}</span>}</td>
                    <td className="muted">{m.vs ? m.f(row.mkt) : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

// ---------- Method ----------
const SOURCES = [
  {
    key: "french",
    name: "Kenneth French Data Library",
    what: "49 Industry Portfolios (Oil, Food), value-weighted monthly returns. Market and T-bill rate from the Fama/French factors.",
    api: 'pandas_datareader "famafrench"',
    url: "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html",
  },
  {
    key: "cpi",
    name: "FRED",
    what: "Consumer price index CPIAUCSL. Its change on a year earlier marks the high-inflation months.",
    api: 'pandas_datareader "fred"',
    url: "https://fred.stlouisfed.org/series/CPIAUCSL",
  },
  {
    key: "etf",
    name: "Yahoo Finance",
    what: "Adjusted monthly prices of XLE (energy) and XLP (consumer staples, the proxy for food) for the ETF check.",
    api: "yfinance",
    url: "https://finance.yahoo.com/quote/XLE",
  },
];
const STEPS = [
  ["Returns", "Monthly returns of the two sectors, the market (Mkt-RF plus RF) and the 1-month T-bill, in decimals."],
  ["Weight", "The highest energy weight whose in-sample volatility is at or below the market's. Grid in steps of 1%."],
  ["Rebalancing", "Back to the target weights at the chosen frequency. Costs are charged on the turnover of each rebalancing."],
  ["Measures", "Means times 12, standard deviations times √12. Alpha and beta from a regression on the market's excess return."],
  ["Inflation", "A month counts as high inflation when CPI is more than the threshold above its level a year earlier."],
];

export function Method({ doc, status }) {
  const table = doc.check.table;
  // The CRSP database behind the French files: the one loaded now, and the one behind the notebook's saved outputs.
  const { data, saved } = doc.check;
  return (
    <>
      <Card title="Data" sub="Same APIs as the notebook" tools={<Button onClick={status}><Activity size={14} />Live status</Button>}>
        <div className="cols three">
          {SOURCES.map((s) => (
            <div key={s.name} className="source">
              <div className="source-name">{s.name}<a className="btn ghost square" href={s.url} target="_blank" rel="noreferrer" aria-label={`Open ${s.name}`}><ExternalLink size={14} /></a></div>
              <p className="muted" style={{ fontSize: 13 }}>{s.what}</p>
              <code>{s.api}</code>
            </div>
          ))}
        </div>
      </Card>

      <div className="cols wide-left">
        <div className="stack">
          <Card
            title="Notebook check"
            sub={`Section 9 of the notebook, ${doc.check.weight}% energy`}
            tools={data && <span className="chip" title="The CRSP database behind the French files. The notebook prints it in section 3.">CRSP {data}</span>}
            flush
          >
            {data && data !== saved && (
              <p className="card-note">
                The notebook's outputs were saved with CRSP database {saved}. The data library has since moved to {data}, so the last digits can differ.
              </p>
            )}
            <div className="table-scroll">
              <table className="table tight">
                <thead><tr><th /><th>Portfolio</th><th>Energy</th><th>Food</th><th>Market</th></tr></thead>
                <tbody>
                  {MEASURES.map((m) => (
                    <tr key={m.key}>
                      <td>{m.label}</td>
                      {FOUR.map((who) => <td key={who}>{num4(table[m.key][who])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Code and AI use">
            <p className="muted" style={{ fontSize: 13.5, marginBottom: 12 }}>
              Written with Claude (Anthropic) as coding assistant. A test runs the notebook's own cells and this app's functions on the same data
              and requires identical tables. Views the notebook does not print, such as rolling measures, drawdowns and the weight grid, use the
              same monthly returns.
            </p>
            <a className="btn" href={doc.github} target="_blank" rel="noreferrer"><ExternalLink size={14} />Source code on GitHub</a>
          </Card>
        </div>
        <div className="stack">
          <Card title="Calculation">
            <div className="steps">
              {STEPS.map(([name, text], k) => (
                <div key={name} className="step">
                  <span className="rank">{k + 1}</span>
                  <div><b>{name}</b><p>{text}</p></div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <Card title="Scorecard rules" sub="Anything else fails" flush>
        <div className="table-scroll">
          <table className="table tight words">
            <thead><tr><th /><th><span className="mark-head"><Mark status="good" />Passed</span></th><th><span className="mark-head"><Mark status="watch" />Borderline</span></th></tr></thead>
            <tbody>
              {RULES.map(([name, good, watch]) => (
                <tr key={name}><td>{name}</td><td>{good}</td><td className="muted">{watch}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
