// Charts drawn as SVG. Lines draw in once, then morph when the data or the window changes.
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useMotionValue } from "motion/react";
import { C, clamp, dur, ease, isNum, logScale, mix, mon, niceScale, reduced, spring, stagger, timeTicks } from "./lib.js";

const TONES = {
  warn: "rgba(233,180,92,0.11)",
  accent: "rgba(80,151,238,0.10)",
  neutral: "rgba(255,255,255,0.035)",
  down: "rgba(232,114,140,0.13)",
  up: "rgba(107,212,159,0.08)",
};

export function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setWidth(Math.round(el.clientWidth));
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

// The card that follows the pointer. It moves to the other side before it would leave the chart.
export function Tip({ show, x, y = 6, bounds, head, rows = [] }) {
  const ref = useRef(null);
  const [w, setW] = useState(160);
  useLayoutEffect(() => {
    if (ref.current && ref.current.offsetWidth !== w) setW(ref.current.offsetWidth);
  });
  const left = x + 14 + w > bounds ? Math.max(0, x - 14 - w) : x + 14;
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          ref={ref}
          className="tip"
          initial={{ opacity: 0, x: left, y }}
          animate={{ opacity: 1, x: left, y }}
          exit={{ opacity: 0 }}
          transition={{ x: spring.snappy, y: spring.snappy, opacity: { duration: dur.instant } }}
        >
          {head && <div className="tip-head">{head}</div>}
          {rows.map((r) => (
            <div className="tip-row" key={r.label}>
              {r.color && <i style={{ background: r.color }} />}
              <span>{r.label}</span>
              <b>{r.value}</b>
            </div>
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function buildPaths(xs, ys, base) {
  let line = "";
  let area = "";
  let open = false;
  for (let k = 0; k <= ys.length; k++) {
    const ok = k < ys.length && !Number.isNaN(ys[k]);
    if (ok) {
      const pt = `${xs[k].toFixed(1)} ${ys[k].toFixed(1)}`;
      line += (open ? "L" : "M") + pt;
      area += open ? `L${pt}` : `M${xs[k].toFixed(1)} ${base.toFixed(1)}L${pt}`;
      open = true;
    } else if (open) {
      area += `L${xs[k - 1].toFixed(1)} ${base.toFixed(1)}Z`;
      open = false;
    }
  }
  return { line, area };
}

const closeTo = (a, b) => {
  if (!a || !b || a.length !== b.length) return false;
  for (let k = 0; k < a.length; k++) {
    if (Number.isNaN(a[k]) !== Number.isNaN(b[k]) || Math.abs(a[k] - b[k]) > 0.05) return false;
  }
  return true;
};

function YGrid({ ticks, sy, W, format }) {
  return (
    <AnimatePresence initial={false}>
      {ticks.map((t) => (
        <motion.g
          key={t}
          initial={{ opacity: 0, y: sy(t) }}
          animate={{ opacity: 1, y: sy(t) }}
          exit={{ opacity: 0 }}
          transition={{ y: spring.smooth, opacity: { duration: dur.standard } }}
        >
          <line x1={0} x2={W} className="gridline" />
          <text x={-10} dy="0.32em" textAnchor="end" className="tick">{format(t)}</text>
        </motion.g>
      ))}
    </AnimatePresence>
  );
}

/*
  series: [{ key, label, color, values, area, dashed, width, dim }]
  domain: [from, to] as positions in x. bands, hlines, vlines and markers annotate the plot.
  reveal: a motion value from 0 to 1 that uncovers the lines from the left (used by the replay).
*/
export function LineChart({
  x, series, domain, height = 300, yFormat = String, tipFormat, log = false, zero = false, yDomain,
  bands = [], hlines = [], vlines = [], markers = [], reveal, xTicks, xLabel, left = 50, tipRows, onHover, onZoom, label,
}) {
  const [ref, width] = useWidth();
  const uid = useId().replace(/:/g, "");
  const [hover, setHover] = useState(null);
  const [marked, setMarked] = useState(null);   // the stretch being dragged, in plot pixels
  const drag = useRef(null);
  const n = x.length;
  const i0 = clamp(domain?.[0] ?? 0, 0, Math.max(0, n - 2));
  const i1 = clamp(domain?.[1] ?? n - 1, i0 + 1, n - 1);
  const m = { top: 14, right: 14, bottom: 26, left };
  const W = Math.max(40, width - m.left - m.right);
  const H = height - m.top - m.bottom;

  // The y range covers what is visible.
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of series) {
    for (let i = i0; i <= i1; i++) {
      const v = s.values[i];
      if (isNum(v)) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
  }
  for (const h of hlines) {
    if (h.fit !== false && isNum(h.y)) {
      lo = Math.min(lo, h.y);
      hi = Math.max(hi, h.y);
    }
  }
  if (!Number.isFinite(lo)) [lo, hi] = [0, 1];
  if (zero) [lo, hi] = [Math.min(lo, 0), Math.max(hi, 0)];
  if (yDomain) [lo, hi] = yDomain;
  const scale = log && lo > 0 && hi / lo > 2.5 ? logScale(lo, hi) : niceScale(lo, hi);
  const sy = (v) => scale.at(v) * H;
  const sx = (i) => ((i - i0) / (i1 - i0)) * W;
  const base = scale.lo < 0 && scale.hi > 0 ? sy(0) : scale.hi <= 0 ? 0 : H;
  const ticks = xTicks ?? timeTicks(x, i0, i1, W);

  const els = useRef({});
  const state = useRef({ cur: null, target: null, S: 0, sig: "", anim: null, started: false });
  const clipRef = useRef(null);
  const drawn = useMotionValue(reduced ? 1 : 0);
  const fallback = useMotionValue(1);
  const shown = reveal ?? fallback;
  const plotW = useMotionValue(W);
  const setEl = (key, kind) => (node) => {
    (els.current[key] ??= {})[kind] = node;
  };

  useLayoutEffect(() => {
    const apply = () => clipRef.current?.setAttribute("width", Math.max(0, drawn.get() * shown.get() * plotW.get() + 4).toFixed(1));
    apply();
    const off = [drawn.on("change", apply), shown.on("change", apply), plotW.on("change", apply)];
    return () => off.forEach((stop) => stop());
  }, [drawn, shown, plotW, width > 0]);

  useLayoutEffect(() => {
    if (!width) return;
    plotW.set(W);
    const S = clamp(Math.round(W), 60, 1400);
    const grid = Array.from({ length: S }, (_, k) => (k / (S - 1)) * W);
    const target = {};
    for (const s of series) {
      const ys = new Float64Array(S);
      for (let k = 0; k < S; k++) {
        const p = i0 + (k / (S - 1)) * (i1 - i0);
        const a = Math.min(Math.floor(p), i1 - 1);
        const f = p - a;
        const va = s.values[a];
        const vb = s.values[a + 1];
        if (isNum(va) && isNum(vb)) ys[k] = sy(va) + (sy(vb) - sy(va)) * f;
        else if (isNum(va) && f < 1e-6) ys[k] = sy(va);
        else if (isNum(vb) && f > 1 - 1e-6) ys[k] = sy(vb);
        else ys[k] = NaN;
      }
      target[s.key] = ys;
    }
    // At rest the path runs through every data point. Only the morph uses the resampled shape.
    const exact = () => {
      for (const s of series) {
        const el = els.current[s.key];
        if (!el) continue;
        const xs = [];
        const ys = [];
        for (let i = i0; i <= i1; i++) {
          xs.push(sx(i));
          ys.push(isNum(s.values[i]) ? sy(s.values[i]) : NaN);
        }
        const d = buildPaths(xs, ys, base);
        el.line?.setAttribute("d", d.line);
        el.area?.setAttribute("d", d.area);
      }
    };
    const st = state.current;
    const sig = `${series.map((s) => s.key + (s.area ? "a" : "")).join("|")}|${S}|${base.toFixed(1)}`;
    if (st.cur && st.sig === sig && series.every((s) => closeTo(st.target[s.key], target[s.key]))) return;
    st.anim?.stop();
    const from = st.S === S ? st.cur : null;
    Object.assign(st, { sig, S, target });
    if (!from || reduced) {
      st.cur = target;
      exact();
      if (!st.started) {
        st.started = true;
        if (!reduced) animate(drawn, 1, { duration: dur.considered * 1.75, ease: ease.inOut });
      }
      return;
    }
    const live = {};
    st.cur = live;
    st.anim = animate(0, 1, {
      ...spring.smooth,
      onUpdate: (t) => {
        for (const s of series) {
          const el = els.current[s.key];
          const a = from[s.key];
          const b = target[s.key];
          const ys = new Float64Array(S);
          for (let k = 0; k < S; k++) ys[k] = Number.isNaN(b[k]) ? NaN : !a || Number.isNaN(a[k]) ? b[k] : a[k] + (b[k] - a[k]) * t;
          live[s.key] = ys;
          if (!el) continue;
          const d = buildPaths(grid, ys, base);
          el.line?.setAttribute("d", d.line);
          el.area?.setAttribute("d", d.area);
        }
      },
      onComplete: () => {
        st.cur = target;
        exact();
      },
    });
  });
  useEffect(() => () => state.current.anim?.stop(), []);

  // Dragging across the plot marks a stretch of months. Letting go hands it to onZoom, a double click asks for everything.
  const plotX = (e) => clamp(e.clientX - e.currentTarget.getBoundingClientRect().left - m.left, 0, W);
  const down = (e) => {
    if (onZoom && e.pointerType !== "touch" && e.button === 0) drag.current = { x: plotX(e), id: e.pointerId, moved: false };
  };
  const move = (e) => {
    const px = plotX(e);
    const g = drag.current;
    if (g && !g.moved && Math.abs(px - g.x) > 5) {
      g.moved = true;
      e.currentTarget.setPointerCapture(g.id);
      setHover(null);
      onHover?.(null);
    }
    if (g?.moved) {
      setMarked([Math.min(px, g.x), Math.max(px, g.x)]);
      return;
    }
    const i = clamp(Math.round(i0 + (px / W) * (i1 - i0)), i0, i1);
    if (i !== hover) {
      setHover(i);
      onHover?.(i);
    }
  };
  const up = () => {
    const g = drag.current;
    drag.current = null;
    if (g?.moved && marked) {
      const a = Math.round(i0 + (marked[0] / W) * (i1 - i0));
      const b = Math.round(i0 + (marked[1] / W) * (i1 - i0));
      if (b - a >= 2) onZoom([a, b]);
    }
    setMarked(null);
  };
  const leave = () => {
    setHover(null);
    onHover?.(null);
  };
  const on = hover != null && hover >= i0 && hover <= i1 ? hover : null;
  const cx = on != null ? sx(on) : 0;
  const rows = on == null ? [] : tipRows ? tipRows(on)
    : series.filter((s) => isNum(s.values[on])).map((s) => ({ label: s.label, color: s.color, value: (tipFormat ?? yFormat)(s.values[on]) }));

  // Reference lines lie under the series, their labels on top, so a line never crosses a label.
  const refs = (part) => (
    <>
      {hlines.map((h) => isNum(h.y) && sy(h.y) >= -1 && sy(h.y) <= H + 1 && (part === "line" || h.label) && (
        <motion.g key={`h${h.label ?? h.y}`} initial={false} animate={{ y: sy(h.y) }} transition={spring.smooth}>
          {part === "line"
            ? <line x1={0} x2={W} className="refline" />
            : <text x={h.side === "left" ? 4 : W - 4} y={h.below ? 14 : -6} textAnchor={h.side === "left" ? "start" : "end"} className="reflabel">{h.label}</text>}
        </motion.g>
      ))}
      {vlines.map((v) => v.i > i0 && v.i < i1 && (part === "line" || v.label) && (
        <motion.g key={`v${v.label ?? v.i}`} initial={false} animate={{ x: sx(v.i) }} transition={spring.smooth}>
          {part === "line"
            ? <line y1={0} y2={H} className="refline" />
            : <text x={sx(v.i) > W - 120 ? -6 : 6} y={v.low ? H - 8 : 10} textAnchor={sx(v.i) > W - 120 ? "end" : "start"} className="reflabel">{v.label}</text>}
        </motion.g>
      ))}
    </>
  );

  return (
    <div ref={ref} className={`chart ${onZoom ? "zoomable" : ""}`} style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={leave}
          onDoubleClick={onZoom ? () => onZoom(null) : undefined}
          role="img"
          aria-label={label}
        >
          <defs>
            <clipPath id={`${uid}c`}><rect ref={clipRef} x={-2} y={-14} width={0} height={H + 28} /></clipPath>
            <clipPath id={`${uid}p`}><rect x={0} y={0} width={W} height={H} /></clipPath>
            {series.filter((s) => s.area).map((s) => (
              <linearGradient key={s.key} id={`${uid}g${s.key}`} x1="0" x2="0" y1="0" y2={H} gradientUnits="userSpaceOnUse">
                <stop offset="0" stopColor={s.color} stopOpacity={base === 0 ? 0.03 : 0.3} />
                <stop offset="1" stopColor={s.color} stopOpacity={base === 0 ? 0.3 : 0.02} />
              </linearGradient>
            ))}
          </defs>
          <g transform={`translate(${m.left},${m.top})`}>
            <YGrid ticks={scale.ticks} sy={sy} W={W} format={yFormat} />
            <g clipPath={`url(#${uid}p)`}>
              {bands.map((b) => {
                const x0 = sx(b.from);
                const w = Math.max(1.5, sx(b.to) - x0);
                return (
                  <motion.rect
                    key={`${b.from}-${b.to}-${b.tone}`}
                    y={0}
                    height={H}
                    fill={TONES[b.tone ?? "neutral"]}
                    initial={{ opacity: 0, x: x0, width: w }}
                    animate={{ opacity: 1, x: x0, width: w }}
                    transition={spring.smooth}
                  />
                );
              })}
            </g>
            {refs("line")}
            <g clipPath={`url(#${uid}c)`}>
              <AnimatePresence initial={false}>
                {series.map((s) => (
                  <motion.g key={s.key} initial={{ opacity: 0 }} animate={{ opacity: s.dim ? 0.4 : 1 }} exit={{ opacity: 0 }} transition={{ duration: dur.standard }}>
                    {s.area && <path ref={setEl(s.key, "area")} fill={`url(#${uid}g${s.key})`} />}
                    <path
                      ref={setEl(s.key, "line")}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={s.width ?? 2}
                      strokeDasharray={s.dashed ? "5 4" : undefined}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  </motion.g>
                ))}
              </AnimatePresence>
            </g>
            {refs("label")}
            {markers.map((mk) => {
              const s = series.find((q) => q.key === mk.series) ?? series[0];
              const v = s?.values[mk.i];
              if (!isNum(v) || mk.i < i0 || mk.i > i1) return null;
              const dir = sy(v) > 40 ? -1 : 1;
              return (
                <motion.g
                  key={mk.n}
                  className={`marker ${mk.on ? "on" : ""}`}
                  initial={{ opacity: 0, x: sx(mk.i), y: sy(v) }}
                  animate={{ opacity: 1, x: sx(mk.i), y: sy(v) }}
                  transition={spring.smooth}
                >
                  <line y1={dir * 6} y2={dir * 14} />
                  <circle cy={dir * 23} r={9} />
                  <text y={dir * 23 + 3.7}>{mk.n}</text>
                  <circle r={3.5} style={{ fill: s.color, stroke: C.panel, strokeWidth: 2 }} />
                </motion.g>
              );
            })}
            {marked && <rect className="zoom-mark" x={marked[0]} y={0} width={marked[1] - marked[0]} height={H} rx={3} />}
            <AnimatePresence>
              {on != null && (
                <motion.g key="cross" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: dur.instant }} pointerEvents="none">
                  <motion.g initial={false} animate={{ x: cx }} transition={spring.snappy}>
                    <line y1={0} y2={H} className="cross" />
                  </motion.g>
                  {series.map((s) => isNum(s.values[on]) && (
                    <motion.g key={s.key} initial={false} animate={{ x: cx, y: sy(s.values[on]) }} transition={spring.snappy}>
                      <circle r={4} fill={s.color} className="dot" />
                    </motion.g>
                  ))}
                </motion.g>
              )}
            </AnimatePresence>
            <AnimatePresence initial={false}>
              {ticks.map((t) => (
                <motion.text
                  key={t.label}
                  y={H + 18}
                  textAnchor="middle"
                  className="tick"
                  initial={{ opacity: 0, x: sx(t.i) }}
                  animate={{ opacity: 1, x: sx(t.i) }}
                  exit={{ opacity: 0 }}
                  transition={{ x: spring.smooth, opacity: { duration: dur.standard } }}
                >
                  {t.label}
                </motion.text>
              ))}
            </AnimatePresence>
          </g>
        </svg>
      )}
      <Tip show={on != null} x={m.left + cx} bounds={width} head={on != null ? (xLabel ? xLabel(on) : mon(x[on])) : null} rows={rows} />
    </div>
  );
}

