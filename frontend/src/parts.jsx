// Pieces that several pages use.
import { CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";
import { C, NAMES, num2, pct, pp, signed } from "./lib.js";
import { Badge, Delta } from "./ui.jsx";

// A chart series for one of the four return streams.
export const line = (key, values, extra) => ({ key, label: NAMES[key], color: C[key], values, ...extra });

// Difference to the market in percentage points, green when it helps.
export function Vs({ value, good = "up", digits = 2, plain }) {
  return <Delta value={value} text={pp(value, digits)} good={good} plain={plain} />;
}

const STATUS = {
  good: { text: "Good", icon: CircleCheck },
  watch: { text: "Watch", icon: CircleAlert },
  risk: { text: "At risk", icon: TriangleAlert },
};
export function Status({ status }) {
  return <Badge tone={status} icon={STATUS[status].icon}>{STATUS[status].text}</Badge>;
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
  ["Return vs market", "above the market", "less than 1 pp below"],
  ["Volatility vs market", "at or below the market", "less than 1 pp above"],
  ["Sharpe vs market", "above the market", "less than 0.05 below"],
  ["Alpha", "positive, t-stat at least 1.96", "positive"],
  ["Drawdown vs market", "no deeper than the market", "up to 5 pp deeper"],
  ["Market beta", "below 1", "below 1.1"],
  ["High-inflation months", "return above the market", "less than 1 pp below"],
  ["Out-of-sample return", "above the market", "less than 1 pp below"],
];

export const FREQS = [
  { value: "M", label: "Monthly" },
  { value: "Q", label: "Quarterly" },
  { value: "A", label: "Annual" },
];
