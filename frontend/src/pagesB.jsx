// Inflation, Allocation, Costs, ETF check and Method.
import { useState } from "react";
import { motion } from "motion/react";
import { ExternalLink, RotateCcw } from "lucide-react";
import {
  C, NAMES, isNum, mon, money, num, num2, num4, pct, pct1, pp, ratio, rebase, runs, signed, spct, spring, sub, tnum, tpct,
} from "./lib.js";
import { BarList, Bars, Donut, LineChart, Scatter, Waterfall } from "./charts.jsx";
import { Badge, Button, Card, Counter, Delta, KV, Legend, Skeleton, Stat } from "./ui.jsx";
import { FREQS, MEASURES, RULES, Status, Vs } from "./parts.jsx";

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
  const inf = view.inflation;
  if (!inf || !doc.infl) {
    return <Missing state={doc.sources?.cpi} name="CPI data" note={doc.cpiNote} retry={retry} pending={pending} />;
  }
  const threshold = doc.assumptions.threshold / 100;
  const bands = runs(doc.high).map((r) => ({ ...r, tone: "warn" }));
  const rel = ratio(rebase(view.growth, 0), rebase(doc.growth.mkt, 0));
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

  return (
    <>
      <div className="stats boxed">
        <Stat label="High-inflation months" value={inf.count} format={(v) => String(v)} sub={<span>{pct(inf.share, 0)} of {inf.months}</span>} />
        <Stat label="High-inflation return" value={reg.portfolio.high} format={(v) => pct(v, 1)} sub={<Vs value={sub(reg.portfolio.high, reg.mkt.high)} digits={1} />} />
        <Stat label="Low-inflation return" value={reg.portfolio.low} format={(v) => pct(v, 1)} sub={<Vs value={sub(reg.portfolio.low, reg.mkt.low)} digits={1} />} />
        <Stat label="Real return p.a." value={inf.real.portfolio} format={(v) => pct(v, 1)} sub={<Vs value={sub(inf.real.portfolio, inf.real.mkt)} digits={1} />} />
        <Stat label="Inflation p.a." value={inf.real.inflation} format={(v) => pct(v, 1)} sub={<span>CPI, sample average</span>} />
      </div>

      <Card
        title="Inflation"
        sub="CPI, change on a year earlier"
        tools={<Legend items={[{ label: "CPI", color: C.warn }, { label: "High-inflation months", color: C.warn, box: true, opacity: 0.35 }]} />}
      >
        <LineChart
          x={doc.dates}
          height={220}
          zero
          label="CPI inflation year on year"
          yFormat={tpct}
          tipFormat={(v) => pct(v, 1)}
          bands={bands}
          hlines={[{ y: threshold, label: `Threshold ${pct(threshold, 1)}` }]}
          series={[{ key: "cpi", label: "CPI", color: C.warn, values: doc.infl }]}
        />
        <div className="card-head" style={{ padding: "8px 0 0" }}>
          <div className="card-titles">
            <h2 className="card-title">Portfolio relative to market</h2>
            <span className="card-sub">Rising means the portfolio gains on the market</span>
          </div>
        </div>
        <LineChart
          x={doc.dates}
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
        <Card title="Return by regime" sub="Per year">
          <div className="stack">
            {[["high", "High inflation", inf.count], ["low", "Low inflation", inf.months - inf.count]].map(([k, name, months]) => (
              <div key={k}>
                <div className="field-row" style={{ marginBottom: 8 }}>
                  <span className="field-value">{name}, {months} months</span>
                  <Vs value={sub(reg.portfolio[k], reg.mkt[k])} digits={1} />
                </div>
                <BarList sign={false} domain={shared} format={(v) => spct(v, 1)} rows={FOUR.map((who) => ({ key: who, label: NAMES[who], value: reg[who][k], color: C[who] }))} />
              </div>
            ))}
          </div>
        </Card>
        <Card title="Inflation episodes" sub="Total return over the episode">
          {inf.episodes.length === 0 && <div className="empty">No episode inside this sample</div>}
          <div className="stack">
            {inf.episodes.map((e) => (
              <div key={e.label}>
                <div className="field-row" style={{ marginBottom: 8 }}>
                  <span className="field-value">{e.label}</span>
                  <Vs value={sub(e.portfolio, e.mkt)} digits={0} />
                </div>
                <BarList sign={false} format={(v) => spct(v, 0)} rows={FOUR.map((k) => ({ key: k, label: NAMES[k], value: e[k], color: C[k] }))} />
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card title="Calendar years" sub="Inflation against the lead over the market" flush>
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
            <KV label="Inflation above threshold">{hot.length ? tally(hot) : "–"}</KV>
            <KV label="Inflation at or below">{calm.length ? tally(calm) : "–"}</KV>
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
    dot("ins", w, { r: 6, ring: true, label: `${w}% energy` }),
    { key: "mkt-oos", x: cv.oos.mkt.vol, y: cv.oos.mkt.ret, color: C.fg3, r: 5, market: "oos", label: "Market, out-of-sample", faint: true },
    { key: "mkt-ins", x: cv.ins.mkt.vol, y: cv.ins.mkt.ret, color: C.fg, r: 5, market: "ins", label: "Market" },
  ];
  const partName = { ins: "In-sample", oos: "Out-of-sample" };
  const vline = w > 0 && w < 100 ? [{ i: w, label: `${w}% energy` }] : [];

  return (
    <>
      <div className="cols">
        <Card title="Target weights" sub={a.calibrated ? "Set by the volatility rule" : "Set by hand"}>
          <div className="hero">
            <Donut parts={[{ key: "energy", value: w, color: C.energy }, { key: "food", value: 100 - w, color: C.food }]}>
              <div className="gauge-label">Energy</div>
              <div className="donut-value"><Counter value={w} format={(v) => `${v}%`} /></div>
            </Donut>
            <div className="hero-parts">
              <div className="hero-part"><span><i style={{ background: C.energy }} />Energy</span><b className="hero-num"><Counter value={w} format={(v) => `${v}%`} /></b></div>
              <div className="hero-part"><span><i style={{ background: C.food }} />Food</span><b className="hero-num"><Counter value={100 - w} format={(v) => `${v}%`} /></b></div>
            </div>
          </div>
          <div>
            <div>
              <KV label="Rule result">
                {a.feasible ? `${a.weightCal}% energy` : <Badge tone="watch">No weight meets the rule</Badge>}
              </KV>
              <KV label="Portfolio volatility, in-sample">{pct(cv.ins.vol[w])}</KV>
              <KV label="Market volatility, in-sample">{pct(cv.mktVol)}</KV>
              <KV label="Portfolio volatility, out-of-sample">{pct(cv.oos.vol[w])}</KV>
              <KV label="Market volatility, out-of-sample">{pct(cv.oos.mkt.vol)}</KV>
            </div>
          </div>
        </Card>
        <Card
          title="Volatility by energy weight"
          sub="Shaded: weights the rule allows"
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
        sub="Every mix from 100% food to 100% energy"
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
        <Card title="Sharpe ratio by energy weight" tools={<Legend items={[{ label: "In-sample", color: C.portfolio }, { label: "Out-of-sample", color: C.mkt, dashed: true }]} />}>
          <LineChart
            x={cv.weights}
            height={240}
            label="Sharpe ratio for every energy weight"
            xTicks={marks}
            xLabel={head}
            yFormat={tnum}
            tipFormat={num2}
            vlines={vline}
            series={[
              { key: "oos", label: "Out-of-sample", color: C.mkt, values: cv.oos.sharpe, dashed: true },
              { key: "ins", label: "In-sample", color: C.portfolio, values: cv.ins.sharpe },
            ]}
          />
        </Card>
        <Card title="Weight drift" sub="Energy share, last 10 years">
          <LineChart
            x={doc.dates}
            domain={[Math.max(0, doc.dates.length - 121), doc.dates.length - 1]}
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
export function Costs({ doc, change }) {
  const [active, setActive] = useState(null);
  const att = doc.attribution;
  const costs = doc.costs;
  const a = doc.assumptions;
  const w = a.weight;
  const steps = [
    { key: "energy", label: "Energy", value: att.energy, hint: `${w}% of the sector's return` },
    { key: "food", label: "Food", value: att.food, hint: `${100 - w}% of the sector's return` },
    { key: "drift", label: "Drift", value: att.drift, hint: "Weights move between rebalancing dates" },
    { key: "gross", label: "Gross", value: att.gross, total: true, hint: "Return p.a. before costs" },
    { key: "costs", label: "Costs", value: att.costs, hint: `${a.tc} bps on ${pct(costs.turnover, 1)} turnover a year` },
    { key: "net", label: "Net", value: att.net, total: true, hint: "Return p.a. after costs" },
  ];
  const sens = costs.sensitivity;
  const at = sens.findIndex((s) => s.bps === a.tc);
  const years = costs.turnoverYears;
  const even = isNum(costs.breakeven) && costs.breakeven > 0 ? costs.breakeven : null;

  return (
    <>
      <div className="stats boxed">
        <Stat label="Gross return p.a." value={att.gross} format={pct} sub={<Vs value={att.gross - att.market} />} />
        <Stat label="Net return p.a." value={att.net} format={pct} sub={<Vs value={att.net - att.market} />} />
        <Stat label="Cost drag p.a." value={att.costs} format={(v) => pp(v)} sub={<span>{a.tc} bps on turnover</span>} />
        <Stat label="Turnover p.a." value={costs.turnover} format={(v) => pct(v, 1)} sub={<span>{FREQS.find((f) => f.value === a.freq).label} rebalancing</span>} />
        <Stat label="Break-even costs" value={even} format={(v) => (isNum(v) ? `${num(v, 0)} bps` : "–")} sub={<span>{even ? "Net equals market" : "Gross below market"}</span>} />
      </div>

      <Card title="Where the return comes from" sub="Return p.a., full sample" flush>
        <div className="inner-split">
          <div style={{ padding: "0 18px 12px", minWidth: 0 }}>
            <Waterfall
              height={300}
              label="Return by source"
              steps={steps}
              format={tpct}
              totalFormat={pct}
              stepFormat={(v) => pp(v)}
              hline={{ y: att.market, label: `Market ${pct(att.market)}` }}
              active={active}
              onActive={setActive}
            />
          </div>
          <div className="aside">
            <div className="rows" onPointerLeave={() => setActive(null)}>
              {steps.map((s) => (
                <div key={s.key} className="row" aria-pressed={active === s.key} onPointerEnter={() => setActive(s.key)}>
                  <span className="row-main">
                    <div className="row-title">{s.label}</div>
                    <div className="row-sub">{s.hint}</div>
                  </span>
                  <span className={`row-value ${s.total ? "" : s.value >= 0 ? "up-text" : "down-text"}`}>{s.total ? pct(s.value) : pp(s.value)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <Card title="Rebalancing frequency" sub="Net of costs, full sample">
        <div className="picks">
          {FREQS.map((f) => {
            const r = costs.byFreq[f.value];
            return (
              <motion.button key={f.value} type="button" className="pick" aria-pressed={a.freq === f.value} onClick={() => change({ freq: f.value })} whileTap={{ scale: 0.98 }} transition={spring.responsive}>
                <span className="pick-title">{f.label}{a.freq === f.value && <Badge tone="info">Current</Badge>}</span>
                <span>
                  <KV label="Turnover p.a.">{pct(r.turnover, 1)}</KV>
                  <KV label="Net return">{pct(r.ret)}</KV>
                  <KV label="Volatility">{pct(r.vol)}</KV>
                  <KV label="Sharpe ratio">{num2(r.sharpe)}</KV>
                  <KV label="Max drawdown">{pct(r.mdd)}</KV>
                </span>
              </motion.button>
            );
          })}
        </div>
      </Card>

      <div className="cols">
        <Card title="Net return by cost level" sub="Other settings unchanged">
          <LineChart
            x={sens.map((s) => s.bps)}
            height={240}
            label="Net return for trading costs from 0 to 50 basis points"
            xTicks={sens.map((s, i) => ({ i, label: `${s.bps} bps` })).filter((t) => t.i % 2 === 0)}
            xLabel={(i) => `${sens[i].bps} bps`}
            yFormat={tpct}
            tipFormat={pct}
            hlines={[{ y: att.market, label: "Market" }]}
            vlines={at > 0 ? [{ i: at, label: "Current" }] : []}
            series={[{ key: "net", label: "Net return", color: C.portfolio, values: sens.map((s) => s.net) }]}
          />
        </Card>
        <Card title="Turnover by year" sub="Share of the portfolio traded">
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

      <Card title="Before and after costs" sub="Full sample" flush>
        <div className="table-scroll">
          <table className="table tight">
            <thead><tr><th /><th>Gross</th><th>Net of costs</th><th>Difference</th></tr></thead>
            <tbody>
              {MEASURES.map((m) => {
                const row = costs.table[m.key];
                const d = sub(row.net, row.gross);
                return (
                  <tr key={m.key}>
                    <td>{m.label}</td>
                    <td>{m.f(row.gross)}</td>
                    <td>{m.f(row.net)}</td>
                    <td className="muted">{m.f === pct ? pp(d, 3) : signed(d, 3)}</td>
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

// ---------- ETF check ----------
const ETF_ERRORS = { overlap: "This sample ends before XLE and XLP have two years of history." };

export function Etfs({ doc, pending, retry }) {
  const e = doc.etf;
  if (!e) {
    return (
      <>
        <div className="stats boxed">
          {[0, 1, 2, 3, 4].map((k) => <div key={k} className="stat"><Skeleton width="70%" height={12} delay={k * 0.08} /><Skeleton width="55%" height={24} delay={k * 0.08} /><Skeleton width="45%" height={12} delay={k * 0.08} /></div>)}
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
  const last = e.dates.length - 1;
  return (
    <>
      <div className="stats boxed">
        <Stat label="Correlation, XLE" value={t.energy.corr} format={num2} sub={<span>Tracking error {pct(t.energy.te, 1)}</span>} />
        <Stat label="Correlation, XLP" value={t.food.corr} format={num2} sub={<span>Tracking error {pct(t.food.te, 1)}</span>} />
        <Stat label="Return with ETFs" value={perf.ret.etf} format={pct} sub={<Vs value={perf.ret.etf - perf.ret.french} />} />
        <Stat label="Volatility with ETFs" value={perf.vol.etf} format={pct} sub={<Vs value={perf.vol.etf - perf.vol.french} good="down" />} />
        <Stat label="Sharpe with ETFs" value={perf.sharpe.etf} format={num2} sub={<Delta value={perf.sharpe.etf - perf.sharpe.french} text={signed(perf.sharpe.etf - perf.sharpe.french)} />} />
      </div>

      <Card
        title="Growth of 1"
        sub={`${mon(e.dates[1])} – ${mon(e.dates[last])}, net of costs, same weights and rule`}
        tools={<Legend items={[{ label: "French portfolios", color: C.portfolio }, { label: "XLE and XLP", color: C.fg }, { label: "Market", color: C.mkt }]} />}
      >
        <LineChart
          x={e.dates}
          height={320}
          label="Growth of 1 with French portfolios and with ETFs"
          yFormat={tnum}
          tipFormat={money}
          hlines={[{ y: 1 }]}
          series={[
            { key: "mkt", label: "Market", color: C.mkt, values: e.curves.mkt, width: 1.5 },
            { key: "french", label: "French portfolios", color: C.portfolio, values: e.curves.french, area: true },
            { key: "etf", label: "XLE and XLP", color: C.fg, values: e.curves.etf, width: 1.6 },
          ]}
        />
      </Card>

      <div className="cols wide-left">
        <Card title="Measures" sub="ETFs against French portfolios" flush>
          <div className="table-scroll">
            <table className="table tight">
              <thead><tr><th /><th>French</th><th>XLE and XLP</th><th>Difference</th></tr></thead>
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Sector against ETF" sub="Monthly returns" flush>
          <table className="table tight">
            <thead><tr><th /><th>Energy, XLE</th><th>Food, XLP</th></tr></thead>
            <tbody>
              <tr><td>Correlation</td><td>{num2(t.energy.corr)}</td><td>{num2(t.food.corr)}</td></tr>
              <tr><td>Return p.a., French</td><td>{pct(t.energy.french)}</td><td>{pct(t.food.french)}</td></tr>
              <tr><td>Return p.a., ETF</td><td>{pct(t.energy.etf)}</td><td>{pct(t.food.etf)}</td></tr>
              <tr><td>Tracking error</td><td>{pct(t.energy.te)}</td><td>{pct(t.food.te)}</td></tr>
            </tbody>
          </table>
        </Card>
      </div>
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
    what: "Adjusted monthly prices of XLE and XLP for the ETF check.",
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

export function Method({ doc }) {
  const table = doc.check.table;
  const state = (key) => doc.sources?.[key] ?? "ready";
  return (
    <>
      <Card title="Data" sub="Loaded through the same APIs as the notebook">
        <div className="cols three">
          {SOURCES.map((s) => (
            <div key={s.name} className="source">
              <div className="source-name">{s.name}<a className="btn ghost square" href={s.url} target="_blank" rel="noreferrer" aria-label={`Open ${s.name}`}><ExternalLink size={14} /></a></div>
              <p className="muted" style={{ fontSize: 13 }}>{s.what}</p>
              <code>{s.api}</code>
              <span style={{ marginTop: 4 }}>
                {state(s.key) === "ready" && <Badge tone="good">{s.key === "cpi" && doc.cpiNote && doc.cpiNote !== "FRED" ? `Loaded via ${doc.cpiNote}` : "Loaded"}</Badge>}
                {state(s.key) === "loading" && <Badge tone="watch">Loading</Badge>}
                {state(s.key) !== "ready" && state(s.key) !== "loading" && <Badge tone="risk">No answer</Badge>}
              </span>
            </div>
          ))}
        </div>
      </Card>

      <div className="cols wide-left">
        <div className="stack">
        <Card title="Notebook check" sub={`Notebook settings, ${doc.check.weight}% energy. Compare with section 9`} flush>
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
              Written with Claude (Anthropic). A test runs the notebook's own cells and this app's functions on the same data and requires identical tables.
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

      <Card title="Scorecard rules" sub="Overview page. Anything else counts as at risk" flush>
        <div className="table-scroll">
          <table className="table tight">
            <thead><tr><th /><th><Status status="good" /></th><th><Status status="watch" /></th></tr></thead>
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