// A small chart without axes. It stretches to the width it is given.
export function Mini({ series, height = 44, domain, yDomain, base, points = 60 }) {
  const uid = useId().replace(/:/g, "");
  const [i0, i1] = domain ?? [0, series[0].values.length - 1];
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of series) {
    for (let i = i0; i <= i1; i++) {
      const v = s.values[i];
      if (isNum(v)) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
  }
  if (isNum(base)) [lo, hi] = [Math.min(lo, base), Math.max(hi, base)];
  if (yDomain) [lo, hi] = yDomain;
  if (!(hi > lo)) [lo, hi] = [lo - 1, hi + 1];
  const sy = (v) => 3 + ((hi - v) / (hi - lo)) * (height - 6);
  const shape = (values) => {
    const pts = [];
    for (let i = i0; i <= i1; i++) if (isNum(values[i])) pts.push([i, values[i]]);
    if (pts.length < 2) return null;
    const at = (xi) => (((xi - i0) / (i1 - i0)) * 100).toFixed(2);
    let d = "";
    for (let k = 0; k < points; k++) {
      const p = (k / (points - 1)) * (pts.length - 1);
      const a = Math.min(Math.floor(p), pts.length - 2);
      const f = p - a;
      const xi = pts[a][0] + (pts[a + 1][0] - pts[a][0]) * f;
      const v = pts[a][1] + (pts[a + 1][1] - pts[a][1]) * f;
      d += `${k ? "L" : "M"}${at(xi)} ${sy(v).toFixed(2)}`;
    }
    return { d, close: `L${at(pts[pts.length - 1][0])} ${height}L${at(pts[0][0])} ${height}Z` };
  };
  return (
    <svg className="mini" viewBox={`0 0 100 ${height}`} height={height} preserveAspectRatio="none" aria-hidden>
      <defs>
        <clipPath id={`${uid}m`}>
          <motion.rect x={0} y={0} height={height} initial={{ width: reduced ? 100 : 0 }} animate={{ width: 100 }} transition={{ duration: dur.considered * 1.75, ease: ease.inOut }} />
        </clipPath>
      </defs>
      {isNum(base) && <line x1={0} x2={100} y1={sy(base)} y2={sy(base)} stroke="rgba(255,255,255,0.16)" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />}
      <g clipPath={`url(#${uid}m)`}>
        {series.map((s) => {
          const shaped = shape(s.values);
          if (!shaped) return null;
          const { d, close } = shaped;
          return (
            <g key={s.key}>
              {s.area && <motion.path initial={false} animate={{ d: d + close }} transition={spring.smooth} fill={s.color} opacity={0.14} />}
              <motion.path
                initial={false}
                animate={{ d }}
                transition={spring.smooth}
                fill="none"
                stroke={s.color}
                strokeWidth={s.width ?? 1.6}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                opacity={s.dim ? 0.55 : 1}
              />
            </g>
          );
        })}
      </g>
    </svg>
  );
}

