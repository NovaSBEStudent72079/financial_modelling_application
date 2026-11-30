// Overview, Performance and Risk.
import { useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useMotionValueEvent } from "motion/react";
import { ChevronRight, Pause, Play } from "lucide-react";
import {
  C, NAMES, clamp, isNum, mon, money, num, num2, pct, pct1, pp, ratio, rebase, signed, spct, spring, sub, tnum, tpct, yearOf,
} from "./lib.js";
import { Bars, BarList, Brush, Heatmap, LineChart, Mini, Ring } from "./charts.jsx";
import { Badge, Button, Card, Counter, Delta, Expand, Legend, Segmented, Slider, Stat, Swap } from "./ui.jsx";
import { MEASURES, Mark, Span, Vs, line, useWindow, windowKey } from "./parts.jsx";

const legendOf = (series) => series.map((s) => ({ label: s.label, color: s.color }));

// The chart behind each headline number.
function chartFor(kpi, doc, view, period, i0, opts) {
  const roll = view.rolling;
  const span = `${doc.window}-month window`;
  if (kpi === "vol") {
    return { title: "Rolling volatility", sub: span, series: [line("portfolio", roll.vol.portfolio, { area: true }), line("mkt", roll.vol.mkt)], yFormat: tpct, tipFormat: pct };
  }
  if (kpi === "sharpe") {
    return { title: "Rolling Sharpe ratio", sub: span, series: [line("portfolio", roll.sharpe.portfolio), line("mkt", roll.sharpe.mkt)], yFormat: tnum, tipFormat: num2, hlines: [{ y: 0 }] };
  }
  if (kpi === "alpha") {
    return { title: "Rolling alpha", sub: span, series: [line("portfolio", roll.alpha, { label: "Alpha p.a.", area: true })], yFormat: tpct, tipFormat: pct, zero: true };
  }
  if (kpi === "beta") {
    return { title: "Rolling beta", sub: span, series: [line("portfolio", roll.beta, { label: "Beta" })], yFormat: tnum, tipFormat: num2, hlines: [{ y: 1, label: "Market" }] };
  }
  if (kpi === "ir") {
    const rel = ratio(rebase(view.growth, i0), rebase(doc.growth.mkt, i0));
    return { title: "Portfolio relative to market", sub: "Above 1: ahead", series: [line("portfolio", rel, { label: "Portfolio / Market", area: true })], yFormat: tnum, tipFormat: num2, hlines: [{ y: 1, label: "Market" }] };
  }
  if (kpi === "mdd") {
    const dd = view.dd[windowKey(period)];
    return { title: "Drawdown", sub: "Loss from the previous high", series: [line("portfolio", dd.portfolio, { area: true }), line("mkt", dd.mkt)], yFormat: tpct, tipFormat: pct, zero: true };
  }
  const series = [line("portfolio", rebase(view.growth, i0), { area: true }), line("mkt", rebase(doc.growth.mkt, i0))];
  if (opts.energy) series.push(line("energy", rebase(doc.growth.energy, i0), { width: 1.5 }));
  if (opts.food) series.push(line("food", rebase(doc.growth.food, i0), { width: 1.5 }));
  return {
    title: "Growth of 1", series, yFormat: tnum, tipFormat: money, log: opts.log, hlines: [{ y: 1 }],
    vlines: period === "full" ? [{ i: doc.splitIndex, label: "Out-of-sample" }] : [],
  };
}

