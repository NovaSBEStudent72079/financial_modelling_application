// Pieces that several pages use.
import { useEffect, useRef, useState } from "react";
import { Check, Minus, X, ZoomIn } from "lucide-react";
import { C, NAMES, num2, pct, pp, signed, spanLabel } from "./lib.js";
import { Delta } from "./ui.jsx";

// A chart series for one of the four return streams.
export const line = (key, values, extra) => ({ key, label: NAMES[key], color: C[key], values, ...extra });

// Difference to the market in percentage points, green when it helps.
export function Vs({ value, good = "up", digits = 2, plain }) {
  return <Delta value={value} text={pp(value, digits)} good={good} plain={plain} />;
}

// The stretch of months a chart shows inside its period. Dragging across the chart sets it, a new period starts over.
// `first` gives a chart a stretch to begin with.
export function useWindow(range, first) {
  const [i0, i1] = range;
  const [zoom, setZoom] = useState(() => first?.(range) ?? null);
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) setZoom(first?.([i0, i1]) ?? null);
    mounted.current = true;
  }, [i0, i1]);
  const zoomed = !!zoom && zoom[0] >= i0 && zoom[1] <= i1 && (zoom[0] > i0 || zoom[1] < i1);
  return { shown: zoomed ? zoom : range, zoomed, set: setZoom, reset: () => setZoom(null) };
}

// Above a chart: the months it shows and the way back to all of them. Before that, how to get closer.
export function Span({ dates, win }) {
  if (!win.zoomed) return <span className="chip hint"><ZoomIn size={12} />Drag to zoom</span>;
  return (
    <button type="button" className="chip" aria-pressed onClick={win.reset} title="Show the whole period">
      {spanLabel(dates, win.shown[0], win.shown[1])}<X size={12} />
    </button>
  );
}

// The verdict of a scorecard check as a small sign: passed, borderline, failed.
const MARKS = { good: [Check, "Passed"], watch: [Minus, "Borderline"], risk: [X, "Failed"] };
export function Mark({ status }) {
  const [Icon, word] = MARKS[status];
  return <span className={`mark ${status}`} role="img" aria-label={word} title={word}><Icon size={12} strokeWidth={3} /></span>;
}

// The notebook's measures: how to print them, which direction is better and what they are.
export const MEASURES = [
  { key: "ret", label: "Annualised return", f: pct, d: pp, good: "up", vs: true, note: "Mean monthly return times 12." },
  { key: "vol", label: "Annualised volatility", f: pct, d: pp, good: "down", vs: true, note: "Standard deviation of monthly returns times √12." },
  { key: "sharpe", label: "Sharpe ratio", f: num2, d: signed, good: "up", vs: true, note: "Return above the T-bill rate per unit of volatility." },
  { key: "alpha", label: "Alpha", f: pct, note: "Annualised intercept of the excess return regressed on the market's excess return." },
  { key: "t", label: "t-stat of alpha", f: num2, note: "Above 1.96 the alpha differs from zero at the 5% level." },
  { key: "beta", label: "Beta", f: num2, d: signed, vs: true, note: "Slope of the same regression. Not annualised." },
  { key: "te", label: "Tracking error", f: pct, note: "Annualised volatility of the return difference to the market." },
  { key: "ir", label: "Information ratio", f: num2, note: "Annualised return difference to the market per unit of tracking error." },
  { key: "mdd", label: "Max drawdown", f: pct, d: pp, good: "up", vs: true, note: "Largest loss from an earlier high." },
];

export const windowKey = (period) => (period === "oos" ? "oos" : "full");

// The scorecard's rules in words. The same thresholds are applied in pagesA.jsx.
export const RULES = [
  ["Return", "above the market", "less than 1 pp below"],
  ["Volatility", "at or below the market", "less than 1 pp above"],
  ["Sharpe", "above the market", "less than 0.05 below"],
  ["Alpha", "positive, t at least 1.96", "positive"],
  ["Drawdown", "no deeper than the market", "up to 5 pp deeper"],
  ["Beta", "below 1", "below 1.1"],
  ["High inflation", "return above the market", "less than 1 pp below"],
  ["Out-of-sample", "return above the market", "less than 1 pp below"],
];

export const FREQS = [
  { value: "M", label: "Monthly" },
  { value: "Q", label: "Quarterly" },
  { value: "A", label: "Annual" },
];
