// The status menu at the bottom left: is every data source connected, what did it deliver, how fast does it answer.
import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Activity, Calculator, ChartCandlestick, Landmark, Library, LoaderCircle, X } from "lucide-react";
import { dur, ease, isNum, mon, num, reduced, spring } from "./lib.js";
import { Button, Counter } from "./ui.jsx";

const SOURCES = [
  // with the CRSP database the files were built from, as the notebook prints it in section 3
  { key: "french", name: "Kenneth French Data Library", icon: Library, what: (s) => (s.version ? `49 industries and factors, CRSP ${s.version}` : "49 Industry Portfolios, F-F factors") },
  { key: "cpi", name: "FRED", icon: Landmark, what: (s) => (s.route && s.route !== "FRED" ? `CPIAUCSL through ${s.route}` : "CPIAUCSL") },
  { key: "etf", name: "Yahoo Finance", icon: ChartCandlestick, what: () => "XLE, XLP" },
];
const WORD = { ok: "OK", wait: "Wait", fail: "Down" };
// Heights in px, as in .flow-card and .flow-sources. The connecting lines are drawn from them.
const CARD = 112;
const GAP = 8;
const TOTAL = SOURCES.length * CARD + (SOURCES.length - 1) * GAP;
const LINES = 52;

// OK means the data is loaded. A connection test that fails later shows in the ping, the data stays in memory.
const stateOf = (s) => (s?.state === "ready" ? "ok" : s?.state === "failed" ? "fail" : "wait");
const clock = (at) => new Date(at * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

function Source({ def, s = {} }) {
  const state = stateOf(s);
  return (
    <div className="flow-card">
      <div className="flow-top">
        <def.icon size={15} strokeWidth={1.9} />
        <span className="flow-name">{def.name}</span>
        <span className={`pill ${state}`}>{WORD[state]}</span>
      </div>
      <div className="flow-line">{def.what(s)}</div>
      <div className="flow-facts">
        <span><i>Ping</i><b className={s.ping && !s.ping.ok ? "down-text" : ""}>{s.ping?.ok ? <Counter value={s.ping.ms} format={(v) => `${v} ms`} /> : s.ping ? "none" : "–"}</b></span>
        <span><i>Months</i><b>{isNum(s.rows) ? num(s.rows, 0) : "–"}</b></span>
        <span><i>Period</i><b>{s.first ? `${mon(s.first)} – ${mon(s.last)}` : "–"}</b></span>
      </div>
      <div className="flow-line">
        {s.state === "failed" ? `No answer, ${s.error}` : isNum(s.rows) ? `Loaded ${clock(s.at)} in ${num(s.seconds, 1)} s` : "Loading"}
      </div>
    </div>
  );
}

export function LiveStatus({ live, doc, open, setOpen, ping }) {
  const box = useRef(null);
  const sources = live?.sources ?? {};
  const states = SOURCES.map((def) => stateOf(sources[def.key]));
  const overall = states.includes("fail") ? "fail" : states.includes("wait") ? "wait" : "ok";

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => {
      if (!box.current?.contains(e.target)) setOpen(false);
    };
    const key = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <div ref={box} className="live">
      <AnimatePresence>
        {open && (
          <motion.div
            className="live-menu"
            role="dialog"
            aria-label="Live status"
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: spring.snappy }}
            exit={{ opacity: 0, y: 6, scale: 0.98, transition: { duration: dur.exit, ease: ease.exit } }}
          >
            <div className="live-head">
              <b>Live status</b>
              <Button onClick={ping} disabled={!!live?.pinging} title="Test the connection to every source now">
                {live?.pinging ? <LoaderCircle size={14} className="spin" /> : <Activity size={14} />}Ping
              </Button>
              <Button variant="ghost square" aria-label="Close" onClick={() => setOpen(false)}><X size={15} /></Button>
            </div>
            <div className="flow">
              <div className="flow-sources">
                {SOURCES.map((def) => <Source key={def.key} def={def} s={sources[def.key]} />)}
              </div>
              <svg className="flow-lines" width={LINES} height={TOTAL} aria-hidden>
                {SOURCES.map((def, k) => {
                  const y = k * (CARD + GAP) + CARD / 2;
                  const d = `M0,${y} C${LINES / 2},${y} ${LINES / 2},${TOTAL / 2} ${LINES},${TOTAL / 2}`;
                  return (
                    <g key={def.key} className={states[k]}>
                      <path d={d} />
                      {/* a point travelling along the line while the source answers */}
                      {!reduced && states[k] === "ok" && (
                        <circle r={2.5}>
                          <animateMotion dur="2.4s" begin={`${k * 0.6}s`} repeatCount="indefinite" path={d} calcMode="spline" keyPoints="0;1" keyTimes="0;1" keySplines="0.4 0 0.2 1" />
                        </circle>
                      )}
                    </g>
                  );
                })}
              </svg>
              <div className="flow-node">
                <span className="flow-core"><Calculator size={18} strokeWidth={1.8} /></span>
                <b>Backtest</b>
                <span>{num(doc.dates.length - 1, 0)} months</span>
                <span>{isNum(doc.seconds) ? `in ${num(doc.seconds, 2)} s` : ""}</span>
              </div>
            </div>
            <p className="live-note">Fetched from the APIs when the app starts. The repository holds no data files.</p>
          </motion.div>
        )}
      </AnimatePresence>
      <button type="button" className={`live-pill ${overall}`} aria-expanded={open} title="Live status" onClick={() => setOpen(!open)}>
        <i /><span className="hide-narrow">{overall === "ok" ? "Live" : overall === "wait" ? "Loading" : "Issue"}</span>
      </button>
    </div>
  );
}