// Rule-based checks against the market, each one a short statement. A click opens the page with the detail.
function scorecard(view, period) {
  const perf = view.perf[period];
  const of = (k, who = "portfolio") => perf[k][who];
  const grade = (good, watch) => (good ? "good" : watch ? "watch" : "risk");
  const dRet = of("ret") - of("ret", "mkt");
  const dVol = of("vol") - of("vol", "mkt");
  const dSharpe = of("sharpe") - of("sharpe", "mkt");
  const dMdd = of("mdd") - of("mdd", "mkt");
  const alpha = of("alpha");
  const rows = [
    { key: "ret", status: grade(dRet > 0, dRet > -0.01), text: dRet > 0 ? "Higher return" : "Lower return", to: "performance" },
    { key: "vol", status: grade(dVol <= 0, dVol <= 0.01), text: dVol <= 0 ? "Lower volatility" : "Higher volatility", to: "risk" },
    { key: "sharpe", status: grade(dSharpe > 0, dSharpe > -0.05), text: dSharpe > 0 ? "Higher Sharpe" : "Lower Sharpe", to: "performance" },
    { key: "alpha", status: grade(alpha > 0 && of("t") >= 1.96, alpha > 0), text: alpha <= 0 ? "Alpha negative" : of("t") >= 1.96 ? "Alpha significant" : "Alpha not significant", to: "performance" },
    { key: "mdd", status: grade(dMdd >= 0, dMdd >= -0.05), text: dMdd >= 0 ? "Shallower drawdown" : "Deeper drawdown", to: "risk" },
    { key: "beta", status: grade(of("beta") < 1, of("beta") < 1.1), text: of("beta") < 1 ? "Beta below 1" : "Beta above 1", to: "risk" },
  ];
  const regimes = view.inflation?.regimes;
  const dHigh = regimes ? sub(regimes.portfolio.high, regimes.mkt.high) : null;
  if (isNum(dHigh)) rows.push({ key: "infl", status: grade(dHigh > 0, dHigh > -0.01), text: `${dHigh > 0 ? "Ahead" : "Behind"} in high inflation`, to: "inflation" });
  if (period !== "oos") {
    const d = view.perf.oos.ret.portfolio - view.perf.oos.ret.mkt;
    rows.push({ key: "oos", status: grade(d > 0, d > -0.01), text: `${d > 0 ? "Ahead" : "Behind"} out-of-sample`, to: "performance" });
  }
  return rows;
}

