// The frame around the pages: navigation, top bar and the assumptions panel.
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Bookmark, BookOpen, Coins, Download, Flame, Layers, LayoutGrid, LoaderCircle, RotateCcw, Scale, ShieldAlert, SlidersHorizontal, TrendingUp, X,
} from "lucide-react";
import { C, clamp, download, dur, mon, pageVariants, spanLabel, spring } from "./lib.js";
import { Badge, Button, Counter, KV, Segmented, Select, Slider, Stepper, Swap, Switch, TextReveal } from "./ui.jsx";
import { FREQS } from "./parts.jsx";
import { Overview, Performance, Risk } from "./pagesA.jsx";
import { Allocation, Costs, Etfs, Inflation, Method } from "./pagesB.jsx";

const PAGES = [
  { id: "overview", label: "Overview", title: "Inflation Portfolio Strategy", icon: LayoutGrid, view: Overview, period: true, basis: true },
  { id: "performance", label: "Performance", title: "Performance", icon: TrendingUp, view: Performance, period: true, basis: true },
  { id: "risk", label: "Risk", title: "Risk", icon: ShieldAlert, view: Risk, period: true, basis: true },
  { id: "inflation", label: "Inflation", title: "Inflation regimes", icon: Flame, view: Inflation, basis: true },
  { id: "allocation", label: "Allocation", title: "Allocation", icon: Scale, view: Allocation },
  { id: "costs", label: "Costs", title: "Costs and rebalancing", icon: Coins, view: Costs },
  { id: "etfs", label: "ETF check", title: "ETF implementation", icon: Layers, view: Etfs },
  { id: "method", label: "Method", title: "Method and data", icon: BookOpen, view: Method },
];
const PERIODS = [
  { value: "full", label: "Full sample" },
  { value: "ins", label: "In-sample" },
  { value: "oos", label: "Out-of-sample" },
];
const BASES = [
  { value: "gross", label: "Gross" },
  { value: "net", label: "Net" },
];
const PRESETS = [
  { id: "notebook", label: "Notebook settings", a: {} },
  { id: "monthly", label: "Monthly rebalancing", a: { freq: "M" } },
  { id: "equal", label: "Equal weights", a: { calibrated: false, weight: 50 } },
  { id: "energy", label: "Energy only", a: { calibrated: false, weight: 100 } },
  { id: "costly", label: "High costs, 50 bps", a: { tc: 50 } },
  { id: "recent", label: "Sample from 1990", a: { years: [1990, null], split: 2007 } },
];

const KEYS = ["years", "split", "freq", "calibrated", "weight", "tc", "threshold"];
// What Python gets. With the volatility rule on, the weight is its result and is not sent.
const toRequest = (a) => ({ ...Object.fromEntries(KEYS.map((k) => [k, a[k]])), weight: a.calibrated ? null : a.weight });
const same = (a, b) => JSON.stringify(toRequest(a)) === JSON.stringify(toRequest(b));

// True only once `on` has lasted `ms`. Keeps a quick answer from flashing a loading state.
function useLag(on, ms) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) {
      setLate(false);
      return undefined;
    }
    const timer = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return late;
}

// A thin line under the top bar: creeps forward while Python works, runs to the end when it has answered.
function TopProgress({ active }) {
  return (
    <AnimatePresence>
      {active && (
        <motion.span
          className="top-progress"
          initial={{ scaleX: 0, opacity: 1 }}
          animate={{ scaleX: 0.9, transition: { duration: 5, ease: [0.1, 0.7, 0.2, 1] } }}
          exit={{ scaleX: 1, opacity: 0, transition: { scaleX: { duration: 0.2 }, opacity: { duration: 0.25, delay: 0.15 } } }}
        />
      )}
    </AnimatePresence>
  );
}

const keyOf = (a) => JSON.stringify(toRequest(a));
const SOURCES = [["french", "French"], ["cpi", "FRED"], ["etf", "Yahoo"]];