/*
  A strip under a chart for choosing the window it shows. Drag the window or its handles,
  drag on the strip for a new window, double-click for everything. value is null for everything.
*/
export function Brush({ values, domain, value, onChange, height = 44, minSpan = 12, color = C.portfolio, label }) {
  const ref = useRef(null);
  const drag = useRef(null);
  const [d0, d1] = domain;
  const [a, b] = value ?? domain;
  const share = (i) => ((i - d0) / (d1 - d0)) * 100;
  const at = (e) => {
    const box = ref.current.getBoundingClientRect();
    return d0 + clamp((e.clientX - box.left) / box.width, 0, 1) * (d1 - d0);
  };
  const emit = (lo, hi) => {
    [lo, hi] = [Math.round(lo), Math.round(hi)];
    onChange(lo <= d0 && hi >= d1 ? null : [lo, hi]);
  };
  const down = (mode) => (e) => {
    e.stopPropagation();
    ref.current.setPointerCapture(e.pointerId);
    drag.current = { mode, start: at(e), a, b };
  };
  const move = (e) => {
    const g = drag.current;
    if (!g) return;
    const p = at(e);
    if (g.mode === "move") {
      const lo = clamp(g.a + p - g.start, d0, d1 - (g.b - g.a));
      emit(lo, lo + g.b - g.a);
    } else if (g.mode === "left") emit(clamp(Math.min(p, g.b - minSpan), d0, d1), g.b);
    else if (g.mode === "right") emit(g.a, clamp(Math.max(p, g.a + minSpan), d0, d1));
    else if (Math.abs(p - g.start) >= minSpan) emit(Math.min(p, g.start), Math.max(p, g.start));
  };
  const up = () => {
    drag.current = null;
  };
  const keys = (e) => {
    const by = { ArrowLeft: -12, ArrowRight: 12 }[e.key];
    if (!by) return;
    e.preventDefault();
    const lo = clamp(a + by, d0, d1 - (b - a));
    emit(lo, lo + b - a);
  };
  return (
    <div ref={ref} className="brush" style={{ height }} onPointerDown={down("new")} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={() => onChange(null)}>
      <Mini height={height - 2} domain={domain} points={220} series={[{ key: "brush", values, color, width: 1.4, area: true }]} />
      <div className="brush-shade" style={{ left: 0, width: `${share(a)}%` }} />
      <div className="brush-shade" style={{ left: `${share(b)}%`, right: 0 }} />
      <div
        className="brush-window"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={d0}
        aria-valuemax={d1}
        aria-valuenow={a}
        style={{ left: `${share(a)}%`, width: `${share(b) - share(a)}%`, pointerEvents: value ? "auto" : "none" }}
        onPointerDown={down("move")}
        onKeyDown={keys}
      >
        <span className="brush-handle left" onPointerDown={down("left")} />
        <span className="brush-handle right" onPointerDown={down("right")} />
      </div>
    </div>
  );
}

