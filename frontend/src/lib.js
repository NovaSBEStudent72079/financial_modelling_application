// Motion tokens, colours and number formats shared by every component.

// ---------- Motion ----------
export const dur = { instant: 0.12, fast: 0.16, exit: 0.18, standard: 0.24, considered: 0.48 };
export const ease = {
  enter: [0.16, 1, 0.3, 1],
  exit: [0.7, 0, 0.84, 0],
  standard: [0.22, 1, 0.36, 1],
  inOut: [0.65, 0, 0.35, 1],
};

// A spring that settles without overshoot in about `visualDuration` seconds.
export function physical(visualDuration, bounce = 0) {
  const root = (2 * Math.PI) / (visualDuration * 1.2);
  return { type: "spring", stiffness: root * root, damping: 2 * (1 - bounce) * root, mass: 1 };
}

export const spring = {
  snappy: physical(0.26),
  smooth: physical(0.4),
  morph: physical(0.42),
  responsive: { type: "spring", stiffness: 520, damping: 44 },
  gentle: { type: "spring", stiffness: 340, damping: 34 },
};
export const stagger = { char: 0.016, word: 0.04, line: 0.08, item: 0.035 };
export const reduced = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// Cards of a page come in one after the other.
export const pageVariants = { hidden: {}, show: { transition: { staggerChildren: stagger.item } } };
export const cardVariants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.36, ease: ease.enter } },
};

// ---------- Colours (same values as in style.css) ----------
export const C = {
  portfolio: "#5097ee",
  mkt: "#8a8a8a",
  energy: "#de7c2e",
  food: "#a084f2",
  up: "#6bd49f",
  down: "#e8728c",
  warn: "#e9b45c",
  fg: "#ededed",
  fg2: "#a1a1a1",
  fg3: "#6f6f6f",
  panel: "#191919",
};
export const NAMES = { portfolio: "Portfolio", mkt: "Market", energy: "Energy", food: "Food" };

// ---------- Numbers ----------
export const isNum = (v) => typeof v === "number" && Number.isFinite(v);
// Difference that stays empty when one side is missing (null minus a number would be a number in JS).
export const sub = (a, b) => (isNum(a) && isNum(b) ? a - b : null);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const MINUS = "−";
const DASH = "–";

function fixed(v, digits) {
  const text = Math.abs(v).toFixed(digits);
  const zero = Number(text) === 0;
  const [whole, frac] = text.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return { body: frac ? `${grouped}.${frac}` : grouped, negative: v < 0 && !zero, zero };
}

export function num(v, digits = 2) {
  if (!isNum(v)) return DASH;
  const { body, negative } = fixed(v, digits);
  return (negative ? MINUS : "") + body;
}
export function signed(v, digits = 2) {
  if (!isNum(v)) return DASH;
  const { body, negative, zero } = fixed(v, digits);
  return (zero ? "" : negative ? MINUS : "+") + body;
}
export const pct = (v, digits = 2) => (isNum(v) ? `${num(v * 100, digits)}%` : DASH);
export const pct1 = (v) => pct(v, 1);
export const pct0 = (v) => pct(v, 0);
export const spct = (v, digits = 2) => (isNum(v) ? `${signed(v * 100, digits)}%` : DASH);
export const pp = (v, digits = 2) => (isNum(v) ? `${signed(v * 100, digits)} pp` : DASH);
export const num2 = (v) => num(v, 2);
export const num4 = (v) => num(v, 4);
// Value of 1 invested: more digits while the number is small.
export const money = (v) => (isNum(v) ? num(v, v >= 100 ? 0 : v >= 10 ? 1 : 2) : DASH);

// Axis labels: as short as the value allows.
export const tnum = (v) => (Math.abs(v) >= 1000 ? num(v, 0) : String(Number(v.toFixed(4))).replace("-", MINUS));
export const tpct = (v) => `${String(Number((v * 100).toFixed(2))).replace("-", MINUS)}%`;