export default function App({ fresh, answered, send }) {
  const [page, setPage] = useState("overview");
  const [period, setPeriod] = useState("full");
  const [basis, setBasis] = useState("gross");
  const [panel, setPanel] = useState(() => window.innerWidth >= 1340);
  const [draft, setDraft] = useState(fresh.assumptions);
  const [sent, setSent] = useState(answered);
  const [recalled, setRecalled] = useState(null);   // a page seen before, shown until Python has confirmed it
  const seen = useRef(new Map());                   // pages by their assumptions
  const asked = useRef({ n: answered, key: keyOf(fresh.assumptions) });
  const dirty = useRef(false);
  const pause = useRef(0);
  const polls = useRef(0);
  const latest = useRef(draft);
  latest.current = draft;
  const scroller = useRef(null);
  const doc = recalled ?? fresh;

  // Send the assumptions to Python. A page seen before is shown at once, the answer then replaces it.
  const request = (a, { quiet = false, ...more } = {}) => {
    const key = keyOf(a);
    const n = send({ a: toRequest(a), ...more });
    asked.current = { n, key };
    if (quiet) return;
    const hit = seen.current.get(key) ?? null;
    setRecalled(hit);
    if (!hit) setSent(n);
  };
  // A control changes the draft at once. Buttons send right away, sliders once the hand has rested.
  const change = (patch, rest = 0) => {
    dirty.current = true;
    pause.current = rest;
    setDraft((d) => ({ ...d, ...patch }));
  };
  const apply = (a) => {
    dirty.current = true;
    pause.current = 0;
    setDraft(a);
  };
  useEffect(() => {
    if (!dirty.current) return undefined;
    const timer = setTimeout(() => {
      dirty.current = false;
      request(draft);
    }, pause.current);
    return () => clearTimeout(timer);
  }, [draft]);
  // An answer from Python: remember the page. Python may have pulled a value back into range, so it also corrects the draft.
  useEffect(() => {
    const pages = seen.current;
    pages.set(keyOf(fresh.assumptions), fresh);
    if (answered >= asked.current.n) {
      pages.set(asked.current.key, fresh);
      setRecalled(null);
      if (!dirty.current) setDraft(fresh.assumptions);
    }
    while (pages.size > 24) pages.delete(pages.keys().next().value);
  }, [fresh, answered]);
  // A source that was still loading when this page was calculated: ask again until it has arrived.
  useEffect(() => {
    const late = Object.values(fresh.sources ?? {}).includes("loading");
    if (!late || polls.current > 60) return undefined;
    const timer = setTimeout(() => {
      polls.current += 1;
      if (!dirty.current) request(latest.current, { quiet: true });
    }, 1500);
    return () => clearTimeout(timer);
  }, [fresh, answered]);
  // Once at the start: name the saved views, so Python can calculate them before anyone clicks.
  useEffect(() => {
    request(draft, { quiet: true, warm: PRESETS.map((p) => toRequest(preset(p))) });
  }, []);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [page]);

  const defaults = { ...doc.limits.defaults, weight: doc.assumptions.weightCal };
  const preset = (p) => {
    const a = { ...defaults, ...p.a };
    if (p.a.years) a.years = [p.a.years[0], doc.limits.years[1]];
    return a;
  };
  const pending = answered < sent;
  const stale = useLag(pending, 220);
  const current = PAGES.find((p) => p.id === page);
  const View = current.view;
  const a = doc.assumptions;
  const T = doc.dates.length - 1;
  const window_ = period === "ins" && current.period ? [0, doc.splitIndex] : period === "oos" && current.period ? [doc.splitIndex, T] : [0, T];

  const exportCsv = () => {
    const head = ["month", "portfolio_gross", "portfolio_net", "market", "energy", "food", "cpi_yoy", "high_inflation"];
    const rows = doc.dates.map((d, i) => [d, doc.gross.growth[i], doc.net.growth[i], doc.growth.mkt[i], doc.growth.energy[i], doc.growth.food[i], doc.infl?.[i], doc.high?.[i]]);
    download("inflation-portfolio-growth-of-1.csv", [head, ...rows]);
  };

  return (
    <div className="app">
      <aside className="side">
        <div className="brand">
          <span className="brand-mark">AK</span>
          <span className="hide-narrow">
            <div className="brand-name">Inflation Portfolio</div>
            <div className="brand-sub">Group AK · Nova SBE</div>
          </span>
        </div>
        <nav className="nav" aria-label="Pages">
          <motion.span className="nav-thumb" initial={false} animate={{ y: PAGES.indexOf(current) * 36 }} transition={spring.snappy} />
          {PAGES.map((p) => (
            <button key={p.id} type="button" className="nav-item" aria-current={p.id === page ? "page" : undefined} onClick={() => setPage(p.id)} title={p.label}>
              <p.icon size={16} strokeWidth={1.9} />
              <span className="hide-narrow">{p.label}</span>
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <div className="status"><i />Data to {mon(doc.dates[T])}</div>
          <div className="sources">
            {SOURCES.map(([key, name]) => {
              const state = doc.sources?.[key] ?? "ready";
              const tone = state === "ready" ? "ok" : state === "loading" ? "wait" : "fail";
              return <span key={key} className={tone} title={state === "ready" ? `${name}: loaded` : state === "loading" ? `${name}: loading` : `${name}: no answer`}><i />{name}</span>;
            })}
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="top">
          <div className="crumb">
            <span className="hide-narrow">Inflation Portfolio</span>
            <span>/</span>
            <b><Swap>{current.label}</Swap></b>
            <AnimatePresence>
              {pending && (
                <motion.span className="busy" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: dur.fast }}>
                  <LoaderCircle className="spin" size={14} />Updating
                </motion.span>
              )}
            </AnimatePresence>
          </div>
          {current.period && <Segmented options={PERIODS} value={period} onChange={setPeriod} label="Period" />}
          {current.basis && <Segmented options={BASES} value={basis} onChange={setBasis} label="Returns" />}
          <Button onClick={exportCsv}><Download size={14} />Export</Button>
          <Button aria-pressed={panel} title="Assumptions" onClick={() => setPanel((v) => !v)}>
            <SlidersHorizontal size={14} />{!panel && <span className="hide-narrow">Assumptions</span>}
          </Button>
          <TopProgress active={pending} />
        </header>
        <motion.div className="content" ref={scroller} layoutScroll>
          <AnimatePresence mode="wait" initial>
            <motion.div key={page} className={`page ${stale ? "stale" : ""}`} aria-busy={pending} variants={pageVariants} initial="hidden" animate="show" exit={{ opacity: 0, transition: { duration: dur.instant } }}>
              <header className="page-head">
                <TextReveal text={current.title} className="h1" />
                <div className="chips">
                  <span className="chip"><i style={{ background: C.energy }} />Energy <b>{a.weight}%</b></span>
                  <span className="chip"><i style={{ background: C.food }} />Food <b>{100 - a.weight}%</b></span>
                  <span className="chip">{FREQS.find((f) => f.value === a.freq).label}</span>
                  <span className="chip"><b>{a.tc} bps</b></span>
                  <span className="chip"><Swap>{spanLabel(doc.dates, window_[0], window_[1])}</Swap></span>
                </div>
              </header>
              <View doc={doc} view={doc[basis]} basis={basis} period={current.period ? period : "full"} range={window_} go={setPage} change={change} pending={pending} retry={() => request(draft, { retry: true })} />
            </motion.div>
          </AnimatePresence>
        </motion.div>
      </div>

      <AnimatePresence initial={false}>
        {panel && (
          <motion.aside className="panel-wrap" initial={{ width: 0 }} animate={{ width: 312 }} exit={{ width: 0 }} transition={spring.morph}>
            <Assumptions
              doc={doc}
              draft={draft}
              change={change}
              isDefault={same(draft, defaults)}
              close={() => setPanel(false)}
              reset={() => apply(defaults)}
              view={PRESETS.find((p) => same(draft, preset(p)))?.id ?? null}
              setView={(id) => apply(preset(PRESETS.find((p) => p.id === id)))}
            />
          </motion.aside>
        )}
      </AnimatePresence>
    </div>
  );
}

