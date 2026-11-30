// What is on screen before the numbers arrive: the frame of the page as placeholders and the loading steps.
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, LoaderCircle, RotateCcw, TriangleAlert } from "lucide-react";
import { dur, spring } from "./lib.js";
import { Button, Skeleton, TextReveal } from "./ui.jsx";

// The four steps and their share of the bar.
const STEPS = [
  { key: "french", label: "Returns", from: "Kenneth French Data Library", share: 0.5 },
  { key: "cpi", label: "Inflation", from: "FRED", share: 0.15 },
  { key: "etf", label: "ETF prices", from: "Yahoo Finance", share: 0.1 },
  { key: "build", label: "Portfolio", from: "Weight, backtest, measures", share: 0.25 },
];
const WORD = { ready: "Done", loading: "Loading", waiting: "Waiting", failed: "No answer" };

function Icon({ state }) {
  const shape = state === "ready" ? <Check size={13} strokeWidth={3} /> : state === "failed" ? <TriangleAlert size={13} strokeWidth={2.4} />
    : state === "loading" ? <LoaderCircle size={14} className="spin" /> : <i />;
  return (
    <span className={`boot-icon ${state}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={state} initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.5, opacity: 0 }} transition={spring.snappy}>
          {shape}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Steps({ boot, onRetry }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const began = performance.now();
    const timer = setInterval(() => setSeconds((performance.now() - began) / 1000), 200);
    return () => clearInterval(timer);
  }, []);

  const sources = boot?.sources ?? {};
  const stateOf = (key) => {
    if (key === "build") return boot?.stage === "build" ? "loading" : "waiting";
    const s = sources[key] ?? "loading";
    return s === "ready" || s === "loading" ? s : "failed";
  };
  const states = STEPS.map((step) => stateOf(step.key));
  // Finished steps fill their share. The running ones creep towards theirs, so the bar never stands still.
  const done = STEPS.reduce((sum, step, i) => sum + (states[i] === "ready" || states[i] === "failed" ? step.share : 0), 0);
  const running = STEPS.reduce((sum, step, i) => sum + (states[i] === "loading" ? step.share : 0), 0);
  const shown = boot?.error ? done : done + running * 0.9 * (1 - Math.exp(-seconds / 7));

  return (
    <div className="boot-card" role="status" aria-live="polite">
      <div className="boot-head">
        <b>{boot?.error ? boot.error : "Loading market data"}</b>
        <span className="muted num">{boot?.error ? boot.detail : `${Math.floor(seconds)} s`}</span>
      </div>
      <div className="boot-bar">
        <motion.i initial={{ width: "0%" }} animate={{ width: `${Math.max(2, shown * 100)}%` }} transition={spring.smooth} />
      </div>
      <div className="boot-steps">
        {STEPS.map((step, i) => (
          <div key={step.key} className={`boot-step ${states[i]}`}>
            <Icon state={states[i]} />
            <span className="boot-label">{step.label}</span>
            <span className="boot-from">{step.from}</span>
            <span className="boot-state">{WORD[states[i]]}</span>
          </div>
        ))}
      </div>
      {boot?.error && <Button onClick={onRetry} style={{ marginTop: 14 }}><RotateCcw size={14} />Try again</Button>}
    </div>
  );
}

export function Boot({ boot, onRetry }) {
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
        <div className="nav">
          {[86, 104, 52, 78, 90, 60, 84, 70].map((w, i) => (
            <div key={i} className="nav-item">
              <Skeleton width={16} height={16} delay={i * 0.06} />
              <span className="hide-narrow"><Skeleton width={w} height={11} delay={i * 0.06} /></span>
            </div>
          ))}
        </div>
      </aside>
      <div className="main">
        <header className="top">
          <div className="crumb">
            <span className="hide-narrow">Inflation Portfolio</span>
            <span>/</span>
            <b>Overview</b>
          </div>
          <Skeleton width={268} height={32} style={{ borderRadius: 10 }} />
          <Skeleton width={104} height={32} style={{ borderRadius: 10 }} delay={0.1} />
        </header>
        <div className="content">
          <motion.div className="page" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: dur.standard }}>
            <header className="page-head">
              <TextReveal text="Inflation Portfolio Strategy" className="h1" />
            </header>
            <section className="card">
              <div className="stats in-card">
                {[0, 1, 2, 3, 4, 5, 6].map((k) => (
                  <div key={k} className="stat">
                    <Skeleton width="62%" height={11} delay={k * 0.07} />
                    <Skeleton width="78%" height={22} delay={k * 0.07} />
                    <Skeleton width="48%" height={11} delay={k * 0.07} />
                  </div>
                ))}
              </div>
              <div className="boot-chart">
                <Skeleton height="100%" style={{ borderRadius: 12 }} />
                <Steps boot={boot} onRetry={onRetry} />
              </div>
            </section>
            <div className="cols">
              {[0, 1].map((k) => (
                <section key={k} className="card">
                  <div className="card-body" style={{ display: "grid", gap: 12, paddingTop: 18 }}>
                    <Skeleton width={120} height={13} delay={0.2 + k * 0.1} />
                    {[92, 74, 86, 60].map((w, i) => <Skeleton key={i} width={`${w}%`} height={14} delay={0.2 + k * 0.1 + i * 0.05} />)}
                  </div>
                </section>
              ))}
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