// Bar with a rounded data end. Same command order for every height, so it can morph.
function barPath(x, y, w, h, up) {
  const r = Math.min(4, w / 2, h);
  const f = (v) => v.toFixed(1);
  return up
    ? `M${f(x)} ${f(y + h)}V${f(y + r)}Q${f(x)} ${f(y)} ${f(x + r)} ${f(y)}H${f(x + w - r)}Q${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + r)}V${f(y + h)}Z`
    : `M${f(x)} ${f(y)}V${f(y + h - r)}Q${f(x)} ${f(y + h)} ${f(x + r)} ${f(y + h)}H${f(x + w - r)}Q${f(x + w)} ${f(y + h)} ${f(x + w)} ${f(y + h - r)}V${f(y)}Z`;
}

/*
  Vertical bars over categories. series: [{ key, label, color, values }], drawn side by side.
  colorOf(value, i, series) overrides the colour per bar. outline: { label, color, values } as a stepped line.
*/
export function Bars({
  labels, series, height = 220, yFormat = String, colorOf, hlines = [], outline, left = 46, edges, tipHead, maxBar = 28, fill = 0.58, label,
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const first = useRef(true);
  useEffect(() => {
    first.current = false;
  }, []);
  const n = labels.length;
  const m = { top: 14, right: 10, bottom: 26, left };
  const W = Math.max(40, width - m.left - m.right);
  const H = height - m.top - m.bottom;
  let lo = 0;
  let hi = 0;
  const see = (v) => {
    if (isNum(v)) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  };
  series.forEach((s) => s.values.forEach(see));
  outline?.values.forEach(see);
  hlines.forEach((h) => see(h.y));
  if (hi === lo) hi = 1;
  const scale = niceScale(lo, hi, 4);
  const sy = (v) => scale.at(v) * H;
  const zeroY = sy(0);
  const band = W / n;
  const bw = Math.max(1, Math.min(maxBar, (band * fill) / series.length));
  const gap = series.length > 1 && bw > 5 ? 2 : 0;
  const x0 = (i) => i * band + (band - bw * series.length) / 2;
  const step = Math.min(stagger.item, 0.4 / n);
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(W / 48))));
  const rows = hover == null ? [] : [
    ...series.map((s) => ({ label: s.label, color: colorOf ? colorOf(s.values[hover], hover, s) : s.color, value: yFormat(s.values[hover]) })),
    ...(outline ? [{ label: outline.label, color: outline.color, value: yFormat(outline.values[hover]) }] : []),
  ];
  let stepLine = "";
  if (outline) {
    outline.values.forEach((v, i) => {
      const y = sy(isNum(v) ? v : 0).toFixed(1);
      stepLine += `${i ? "L" : "M"}${(i * band).toFixed(1)} ${y}L${((i + 1) * band).toFixed(1)} ${y}`;
    });
  }
  return (
    <div ref={ref} className="chart" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} onPointerLeave={() => setHover(null)} role="img" aria-label={label}>
          <g transform={`translate(${m.left},${m.top})`}>
            <YGrid ticks={scale.ticks} sy={sy} W={W} format={yFormat} />
            {series.map((s, k) => s.values.map((v, i) => {
              if (!isNum(v)) return null;
              const up = v >= 0;
              const h = Math.abs(sy(v) - zeroY);
              const x = x0(i) + k * bw;
              return (
                <motion.path
                  key={`${s.key}${labels[i]}`}
                  fill={colorOf ? colorOf(v, i, s) : s.color}
                  initial={{ d: barPath(x, zeroY, bw - gap, 0, up), opacity: 1 }}
                  animate={{ d: barPath(x, up ? sy(v) : zeroY, bw - gap, h, up), opacity: hover == null || hover === i ? 1 : 0.35 }}
                  transition={{ d: { ...spring.morph, delay: first.current ? i * step : 0 }, opacity: { duration: dur.fast } }}
                />
              );
            }))}
            <line x1={0} x2={W} y1={zeroY} y2={zeroY} className="axisline" />
            {outline && (
              <motion.path d={stepLine} fill="none" stroke={outline.color} strokeWidth={1.5} strokeLinejoin="round" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: dur.considered, delay: 0.3 }} />
            )}
            {hlines.map((h) => isNum(h.y) && (
              <g key={h.label} transform={`translate(0,${sy(h.y)})`}>
                <line x1={0} x2={W} className="refline" />
                <text x={W - 4} y={-6} textAnchor="end" className="reflabel">{h.label}</text>
              </g>
            ))}
            {edges
              ? edges.map((e, i) => i % every === 0 && <text key={i} x={i * band} y={H + 18} textAnchor="middle" className="tick">{e}</text>)
              : labels.map((l, i) => i % every === 0 && <text key={i} x={i * band + band / 2} y={H + 18} textAnchor="middle" className="tick">{l}</text>)}
            {labels.map((l, i) => (
              <rect key={i} x={i * band} y={0} width={band} height={H} fill="transparent" onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} />
            ))}
          </g>
        </svg>
      )}
      <Tip show={hover != null} x={m.left + (hover ?? 0) * band + band / 2} bounds={width} head={hover != null ? (tipHead ? tipHead(hover) : labels[hover]) : null} rows={rows} />
    </div>
  );
}

