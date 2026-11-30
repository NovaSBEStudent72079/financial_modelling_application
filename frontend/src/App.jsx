// The frame around the pages: navigation, top bar and the assumptions panel.
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Bookmark, BookOpen, Coins, Download, Flame, Layers, LayoutGrid, Scale, ShieldAlert, SlidersHorizontal, TrendingUp, X,
} from "lucide-react";
import { clamp, download, dur, mon, pageVariants, spanLabel, spring } from "./lib.js";
import { Button, Counter, Segmented, Select, Slider, Stepper, Swap, Switch } from "./ui.jsx";
import { FREQS } from "./parts.jsx";
import { Overview, Performance, Risk } from "./pagesA.jsx";
import { Allocation, Costs, Etfs, Inflation, Method } from "./pagesB.jsx";
import { LiveStatus } from "./status.jsx";

const PAGES = [
  { id: "overview", label: "Overview", icon: LayoutGrid, view: Overview, period: true, basis: true },
  { id: "performance", label: "Performance", icon: TrendingUp, view: Performance, period: true, basis: true },
  { id: "risk", label: "Risk", icon: ShieldAlert, view: Risk, period: true, basis: true },
  { id: "inflation", label: "Inflation", icon: Flame, view: Inflation, basis: true },
  { id: "allocation", label: "Allocation", icon: Scale, view: Allocation },
  { id: "costs", label: "Costs", icon: Coins, view: Costs },
  { id: "etfs", label: "ETF check", icon: Layers, view: Etfs },
  { id: "method", label: "Method", icon: BookOpen, view: Method, months: false },
];
const PERIODS = [
  { value: "full", label: "Full" },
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

export default function App({ fresh, answered, send, live }) {
  const [page, setPage] = useState("overview");
  const [statusOpen, setStatusOpen] = useState(false);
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
  // The status menu opens with a fresh connection test, unless one ran in the last minute.
  const ping = () => request(latest.current, { quiet: true, ping: true });
  useEffect(() => {
    if (!statusOpen || live?.pinging) return;
    const last = Math.max(0, ...Object.values(live?.sources ?? {}).map((s) => s.ping?.at ?? 0));
    if ((live?.now ?? 0) - last > 60) ping();
  }, [statusOpen]);
  // While a test runs, ask for its result.
  useEffect(() => {
    if (!live?.pinging) return undefined;
    const timer = setTimeout(() => {
      if (!dirty.current) request(latest.current, { quiet: true });
    }, 700);
    return () => clearTimeout(timer);
  }, [live]);

  const defaults = { ...doc.limits.defaults, weight: doc.assumptions.weightCal };   // the notebook settings
  const preset = (p) => {
    const a = { ...defaults, ...p.a };
    if (p.a.years) a.years = [p.a.years[0], doc.limits.years[1]];
    return a;
  };
  const pending = answered < sent;
  const stale = useLag(pending, 220);
  const current = PAGES.find((p) => p.id === page);
  const View = current.view;
  const T = doc.dates.length - 1;
  const window_ = period === "ins" && current.period ? [0, doc.splitIndex] : period === "oos" && current.period ? [doc.splitIndex, T] : [0, T];

  // The months on screen. The ETF check has its own, shorter history.
  const etfDates = page === "etfs" ? doc.etf?.dates : null;
  const months = etfDates ? `${mon(etfDates[1])} – ${mon(etfDates[etfDates.length - 1])}` : spanLabel(doc.dates, window_[0], window_[1]);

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
            <div className="brand-sub">Group AK, Nova SBE</div>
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
        <LiveStatus live={live} doc={doc} open={statusOpen} setOpen={setStatusOpen} ping={ping} />
      </aside>

      <div className="main">
        <header className="top">
          <div className="crumb">
            <b><Swap>{current.label}</Swap></b>
            {current.months !== false && <span className="chip"><Swap>{months}</Swap></span>}
          </div>
          {current.period && <Segmented options={PERIODS} value={period} onChange={setPeriod} label="Period" />}
          {current.basis && <Segmented options={BASES} value={basis} onChange={setBasis} label="Returns" />}
          <Button onClick={exportCsv} title="Download the growth of 1 as CSV"><Download size={14} /><span className="btn-label">Export</span></Button>
          <Button aria-pressed={panel} title="Assumptions" onClick={() => setPanel((v) => !v)}>
            <SlidersHorizontal size={14} />{!panel && <span className="btn-label">Assumptions</span>}
          </Button>
          <TopProgress active={pending} />
        </header>
        <motion.div className="content" ref={scroller} layoutScroll>
          <AnimatePresence mode="wait" initial>
            <motion.div key={page} className={`page ${stale ? "stale" : ""}`} aria-busy={pending} variants={pageVariants} initial="hidden" animate="show" exit={{ opacity: 0, transition: { duration: dur.instant } }}>
              <View doc={doc} view={doc[basis]} basis={basis} period={current.period ? period : "full"} range={window_} go={setPage} change={change} pending={pending} retry={() => request(draft, { retry: true })} status={() => setStatusOpen(true)} />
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
              close={() => setPanel(false)}
              view={PRESETS.find((p) => same(draft, preset(p)))?.id ?? null}
              setView={(id) => apply(preset(PRESETS.find((p) => p.id === id)))}
            />
          </motion.aside>
        )}
      </AnimatePresence>
    </div>
  );
}

function Assumptions({ doc, draft, change, close, view, setView }) {
  const [minYear, maxYear] = doc.limits.years;
  const gap = doc.limits.minYears;
  const weight = draft.calibrated ? doc.assumptions.weightCal : draft.weight ?? doc.assumptions.weightCal;
  return (
    <div className="panel">
      <div className="panel-head">
        <span className="panel-title">Assumptions</span>
        <Button variant="ghost square" aria-label="Close assumptions" onClick={close}><X size={15} /></Button>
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
            <span className="field-label">Volatility rule</span>
            <Switch label="Weight from the volatility rule" checked={draft.calibrated} onChange={(calibrated) => change({ calibrated, weight })} />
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
            <span className="field-label">Costs</span>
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
    </div>
  );
}