export function Overview({ doc, view, period, range, go }) {
  const [kpi, setKpi] = useState("ret");
  const [opts, setOpts] = useState({ log: true, energy: false, food: false });
  const [byDecade, setByDecade] = useState("excess");
  const win = useWindow(range);
  const [i0, i1] = range;
  const shown = win.shown;
  const perf = view.perf[period];
  const P = (k) => perf[k].portfolio;
  const M = (k) => perf[k].mkt;

  // One word per tile. The full name is in the tooltip, the line below compares with the market.
  const tiles = [
    { key: "ret", label: "Return", title: "Annualised return. Below: difference to the market", value: P("ret"), format: pct, sub: <Vs value={P("ret") - M("ret")} /> },
    { key: "vol", label: "Volatility", title: "Annualised volatility. Below: difference to the market", value: P("vol"), format: pct, sub: <Vs value={P("vol") - M("vol")} good="down" /> },
    { key: "sharpe", label: "Sharpe", title: "Sharpe ratio. Below: difference to the market", value: P("sharpe"), format: num2, sub: <Delta value={P("sharpe") - M("sharpe")} text={signed(P("sharpe") - M("sharpe"))} /> },
    { key: "alpha", label: "Alpha", title: "Annualised alpha against the market. Below: its t-statistic", value: P("alpha"), format: pct, sub: <span>t {num2(P("t"))}</span> },
    { key: "beta", label: "Beta", title: "Beta against the market, whose own beta is 1", value: P("beta"), format: num2, sub: <span>{P("beta") < 1 ? "Below market" : "Above market"}</span> },
    { key: "ir", label: "Info ratio", title: "Information ratio. Below: tracking error", value: P("ir"), format: num2, sub: <span>TE {pct1(P("te"))}</span> },
    { key: "mdd", label: "Drawdown", title: "Maximum drawdown: the largest loss from an earlier high. Below: difference to the market", value: P("mdd"), format: pct, sub: <Vs value={P("mdd") - M("mdd")} /> },
  ];
  const chart = chartFor(kpi, doc, view, period, shown[0], opts);
  const strip = kpi === "ret" && opts.log ? rebase(view.growth, i0).map((v) => (isNum(v) ? Math.log(v) : null)) : chartFor(kpi, doc, view, period, i0, opts).series[0].values;
  const checks = scorecard(view, period);
  const passed = checks.filter((c) => c.status === "good").length;
  const share = passed / checks.length;
  const decades = view.decades.filter((d) => d.from >= i0 && d.to <= i1);
  const regimes = view.inflation?.regimes;
  const both = regimes ? ["high", "low"].flatMap((k) => [regimes.portfolio[k], regimes.mkt[k]]).filter(isNum) : [];
  const weight = doc.assumptions.weight;
  const details = (to) => <Button variant="ghost" onClick={() => go(to)}>Details<ChevronRight size={14} /></Button>;

  return (
    <>
      <Card flush>
        <div className="stats in-card">
          {tiles.map((t) => (
            <Stat key={t.key} group="kpi" label={t.label} title={t.title} value={t.value} format={t.format} sub={t.sub} selected={kpi === t.key} onClick={() => setKpi(t.key)} />
          ))}
        </div>
        <div className="card-head">
          <div className="card-titles">
            <h2 className="card-title"><Swap>{chart.title}</Swap></h2>
            {chart.sub && <span className="card-sub"><Swap>{chart.sub}</Swap></span>}
          </div>
          <div className="card-tools">
            <Span dates={doc.dates} win={win} />
            <Legend items={legendOf(chart.series)} />
            {kpi === "ret" && (
              <>
                <button type="button" className="chip" aria-pressed={opts.energy} onClick={() => setOpts({ ...opts, energy: !opts.energy })}><i style={{ background: C.energy }} />Energy</button>
                <button type="button" className="chip" aria-pressed={opts.food} onClick={() => setOpts({ ...opts, food: !opts.food })}><i style={{ background: C.food }} />Food</button>
                <Segmented label="Scale" value={opts.log ? "log" : "lin"} onChange={(v) => setOpts({ ...opts, log: v === "log" })} options={[{ value: "log", label: "Log" }, { value: "lin", label: "Linear" }]} />
              </>
            )}
          </div>
        </div>
        <div className="card-body">
          <LineChart x={doc.dates} domain={shown} onZoom={win.set} height={330} label={chart.title} {...chart} />
          <Brush label="Months shown in the chart" values={strip} domain={range} value={win.zoomed ? shown : null} onChange={win.set} />
        </div>
      </Card>

      <div className="cols side-right">
        <Card title="Scorecard" sub="vs market" tools={<Badge tone={share >= 0.7 ? "good" : share >= 0.4 ? "watch" : "risk"}>{passed}/{checks.length} passed</Badge>}>
          <div className="rows checks">
            {checks.map((c) => (
              <motion.button key={c.key} type="button" className="row" onClick={() => go(c.to)} whileTap={{ scale: 0.99 }} transition={spring.responsive}>
                <Mark status={c.status} />
                <span className="row-main"><div className="row-title"><Swap>{c.text}</Swap></div></span>
                <ChevronRight size={15} className="chev" />
              </motion.button>
            ))}
          </div>
        </Card>
        <Card title="Allocation" tools={details("allocation")}>
          <div className="alloc">
            <Ring size={136} value={weight} colors={[C.energy, C.food]}>
              <div className="ring-value"><Counter value={weight} format={(v) => `${v}%`} /></div>
              <div className="ring-label">Energy</div>
            </Ring>
            <Legend items={[{ label: "Energy", color: C.energy, box: true }, { label: "Food", color: C.food, box: true }]} />
          </div>
        </Card>
      </div>

      <div className="cols">
        <Card
          title="Decades"
          sub="Return p.a."
          tools={<Segmented label="Decade measure" value={byDecade} onChange={setByDecade} options={[{ value: "excess", label: "vs market" }, { value: "portfolio", label: "Portfolio" }, { value: "mkt", label: "Market" }]} />}
        >
          {decades.length ? (
            <BarList
              format={byDecade === "excess" ? (v) => pp(v, 1) : (v) => spct(v, 1)}
              rows={decades.map((d) => ({ key: d.label, label: d.label, value: byDecade === "excess" ? d.portfolio.ret - d.mkt.ret : d[byDecade].ret }))}
            />
          ) : <div className="empty">No full decade in this period</div>}
        </Card>
        <Card title="Regimes" sub="Return p.a., full sample" tools={details("inflation")}>
          {regimes ? (
            <div className="stack">
              {[["high", "High inflation"], ["low", "Low inflation"]].map(([k, name]) => (
                <div key={k}>
                  <div className="field-value" style={{ marginBottom: 8 }}>{name}</div>
                  <BarList sign={false} domain={both} format={(v) => spct(v, 1)} rows={["portfolio", "mkt"].map((who) => ({ key: who, label: NAMES[who], value: regimes[who][k], color: C[who] }))} />
                </div>
              ))}
            </div>
          ) : <div className="empty">{doc.sources?.cpi === "loading" ? "CPI is still loading" : "CPI data did not load"}</div>}
        </Card>
      </div>
    </>
  );
}