// Horizontal bars with the value at the end. Negative values grow to the left of a shared zero line.
export function BarList({ rows, format, sign = true, wide, domain }) {
  const values = rows.map((r) => (isNum(r.value) ? r.value : 0));
  const pos = Math.max(0, ...(domain ?? values));
  const neg = Math.max(0, ...(domain ?? values).map((v) => -v));
  const total = pos + neg || 1;
  const zero = (neg / total) * 100;
  return (
    <div className="barlist">
      {rows.map((r, i) => {
        const v = isNum(r.value) ? r.value : 0;
        const w = (Math.abs(v) / total) * 100;
        const color = r.color ?? (sign ? (v >= 0 ? C.up : C.down) : C.portfolio);
        return (
          <div key={r.key ?? r.label} className={`barlist-row ${wide ? "wide-label" : ""}`}>
            <span className="barlist-label">{r.label}</span>
            <span className="barlist-track">
              <motion.span
                className="barlist-bar"
                style={{ background: color }}
                initial={{ left: `${zero}%`, width: "0%" }}
                animate={{ left: `${v >= 0 ? zero : zero - w}%`, width: `${w}%` }}
                transition={{ ...spring.morph, delay: Math.min(i * stagger.item, 0.4) }}
              />
              {neg > 0 && <span className="barlist-zero" style={{ left: `${zero}%` }} />}
            </span>
            <span className={`barlist-value ${sign && isNum(r.value) ? (v >= 0 ? "up-text" : "down-text") : ""}`}>{format(r.value)}</span>
          </div>
        );
      })}
    </div>
  );
}