function Assumptions({ doc, draft, change, isDefault, reset, close, view, setView }) {
  const [minYear, maxYear] = doc.limits.years;
  const gap = doc.limits.minYears;
  const weight = draft.calibrated ? doc.assumptions.weightCal : draft.weight ?? doc.assumptions.weightCal;
  const T = doc.dates.length - 1;
  return (
    <div className="panel">
      <div className="panel-head">
        <span className="panel-title">Assumptions</span>
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Badge tone={isDefault ? "" : "info"}>{isDefault ? "Notebook" : "Changed"}</Badge>
          <Button variant="ghost square" aria-label="Close assumptions" onClick={close}><X size={15} /></Button>
        </span>
      </div>

      <Select
        label="Saved view"
        icon={Bookmark}
        placeholder="Custom"
        value={view}
        onChange={setView}
        options={PRESETS.map((p) => ({ value: p.id, label: p.label }))}
      />

      <div className="group">
        <div className="field">
          <div className="field-row">
            <span className="field-label">Sample</span>
            <span className="field-value">{draft.years[0]} – {draft.years[1]}</span>
          </div>
          <Slider
            label="Sample"
            min={minYear}
            max={maxYear}
            minGap={2 * gap}
            value={draft.years}
            onChange={(years) => change({ years, split: clamp(draft.split, years[0] + gap - 1, years[1] - gap) }, 220)}
          />
        </div>
        <div className="field">
          <div className="field-row">
            <span className="field-label">In-sample ends</span>
            <span className="field-value">Dec {draft.split}</span>
          </div>
          <Slider label="In-sample ends" min={draft.years[0] + gap - 1} max={draft.years[1] - gap} value={draft.split} onChange={(split) => change({ split }, 220)} />
        </div>
      </div>

      <div className="group">
        <div className="field">
          <span className="field-label">Rebalancing</span>
          <Segmented block options={FREQS} value={draft.freq} onChange={(freq) => change({ freq })} label="Rebalancing" />
        </div>
        <div className="field">
          <div className="field-row">
            <span className="field-label">Weight from volatility rule</span>
            <Switch label="Weight from volatility rule" checked={draft.calibrated} onChange={(calibrated) => change({ calibrated, weight })} />
          </div>
          <div className="field-row">
            <span className="field-label">Energy / Food</span>
            <span className="field-value">
              <Counter value={weight} format={(v) => `${v}%`} /> / <Counter value={100 - weight} format={(v) => `${v}%`} />
            </span>
          </div>
          <Slider accent label="Energy weight" min={0} max={100} value={weight} disabled={draft.calibrated} format={(v) => `${v}%`} onChange={(w) => change({ weight: w }, 220)} />
        </div>
      </div>

      <div className="group">
        <div className="field">
          <div className="field-row">
            <span className="field-label">Trading costs</span>
            <Stepper label="trading costs" min={0} max={50} step={5} value={draft.tc} format={(v) => `${v} bps`} onChange={(tc) => change({ tc }, 140)} />
          </div>
        </div>
        <div className="field">
          <div className="field-row">
            <span className="field-label">Inflation threshold</span>
            <Stepper label="inflation threshold" min={2} max={10} step={0.5} value={draft.threshold} format={(v) => `${v.toFixed(1)}%`} onChange={(threshold) => change({ threshold }, 140)} />
          </div>
        </div>
      </div>

      <div className="group">
        <KV label="In-sample">{spanLabel(doc.dates, 0, doc.splitIndex)}</KV>
        <KV label="Out-of-sample">{spanLabel(doc.dates, doc.splitIndex, T)}</KV>
        <KV label="Months">{T}</KV>
      </div>

      <Button variant="primary block" disabled={isDefault} onClick={reset}><RotateCcw size={15} />Reset to notebook settings</Button>
    </div>
  );
}