// ---------- Performance ----------
function MeasureTable({ view, period }) {
  const [open, setOpen] = useState("ret");
  const perf = view.perf[period];
  const parts = [["full", "Full"], ["ins", "In-sample"], ["oos", "Out-of-sample"]];
  return (
    <div>
      <div className="measure measure-head">
        <span /><span>Portfolio</span><span>Market</span><span>Difference</span><span />
      </div>
      {MEASURES.map((def) => {
        const p = perf[def.key].portfolio;
        const mk = perf[def.key].mkt;
        const diff = def.vs && isNum(p) && isNum(mk) ? p - mk : null;
        const isOpen = open === def.key;
        return (
          <div key={def.key}>
            <button type="button" className="measure measure-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : def.key)}>
              <span>{def.label}</span>
              <span><Swap>{def.f(p)}</Swap></span>
              <span className="muted">{def.vs ? def.f(mk) : "–"}</span>
              <span>{diff != null ? <Delta value={diff} text={def.d(diff)} good={def.good ?? "up"} plain={!def.good} /> : <span className="faint">–</span>}</span>
              <ChevronRight size={15} className="chev" />
            </button>
            <Expand open={isOpen}>
              <div className="measure-detail">
                <p className="measure-note">{def.note}</p>
                <div className="table-scroll">
                  <table className="table tight">
                    <thead><tr><th /><th>Portfolio</th><th>Energy</th><th>Food</th><th>Market</th></tr></thead>
                    <tbody>
                      {parts.map(([k, name]) => (
                        <tr key={k}>
                          <td className={k === period ? "" : "muted"}>{name}</td>
                          {["portfolio", "energy", "food", "mkt"].map((who) => <td key={who}>{def.f(view.perf[k][def.key][who])}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </Expand>
          </div>
        );
      })}
    </div>
  );
}

function YearGrid({ doc, view, range }) {
  const [mode, setMode] = useState("excess");
  const years = view.years;
  const from = yearOf(doc.dates[range[0] + 1]);
  const to = yearOf(doc.dates[range[1]]);
  const rows = [];
  for (let decade = Math.floor(from / 10) * 10; decade <= to; decade += 10) {
    rows.push({
      label: `${decade}s`,
      cells: Array.from({ length: 10 }, (_, k) => {
        const year = decade + k;
        const j = years.year.indexOf(year);
        if (j < 0 || year < from || year > to) return null;
        const p = years.portfolio[j];
        const mk = years.mkt[j];
        const value = mode === "excess" ? p - mk : mode === "portfolio" ? p : mk;
        const part = years.months[j] < 12;
        return {
          key: String(year), value, part,
          text: mode === "excess" ? signed(value * 100, 0) : num(value * 100, 0),
          head: part ? `${year}, ${years.months[j]} months` : String(year),
          rows: [
            { label: "Portfolio", value: spct(p, 1) },
            { label: "Market", value: spct(mk, 1) },
            { label: "Difference", value: pp(p - mk, 1) },
            ...(years.infl && isNum(years.infl[j]) ? [{ label: "Inflation", value: pct(years.infl[j], 1) }] : []),
          ],
        };
      }),
    });
  }
  return (
    <Card
      title="Years"
      sub={mode === "excess" ? "Return minus market, pp" : "Return, %"}
      tools={<Segmented label="Year measure" value={mode} onChange={setMode} options={[{ value: "excess", label: "vs market" }, { value: "portfolio", label: "Portfolio" }, { value: "mkt", label: "Market" }]} />}
    >
      <Heatmap cols={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => `'${k}`)} rows={rows} max={mode === "excess" ? 0.25 : 0.4} />
    </Card>
  );
}

function Decades({ doc, view, range, focus, setFocus }) {
  const [shared, setShared] = useState(false);
  const list = view.decades.filter((d) => d.from >= range[0] && d.to <= range[1]);
  const curves = list.map((d) => ({ p: rebase(view.growth, d.from), m: rebase(doc.growth.mkt, d.from) }));
  let lo = Infinity;
  let hi = -Infinity;
  list.forEach((d, k) => {
    for (let i = d.from; i <= d.to; i++) {
      lo = Math.min(lo, curves[k].p[i], curves[k].m[i]);
      hi = Math.max(hi, curves[k].p[i], curves[k].m[i]);
    }
  });
  return (
    <Card
      title="Decades"
      sub="Growth of 1 per decade"
      tools={(
        <>
          <Legend items={[{ label: "Portfolio", color: C.portfolio }, { label: "Market", color: C.mkt }]} />
          <Segmented label="Scale" value={shared ? "shared" : "own"} onChange={(v) => setShared(v === "shared")} options={[{ value: "own", label: "Own axis" }, { value: "shared", label: "Shared axis" }]} />
        </>
      )}
    >
      {list.length ? (
        <div className="multiples">
          {list.map((d, k) => (
            <motion.button key={d.label} type="button" className="multiple" aria-pressed={focus === d.label} onClick={() => setFocus(focus === d.label ? null : d.label)} whileTap={{ scale: 0.98 }} transition={spring.responsive}>
              <span className="multiple-top"><span>{d.label}</span><Vs value={d.portfolio.ret - d.mkt.ret} digits={1} /></span>
              <span className="multiple-value">{pct(d.portfolio.ret, 1)}</span>
              <Mini
                height={52}
                domain={[d.from, d.to]}
                base={1}
                yDomain={shared ? [lo, hi] : undefined}
                series={[{ key: "m", values: curves[k].m, color: C.mkt, dim: true }, { key: "p", values: curves[k].p, color: C.portfolio }]}
              />
            </motion.button>
          ))}
        </div>
      ) : <div className="empty">No full decade in this period</div>}
    </Card>
  );
}

const SPEEDS = [{ value: 1, label: "1×" }, { value: 2, label: "2×" }, { value: 4, label: "4×" }];

function Replay({ doc, view, win }) {
  const range = win.shown;
  const [i0, i1] = range;
  const progress = useMotionValue(1);
  const [pos, setPos] = useState(i1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [lit, setLit] = useState(null);
  const run = useRef(null);
  useMotionValueEvent(progress, "change", (p) => setPos(Math.round(i0 + p * (i1 - i0))));

  const stop = () => {
    run.current?.stop();
    setPlaying(false);
  };
  const play = (rate = speed) => {
    run.current?.stop();
    if (progress.get() >= 0.999) progress.set(0);
    setPlaying(true);
    run.current = animate(progress, 1, { duration: (9 * (1 - progress.get())) / rate, ease: "linear", onComplete: () => setPlaying(false) });
  };
  // A new window shows the whole line again.
  useEffect(() => {
    run.current?.stop();
    setPlaying(false);
    progress.set(1);
    setPos(i1);
    return () => run.current?.stop();
  }, [i0, i1]);

  const p = rebase(view.growth, i0);
  const mk = rebase(doc.growth.mkt, i0);
  const at = clamp(pos, i0, i1);
  const moments = view.moments.map((mo, k) => ({ ...mo, n: k + 1 })).filter((mo) => mo.i > i0 && mo.i <= i1);
  const jump = (i) => {
    stop();
    progress.set((i - i0) / (i1 - i0));
  };

  return (
    <Card
      title="Replay"
      flush
      tools={(
        <>
          <Span dates={doc.dates} win={win} />
          <Legend items={[{ label: "Portfolio", color: C.portfolio }, { label: "Market", color: C.mkt }]} />
        </>
      )}
    >
      <div className="inner-split">
        <div style={{ minWidth: 0 }}>
          <div className="stats" style={{ padding: "0 8px" }}>
            <div className="stat"><span className="stat-label">Month</span><span className="stat-value"><Swap>{mon(doc.dates[at])}</Swap></span></div>
            <div className="stat"><span className="stat-label">Portfolio</span><span className="stat-value num">{money(p[at])}</span></div>
            <div className="stat"><span className="stat-label">Market</span><span className="stat-value num">{money(mk[at])}</span></div>
            <div className="stat">
              <span className="stat-label">Lead</span>
              <span className={`stat-value num ${p[at] >= mk[at] ? "up-text" : "down-text"}`}>{spct(p[at] / mk[at] - 1, 1)}</span>
            </div>
          </div>
          <div style={{ padding: "4px 18px 0" }}>
            <LineChart
              x={doc.dates}
              domain={range}
              onZoom={win.set}
              height={300}
              log
              reveal={progress}
              label="Growth of 1, portfolio and market"
              yFormat={tnum}
              tipFormat={money}
              hlines={[{ y: 1 }]}
              series={[line("portfolio", p, { area: true }), line("mkt", mk)]}
              markers={moments.filter((mo) => mo.i <= at).map((mo) => ({ i: mo.i, n: mo.n, series: "portfolio", on: lit === mo.n }))}
            />
          </div>
          <div className="replay-bar">
            <Button variant="primary" onClick={() => (playing ? stop() : play())}>
              {playing ? <Pause size={15} /> : <Play size={15} />}
              <Swap>{playing ? "Pause" : "Replay"}</Swap>
            </Button>
            <Slider label="Month" min={i0} max={i1} value={at} format={(v) => mon(doc.dates[v])} onChange={jump} />
            <Segmented label="Speed" options={SPEEDS} value={speed} onChange={(v) => { setSpeed(v); if (playing) play(v); }} />
          </div>
        </div>
        <div className="aside">
          <div className="side-label" style={{ padding: "10px 10px 6px" }}>Key moments, next 12 months</div>
          <div className="rows">
            {moments.length === 0 && <div className="empty">None in this period</div>}
            {moments.map((mo) => (
              <button key={mo.n} type="button" className="row" aria-pressed={lit === mo.n} onPointerEnter={() => setLit(mo.n)} onPointerLeave={() => setLit(null)} onClick={() => jump(mo.i)}>
                <span className="rank">{mo.n}</span>
                <span className="row-main">
                  <div className="row-title">{mo.title}</div>
                  <div className="row-sub">{mon(doc.dates[mo.i])}, market {spct(mo.mkt, 0)}</div>
                </span>
                <span className={`row-value ${mo.portfolio >= mo.mkt ? "up-text" : "down-text"}`}>{spct(mo.portfolio, 0)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}

export function Performance({ doc, view, period, range }) {
  const [focus, setFocus] = useState(null);   // a decade picked in the grid
  const dragged = useWindow(range);           // or a stretch dragged in the replay
  const decade = view.decades.find((d) => d.label === focus && d.from >= range[0] && d.to <= range[1]);
  const win = {
    shown: decade ? [decade.from, decade.to] : dragged.shown,
    zoomed: !!decade || dragged.zoomed,
    set: (w) => {
      setFocus(null);
      dragged.set(w);
    },
    reset: () => {
      setFocus(null);
      dragged.reset();
    },
  };
  return (
    <>
      <Card title="Measures" flush>
        <MeasureTable view={view} period={period} />
      </Card>
      <YearGrid doc={doc} view={view} range={range} />
      <Decades doc={doc} view={view} range={range} focus={decade ? focus : null} setFocus={setFocus} />
      <Replay doc={doc} view={view} win={win} />
    </>
  );
}

// ---------- Risk ----------
const ROLLING = [
  { value: "vol", label: "Volatility" },
  { value: "beta", label: "Beta" },
  { value: "sharpe", label: "Sharpe" },
  { value: "alpha", label: "Alpha" },
];

function Drawdowns({ doc, view, period, range }) {
  const [who, setWho] = useState("portfolio");
  const [pick, setPick] = useState(null);
  const dd = view.dd[windowKey(period)];
  const list = view.worst[period][who];
  const chosen = pick != null ? list[pick] : null;
  useEffect(() => setPick(null), [period, who]);
  const dragged = useWindow(range);
  // One of the five deepest shows itself with a year on either side. A drag in the chart takes over from it.
  const end = chosen ? chosen.to ?? range[1] : null;
  const win = {
    shown: chosen ? [Math.max(range[0], chosen.from - 12), Math.min(range[1], end + 12)] : dragged.shown,
    zoomed: !!chosen || dragged.zoomed,
    set: (w) => {
      setPick(null);
      dragged.set(w);
    },
    reset: () => {
      setPick(null);
      dragged.reset();
    },
  };
  return (
    <Card
      title="Drawdown"
      sub="Loss from the previous high"
      flush
      tools={(
        <>
          <Span dates={doc.dates} win={win} />
          <Legend items={[{ label: "Portfolio", color: C.portfolio }, { label: "Market", color: C.mkt }]} />
        </>
      )}
    >
      <div className="inner-split">
        <div style={{ padding: "6px 18px 14px", minWidth: 0 }}>
          <LineChart
            x={doc.dates}
            domain={win.shown}
            onZoom={win.set}
            height={320}
            zero
            label="Drawdown of portfolio and market"
            yFormat={tpct}
            tipFormat={pct}
            series={[line("portfolio", dd.portfolio, { area: true }), line("mkt", dd.mkt)]}
            bands={chosen ? [{ from: chosen.from, to: end, tone: "down" }] : []}
          />
        </div>
        <div className="aside">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 6px 8px 10px" }}>
            <span className="side-label" style={{ padding: 0 }}>Five deepest</span>
            <Segmented label="Series" value={who} onChange={setWho} options={[{ value: "portfolio", label: "Portfolio" }, { value: "mkt", label: "Market" }]} />
          </div>
          <div className="rows">
            {list.map((d, k) => (
              <button key={`${who}${d.from}`} type="button" className="row" aria-pressed={pick === k} onClick={() => setPick(pick === k ? null : k)}>
                <span className="rank">{k + 1}</span>
                <span className="row-main">
                  <div className="row-title">{mon(doc.dates[d.from])} to {mon(doc.dates[d.trough])}</div>
                  <div className="row-sub">{d.down} mo down, {d.up != null ? `${d.up} mo back` : "not recovered"}</div>
                </span>
                <span className="row-value down-text">{pct(d.depth, 1)}</span>
              </button>
            ))}
            {list.length === 0 && <div className="empty">No drawdown in this period</div>}
          </div>
        </div>
      </div>
    </Card>
  );
}

export function Risk({ doc, view, period, range }) {
  const [roll, setRoll] = useState("vol");
  const win = useWindow(range);
  const dist = view.dist[period];
  const sp = dist.stats.portfolio;
  const sm = dist.stats.mkt;
  const rolling = chartFor(roll, doc, view, period, range[0], {});

  // Histogram without the empty bins at both ends.
  const used = dist.portfolio.map((v, i) => v + dist.mkt[i] > 0);
  const a = Math.max(0, used.indexOf(true) - 1);
  const b = Math.min(used.length - 1, used.lastIndexOf(true) + 1);
  const edges = dist.edges.slice(a, b + 2);
  const shape = [
    ["Best month", spct(sp.best, 1), spct(sm.best, 1)],
    ["Positive months", pct(sp.positive, 0), pct(sm.positive, 0)],
    ["Ahead of market", pct(dist.capture.hit, 0), "–"],
    ["Skewness", num2(sp.skew), num2(sm.skew)],
    ["Excess kurtosis", num2(sp.kurt), num2(sm.kurt)],
  ];
  return (
    <>
      <div className="stats boxed" style={{ "--n": 5 }}>
        <Stat label="Worst month" value={sp.worst} format={(v) => pct(v, 1)} sub={<Vs value={sp.worst - sm.worst} digits={1} />} />
        <Stat label="VaR 5%" title="Value at risk: only 5% of months are worse" value={sp.var} format={(v) => pct(v, 1)} sub={<Vs value={sp.var - sm.var} digits={1} />} />
        <Stat label="Shortfall 5%" title="Expected shortfall: the average of the worst 5% of months" value={sp.cvar} format={(v) => pct(v, 1)} sub={<Vs value={sp.cvar - sm.cvar} digits={1} />} />
        <Stat label="Down capture" title="Portfolio return in months the market falls, as a share of the market's" value={dist.capture.down} format={(v) => pct(v, 0)} sub={<span>Falling markets</span>} />
        <Stat label="Up capture" title="Portfolio return in months the market rises, as a share of the market's" value={dist.capture.up} format={(v) => pct(v, 0)} sub={<span>Rising markets</span>} />
      </div>

      <Drawdowns doc={doc} view={view} period={period} range={range} />

      <Card
        title="Rolling"
        sub={rolling.sub}
        tools={(
          <>
            <Span dates={doc.dates} win={win} />
            <Legend items={legendOf(rolling.series)} />
            <Segmented label="Rolling measure" options={ROLLING} value={roll} onChange={setRoll} />
          </>
        )}
      >
        <LineChart x={doc.dates} domain={win.shown} onZoom={win.set} height={280} label={rolling.title} {...rolling} />
      </Card>

      <Card title="Distribution" sub="Monthly returns, months per 2% band" flush tools={<Legend items={[{ label: "Portfolio", color: C.portfolio, box: true }, { label: "Market", color: C.mkt }]} />}>
        <div className="inner-split">
          <div style={{ padding: "6px 18px 14px", minWidth: 0 }}>
            <Bars
              height={280}
              label="Distribution of monthly returns"
              labels={edges.slice(0, -1).map(String)}
              edges={edges.map(tpct)}
              tipHead={(i) => `${tpct(edges[i])} to ${tpct(edges[i + 1])}`}
              yFormat={tnum}
              fill={0.82}
              series={[{ key: "portfolio", label: "Portfolio", color: C.portfolio, values: dist.portfolio.slice(a, b + 1) }]}
              outline={{ label: "Market", color: C.mkt, values: dist.mkt.slice(a, b + 1) }}
            />
          </div>
          <div className="aside" style={{ padding: "0 0 8px" }}>
            <table className="table tight">
              <thead><tr><th /><th>Portfolio</th><th>Market</th></tr></thead>
              <tbody>
                {shape.map(([name, p, mk]) => <tr key={name}><td>{name}</td><td>{p}</td><td className="muted">{mk}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      </Card>
    </>
  );
}