/*
  A grid of shaded cells with a number in each. rows: [{ label, cells: [cell | null] }],
  cell: { key, value, text, part, head, rows }. Green above zero, red below, darker towards zero.
*/
export function Heatmap({ cols, rows, max }) {
  const ref = useRef(null);
  const [hover, setHover] = useState(null);
  const shade = (v) => {
    const t = clamp(Math.abs(v) / max, 0, 1) ** 0.75 * 0.78;
    return mix("#1f1f1f", v >= 0 ? C.up : C.down, t);
  };
  const enter = (cell) => (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const host = ref.current.getBoundingClientRect();
    setHover({ cell, x: box.right - host.left - 8, y: box.top - host.top - 6, bounds: host.width });
  };
  return (
    <div ref={ref} className="chart" onPointerLeave={() => setHover(null)}>
      <div className="heat">
        <span />
        {cols.map((c) => <span key={c} className="heat-head">{c}</span>)}
        {rows.map((row, r) => [
          <span key={row.label} className="heat-label">{row.label}</span>,
          ...row.cells.map((cell, c) => cell ? (
            <motion.button
              type="button"
              key={cell.key}
              className={`heat-cell ${cell.part ? "part" : ""} ${hover?.cell.key === cell.key ? "on" : ""}`}
              initial={{ opacity: 0, scale: 0.86 }}
              animate={{ opacity: 1, scale: 1, backgroundColor: shade(cell.value) }}
              transition={{ ...spring.snappy, delay: reduced ? 0 : (r * cols.length + c) * 0.004, backgroundColor: { duration: dur.standard } }}
              onPointerEnter={enter(cell)}
              onFocus={enter(cell)}
              aria-label={`${cell.head}: ${cell.rows.map((q) => `${q.label} ${q.value}`).join(", ")}`}
            >
              {cell.text}
            </motion.button>
          ) : <span key={`${row.label}${c}`} className="heat-cell blank" />),
        ])}
      </div>
      <Tip show={!!hover} x={hover?.x ?? 0} y={hover?.y ?? 0} bounds={hover?.bounds ?? 0} head={hover?.cell.head} rows={hover?.cell.rows} />
    </div>
  );
}