// ---------- Dates ----------
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const yearOf = (iso) => Number(iso.slice(0, 4));
export const monthOf = (iso) => Number(iso.slice(5, 7));
export const mon = (iso) => (iso ? `${MONTHS[monthOf(iso) - 1]} ${iso.slice(0, 4)}` : DASH);
// A window [a, b] on the growth curve covers the returns of months a+1 to b.
export const spanLabel = (dates, a, b) => `${mon(dates[Math.min(a + 1, b)])} ${DASH} ${mon(dates[b])}`;

// ---------- Scales ----------
export function niceScale(min, max, rows = 5) {
  if (!(max > min)) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  // The finest round step that needs no more than `rows` rows.
  const mag = 10 ** Math.floor(Math.log10((max - min) / rows));
  const steps = [1, 2, 2.5, 5, 10, 20, 25, 50].map((m) => m * mag);
  const count = (s) => Math.ceil(max / s - 1e-9) - Math.floor(min / s + 1e-9);
  const step = steps.find((s) => count(s) <= rows) ?? steps[steps.length - 1];
  const lo = Math.floor(min / step + 1e-9) * step;
  const hi = Math.ceil(max / step - 1e-9) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step * 1e-6; v += step) ticks.push(Number(v.toFixed(10)) + 0);
  return { lo, hi, ticks, at: (v) => (hi - v) / (hi - lo) };
}

// Log axis: the range is padded a little, the labels sit on round values inside it.
export function logScale(min, max) {
  min = Math.max(min, 1e-6);
  max = Math.max(max, min * 1.01);
  const lo = min / 1.06;
  const hi = max * 1.06;
  const round = (mults) => {
    const list = [];
    for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
      for (const m of mults) {
        const t = Number((m * 10 ** e).toPrecision(6));
        if (t >= lo && t <= hi) list.push(t);
      }
    }
    return list;
  };
  let ticks = round([1, 2, 5]);
  if (ticks.length > 6) ticks = round([1]);
  if (ticks.length < 3) ticks = round([1, 2, 3, 4, 5, 6, 8]);
  if (ticks.length < 3) ticks = round([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8]);
  const span = Math.log(hi) - Math.log(lo);
  return { lo, hi, ticks, at: (v) => (Math.log(hi) - Math.log(Math.max(v, 1e-9))) / span };
}

// Year labels for a monthly axis, far enough apart to stay readable.
export function timeTicks(dates, i0, i1, width) {
  const room = Math.max(2, Math.floor(width / 76));
  const years = (i1 - i0) / 12;
  if (years <= 2.5) {
    const every = [1, 2, 3, 6].find((k) => (i1 - i0) / k <= room) ?? 6;
    const out = [];
    for (let i = i0; i <= i1; i++) if ((monthOf(dates[i]) % every === 0 || every === 1) && i > i0) out.push({ i, label: mon(dates[i]) });
    return out.filter((_, k) => out.length <= room || k % Math.ceil(out.length / room) === 0);
  }
  const every = [1, 2, 5, 10, 20, 25].find((k) => years / k <= room) ?? 25;
  const out = [];
  for (let i = i0; i <= i1; i++) {
    const year = yearOf(dates[i]) + 1;
    if (monthOf(dates[i]) === 12 && year % every === 0) out.push({ i, label: String(year) });
  }
  return out;
}

// Consecutive months with a flag, as spans on the growth axis.
export function runs(flags) {
  const out = [];
  let start = null;
  for (let i = 1; i <= flags.length; i++) {
    const on = i < flags.length && flags[i] === 1;
    if (on && start === null) start = i - 1;
    if (!on && start !== null) {
      out.push({ from: start, to: i - 1 });
      start = null;
    }
  }
  return out;
}

export const rebase = (values, i0) => values.map((v) => (isNum(v) && isNum(values[i0]) ? v / values[i0] : null));
export const ratio = (a, b) => a.map((v, i) => (isNum(v) && isNum(b[i]) && b[i] !== 0 ? v / b[i] : null));
// Growth between two points of a curve.
export const change = (values, a, b) => (isNum(values[a]) && isNum(values[b]) ? values[b] / values[a] - 1 : null);

export function mix(hex, toHex, t) {
  const p = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const a = p(hex);
  const b = p(toHex);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * t)).join(",")})`;
}

export function download(name, rows) {
  const csv = rows.map((r) => r.map((c) => (c == null ? "" : String(c))).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