/*
  Points on two numeric axes. points: [{ key, x, y, color, r, label, ring }], lines: [{ key, color, pts, dashed }],
  zones: [{ x0, x1, y0, y1, tone, label }] (a missing side runs to the edge), tip(point) returns { head, rows }.
*/
export function Scatter({
  points, lines = [], zones = [], vlines = [], hlines = [], height = 300, xFormat = String, yFormat = String,
  xTitle, yTitle, tip, left = 50, label,
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const m = { top: 22, right: 18, bottom: 42, left };
  const W = Math.max(40, width - m.left - m.right);
  const H = height - m.top - m.bottom;
  const all = [...points, ...lines.flatMap((l) => l.pts)];
  const xs = niceScale(Math.min(...all.map((p) => p.x), ...vlines.map((v) => v.x)), Math.max(...all.map((p) => p.x), ...vlines.map((v) => v.x)), 6);
  const ys = niceScale(Math.min(...all.map((p) => p.y), ...hlines.map((h) => h.y)), Math.max(...all.map((p) => p.y), ...hlines.map((h) => h.y)), 4);
  const sx = (v) => (1 - xs.at(v)) * W;
  const sy = (v) => ys.at(v) * H;
  const move = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - box.left - m.left;
    const py = e.clientY - box.top - m.top;
    let best = null;
    let dist = 28 ** 2;
    for (const p of points) {
      const d = (sx(p.x) - px) ** 2 + (sy(p.y) - py) ** 2;
      if (d < dist) [best, dist] = [p, d];
    }
    if (best?.key !== hover?.key) setHover(best);
  };
  const info = hover && tip ? tip(hover) : null;
  return (
    <div ref={ref} className="chart" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} onPointerMove={move} onPointerLeave={() => setHover(null)} role="img" aria-label={label}>
          <g transform={`translate(${m.left},${m.top})`}>
            {zones.map((z) => {
              const xa = isNum(z.x0) ? clamp(sx(z.x0), 0, W) : 0;
              const xb = isNum(z.x1) ? clamp(sx(z.x1), 0, W) : W;
              const ya = isNum(z.y1) ? clamp(sy(z.y1), 0, H) : 0;
              const yb = isNum(z.y0) ? clamp(sy(z.y0), 0, H) : H;
              return (
                <g key={z.label}>
                  <motion.rect y={ya} height={Math.max(0, yb - ya)} rx={6} fill={TONES[z.tone ?? "up"]} initial={false} animate={{ x: xa, width: Math.max(0, xb - xa) }} transition={spring.smooth} />
                  <motion.text y={ya + 16} className="reflabel" initial={false} animate={{ x: xa + 8 }} transition={spring.smooth}>{z.label}</motion.text>
                </g>
              );
            })}
            <YGrid ticks={ys.ticks} sy={sy} W={W} format={yFormat} />
            {xs.ticks.map((t) => <text key={t} x={sx(t)} y={H + 18} textAnchor="middle" className="tick">{xFormat(t)}</text>)}
            {xTitle && <text x={W / 2} y={H + 36} textAnchor="middle" className="axis-title">{xTitle}</text>}
            {yTitle && <text x={-m.left + 4} y={-10} className="axis-title">{yTitle}</text>}
            {vlines.map((v) => (
              <motion.g key={v.label} initial={false} animate={{ x: sx(v.x) }} transition={spring.smooth}>
                <line y1={0} y2={H} className="refline" />
                <text x={sx(v.x) > W - 110 ? -6 : 6} y={H - 8} textAnchor={sx(v.x) > W - 110 ? "end" : "start"} className="reflabel">{v.label}</text>
              </motion.g>
            ))}
            {hlines.map((h) => (
              <motion.g key={h.label} initial={false} animate={{ y: sy(h.y) }} transition={spring.smooth}>
                <line x1={0} x2={W} className="refline" />
                <text x={W - 4} y={-6} textAnchor="end" className="reflabel">{h.label}</text>
              </motion.g>
            ))}
            {lines.map((l) => (
              <motion.path
                key={l.key}
                fill="none"
                stroke={l.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeDasharray={l.dashed ? "5 4" : undefined}
                initial={{ opacity: 0, d: l.pts.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join("") }}
                animate={{ opacity: l.dim ? 0.5 : 1, d: l.pts.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join("") }}
                transition={{ d: spring.smooth, opacity: { duration: dur.considered } }}
              />
            ))}
            {points.map((p, i) => (
              <motion.g
                key={p.key}
                initial={{ opacity: 0, x: sx(p.x), y: sy(p.y) }}
                animate={{ opacity: hover && hover.key !== p.key ? 0.45 : 1, x: sx(p.x), y: sy(p.y) }}
                transition={{ x: spring.smooth, y: spring.smooth, opacity: { duration: dur.standard, delay: first(i, points.length) } }}
              >
                {p.ring && <circle r={(p.r ?? 4) + 4.5} fill="none" stroke={p.color} strokeOpacity={0.5} strokeWidth={1.5} />}
                <circle r={(p.r ?? 4) + (hover?.key === p.key ? 1.5 : 0)} fill={p.color} stroke={C.panel} strokeWidth={p.r > 4 ? 2 : 1} />
                {p.label && (
                  <text x={(sx(p.x) > W - 90 ? -1 : 1) * ((p.r ?? 4) + 8)} y={sx(p.x) > W - 90 ? -8 : 4} textAnchor={sx(p.x) > W - 90 ? "end" : "start"} className="reflabel" style={{ fill: p.faint ? C.fg2 : C.fg }}>
                    {p.label}
                  </text>
                )}
              </motion.g>
            ))}
          </g>
        </svg>
      )}
      <Tip show={!!info} x={hover ? m.left + sx(hover.x) : 0} y={hover ? Math.max(0, m.top + sy(hover.y) - 30) : 0} bounds={width} head={info?.head} rows={info?.rows} />
    </div>
  );
}
const first = (i, n) => (reduced ? 0 : Math.min(i * stagger.item, (0.4 / n) * i));

/*
  Steps that add up. steps: [{ key, label, value, total }]. A total starts at zero,
  every other step starts where the one before ended.
*/
export function Waterfall({ steps, height = 280, format = String, stepFormat = String, totalFormat = format, hline, label }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState(null);
  const m = { top: 26, right: 12, bottom: 28, left: 50 };
  const W = Math.max(40, width - m.left - m.right);
  const H = height - m.top - m.bottom;
  let run = 0;
  const items = steps.map((s) => {
    const from = s.total ? 0 : run;
    run = s.total ? s.value : run + s.value;
    return { ...s, from, to: run };
  });
  const levels = [0, ...items.flatMap((it) => [it.from, it.to]), ...(hline ? [hline.y] : [])];
  const scale = niceScale(Math.min(...levels), Math.max(...levels), 4);
  const sy = (v) => scale.at(v) * H;
  const band = W / items.length;
  const bw = Math.min(72, band * 0.58);
  return (
    <div ref={ref} className="chart" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} onPointerLeave={() => setActive(null)} role="img" aria-label={label}>
          <g transform={`translate(${m.left},${m.top})`}>
            <YGrid ticks={scale.ticks} sy={sy} W={W} format={format} />
            {hline && (
              <g transform={`translate(0,${sy(hline.y)})`}>
                <line x1={0} x2={W} className="refline" />
                <text x={4} y={-6} className="reflabel">{hline.label}</text>
              </g>
            )}
            {items.map((it, i) => {
              const x = i * band + (band - bw) / 2;
              const top = sy(Math.max(it.from, it.to));
              const h = Math.max(2, Math.abs(sy(it.from) - sy(it.to)));
              const color = it.total ? C.portfolio : it.value >= 0 ? C.up : C.down;
              const dim = active != null && active.key !== it.key;
              const here = { key: it.key, label: it.label, hint: it.hint, x: m.left + x + bw / 2, y: Math.max(0, m.top + top - 58) };
              return (
                <motion.g key={it.key} initial={false} animate={{ opacity: dim ? 0.35 : 1 }} transition={{ duration: dur.fast }} onPointerEnter={() => setActive(here)}>
                  {i < items.length - 1 && (
                    <motion.line className="refline" x1={x + bw} x2={x + band} initial={false} animate={{ y1: sy(it.to), y2: sy(it.to) }} transition={spring.morph} />
                  )}
                  <motion.rect
                    x={x}
                    width={bw}
                    rx={4}
                    fill={color}
                    initial={{ attrY: sy(it.from), height: 0 }}
                    animate={{ attrY: top, height: h }}
                    transition={{ ...spring.morph, delay: first(i, items.length) * 2 }}
                  />
                  <motion.text x={x + bw / 2} textAnchor="middle" className="reflabel" style={{ fill: C.fg, fontWeight: 550 }} initial={{ opacity: 0, attrY: top - 8 }} animate={{ opacity: 1, attrY: top - 8 }} transition={spring.morph}>
                    {it.total ? totalFormat(it.value) : stepFormat(it.value)}
                  </motion.text>
                  <text x={x + bw / 2} y={H + 18} textAnchor="middle" className="tick" style={{ fill: C.fg2 }}>{it.label}</text>
                  <rect x={i * band} y={-m.top} width={band} height={height} fill="transparent" />
                </motion.g>
              );
            })}
          </g>
        </svg>
      )}
      <Tip show={!!active?.hint} x={active?.x ?? 0} y={active?.y ?? 0} bounds={width} head={active?.label} rows={active?.hint ? [{ label: active.hint }] : []} />
    </div>
  );
}

// A share of one hundred as a ring of ticks, one tick per percent. The first `value` ticks take the first colour.
export function Ring({ value, colors, size = 168, children }) {
  const c = size / 2;
  const long = Math.max(10, size * 0.115);
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden>
        {Array.from({ length: 100 }, (_, k) => (
          <line
            key={k}
            x1={c}
            x2={c}
            y1={3}
            y2={3 + long}
            transform={`rotate(${k * 3.6 + 1.8} ${c} ${c})`}
            className="ring-tick"
            style={{ stroke: colors[k < value ? 0 : 1], transitionDelay: reduced ? "0s" : `${Math.abs(k - value) * 5}ms` }}
          />
        ))}
      </svg>
      <div className="ring-read">{children}</div>
    </div>
  );
}
