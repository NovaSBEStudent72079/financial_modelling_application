// Small building blocks: text that animates, controls, cards.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useMotionValue, usePresence, useTransform, useVelocity } from "motion/react";
import { ArrowDownRight, ArrowUpRight, Check, ChevronsUpDown, Minus, Plus } from "lucide-react";
import { cardVariants, clamp, dur, ease, isNum, physical, reduced, spring } from "./lib.js";

// ---------- Numbers that roll ----------
// Every character is a reel. Digits count through the wheel in the direction the number moved, the reels
// stop one after the other from left to right and land without overshoot. After Arc's slot text (uiarc.dev).
const DIGITS = "0123456789";
const LANDING = [0.12, 0.8, 0.16, 1];
const CELL = 1.6;   // height of one cell in em, as in .reel-cell

// The cells a reel passes, from the one on screen to the target. A new digit starts at 0.
function cellsBetween(from, to, rising) {
  if (from === to) return [to];
  if (!DIGITS.includes(from) || !DIGITS.includes(to)) return [from, to];
  const a = Number(from);
  const b = Number(to);
  const steps = rising ? (b - a + 10) % 10 : (a - b + 10) % 10;
  return Array.from({ length: steps + 1 }, (_, i) => String((a + (rising ? i : -i) + 10) % 10));
}

function Reel({ char, order, entering, rising, duration, gap }) {
  const pos = useMotionValue(0);
  const width = useMotionValue("auto");
  const sizer = useRef(null);
  const [present, safeToRemove] = usePresence();
  const [reel, setReel] = useState(() => ({
    char, cells: entering && !reduced ? cellsBetween("", char, rising) : [char], from: 0, grow: entering, time: duration + order * gap,
  }));
  // A new target restarts the reel from the cell on screen and keeps its offset inside that cell, so nothing jumps.
  if (reel.char !== char) {
    const current = pos.get();
    const index = clamp(Math.round(current), 0, reel.cells.length - 1);
    setReel({
      char, cells: reduced ? [char] : cellsBetween(reel.cells[index], char, rising), from: reduced ? 0 : current - index, grow: false,
      time: duration + order * gap,
    });
  }
  const blur = useTransform(useVelocity(pos), (v) => {
    const amount = Math.min(Math.abs(v) * 0.05, 2.4);
    return amount < 0.15 ? "none" : `blur(${amount.toFixed(2)}px)`;
  });
  const y = useTransform(pos, (v) => `translate3d(0, ${(-v * CELL).toFixed(4)}em, 0)`);

  useLayoutEffect(() => {
    const last = reel.cells.length - 1;
    if (reduced) {
      pos.jump(last);
      return undefined;
    }
    pos.jump(reel.from);
    const spin = animate(pos, last, { duration: last === 0 ? 0.2 : reel.time, ease: LANDING });
    if (!reel.grow) return () => spin.stop();
    // A new column opens to the width of its character. At rest the width is the character's own again.
    width.jump(0);
    const size = animate(width, sizer.current?.getBoundingClientRect().width ?? 0, { ...physical(Math.min(reel.time, 0.6)), onComplete: () => width.jump("auto") });
    return () => {
      spin.stop();
      size.stop();
    };
  }, [reel]);
  useLayoutEffect(() => {
    if (present) return undefined;
    if (reduced) {
      safeToRemove();
      return undefined;
    }
    width.jump(sizer.current?.getBoundingClientRect().width ?? 0);
    const close = animate(width, 0, { ...spring.smooth, onComplete: safeToRemove });
    return () => close.stop();
  }, [present]);

  return (
    <motion.span className="reel" style={{ width }}>
      <span ref={sizer} className="reel-sizer">{char === " " ? "\u00a0" : char}</span>
      <span className="reel-window">
        <motion.span className="reel-strip" style={{ transform: y, filter: blur }}>
          {reel.cells.map((cell, i) => <span key={i} className="reel-cell">{cell === " " ? "\u00a0" : cell}</span>)}
        </motion.span>
      </span>
    </motion.span>
  );
}

export function Counter({ value, format = String, duration = 0.6, gap = 0.045 }) {
  const text = format(value);
  const chars = Array.from(text);
  // A leading sign keeps its own reel. Everything after it is counted from the right,
  // so 9.9 → 10.1 keeps its digits in place and grows on the left.
  const lead = chars.findIndex((ch) => /[\p{L}\p{N}]/u.test(ch));
  const prefix = lead < 0 ? chars.length : lead;
  const keys = chars.map((_, i) => (i < prefix ? `p${i}` : `e${chars.length - 1 - i}`));
  const before = useRef(null);
  const [trend, setTrend] = useState({ value, rising: true });
  if (trend.value !== value) setTrend({ value, rising: isNum(value) && isNum(trend.value) ? Math.abs(value) >= Math.abs(trend.value) : true });
  useEffect(() => {
    before.current = new Set(keys);
  });
  return (
    <span className="counter" role="img" aria-label={text}>
      <AnimatePresence initial={false}>
        {chars.map((ch, i) => (
          <Reel key={keys[i]} char={ch} order={i} entering={before.current !== null && !before.current.has(keys[i])} rising={trend.rising} duration={duration} gap={gap} />
        ))}
      </AnimatePresence>
    </span>
  );
}

// ---------- Text that swaps ----------
export function Swap({ children, id, className }) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span
        key={id ?? String(children)}
        className={className}
        style={{ display: "inline-block" }}
        initial={{ opacity: 0, y: "0.3em", filter: "blur(4px)" }}
        animate={{ opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: dur.standard, ease: ease.enter } }}
        exit={{ opacity: 0, y: "-0.3em", filter: "blur(2px)", transition: { duration: dur.fast, ease: ease.standard } }}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

// ---------- Status ----------
// The arrow follows the number, the colour says whether that is good.
export function Delta({ value, text, good = "up", plain }) {
  const dir = !isNum(value) || Math.abs(value) < 5e-7 ? 0 : Math.sign(value);
  const tone = plain || dir === 0 ? "" : (dir > 0) === (good === "up") ? "up" : "down";
  const Icon = dir > 0 ? ArrowUpRight : dir < 0 ? ArrowDownRight : Minus;
  return (
    <span className={`delta ${tone}`}>
      <Icon size={14} strokeWidth={2.2} aria-hidden />
      <Swap>{text}</Swap>
    </span>
  );
}

export function Badge({ tone = "", icon: Icon, children }) {
  return (
    <span className={`badge ${tone}`}>
      {Icon && <Icon size={12} strokeWidth={2.4} aria-hidden />}
      <Swap>{children}</Swap>
    </span>
  );
}

// ---------- Controls ----------
export function Segmented({ options, value, onChange, label, block }) {
  const ref = useRef(null);
  const [box, setBox] = useState(null);
  const measure = () => {
    const el = ref.current?.querySelector('[aria-checked="true"]');
    if (el) setBox((b) => (b && b.x === el.offsetLeft && b.w === el.offsetWidth ? b : { x: el.offsetLeft, w: el.offsetWidth }));
  };
  useLayoutEffect(measure, [value, options.length]);
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className={`seg ${block ? "block" : ""}`} role="radiogroup" aria-label={label}>
      {box && <motion.span className="seg-thumb" initial={false} animate={{ x: box.x, width: box.w }} transition={spring.snappy} />}
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// A dropdown. The list opens under the button, a highlight follows the pointer or the arrow keys.
const ITEM = 34;
export function Select({ options, value, onChange, label, placeholder = "Select", icon: Icon }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef(null);
  const current = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (option) => {
    setOpen(false);
    if (option.value !== value) onChange(option.value);
  };
  const keys = (e) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === "Escape" || e.key === "Tab") setOpen(false);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(options[active]);
    }
  };

  return (
    <div ref={ref} className="select">
      <motion.button
        type="button"
        className="select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${current?.label ?? placeholder}`}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={keys}
        whileTap={{ scale: 0.985 }}
        transition={spring.responsive}
      >
        {Icon && <Icon size={14} className="select-icon" />}
        <span className="select-label">{label}</span>
        <span className={`select-value ${current ? "" : "unset"}`}><Swap>{current?.label ?? placeholder}</Swap></span>
        <ChevronsUpDown size={14} className="select-icon" />
      </motion.button>
      <AnimatePresence>
        {open && (
          <motion.ul
            className="select-list"
            role="listbox"
            aria-label={label}
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: dur.exit, ease: ease.exit } }}
            transition={spring.snappy}
          >
            <motion.span className="select-highlight" initial={false} animate={{ y: active * ITEM }} transition={spring.snappy} />
            {options.map((option, i) => (
              <motion.li
                key={option.value}
                role="option"
                aria-selected={option.value === value}
                className={`select-item ${i === active ? "active" : ""}`}
                onPointerEnter={() => setActive(i)}
                onClick={() => pick(option)}
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.018, duration: dur.fast }}
              >
                <span>{option.label}</span>
                {option.value === value && <Check size={14} strokeWidth={2.4} />}
              </motion.li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Button({ variant = "", className = "", children, ...rest }) {
  return (
    <motion.button
      type="button"
      className={`btn ${variant} ${className}`}
      whileTap={rest.disabled ? undefined : { scale: 0.97 }}
      transition={spring.responsive}
      {...rest}
    >
      {children}
    </motion.button>
  );
}

export function Switch({ checked, onChange, label }) {
  const [pressed, setPressed] = useState(false);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
      onClick={() => onChange(!checked)}
    >
      <motion.span
        className="switch-thumb"
        initial={false}
        animate={{ x: checked ? (pressed ? 13 : 18) : 0, width: pressed ? 23 : 18 }}
        transition={spring.smooth}
      />
    </button>
  );
}

export function Stepper({ value, onChange, min, max, step = 1, format = String, label }) {
  const set = (v) => onChange(clamp(Math.round(v / step) * step, min, max));
  return (
    <div className="stepper" role="group" aria-label={label}>
      <motion.button type="button" aria-label={`Decrease ${label}`} disabled={value <= min} whileTap={{ scale: 0.9 }} transition={spring.responsive} onClick={() => set(value - step)}>
        <Minus size={15} />
      </motion.button>
      <span className="stepper-value"><Counter value={value} format={format} /></span>
      <motion.button type="button" aria-label={`Increase ${label}`} disabled={value >= max} whileTap={{ scale: 0.9 }} transition={spring.responsive} onClick={() => set(value + step)}>
        <Plus size={15} />
      </motion.button>
    </div>
  );
}

// One thumb for a number, two for a range.
export function Slider({ min, max, step = 1, value, onChange, minGap = 0, label, accent, disabled, format = String }) {
  const values = Array.isArray(value) ? value : [value];
  const ref = useRef(null);
  const [drag, setDrag] = useState(null);
  const at = (v) => ((clamp(v, min, max) - min) / (max - min)) * 100;
  const set = (k, v) => {
    const next = [...values];
    next[k] = clamp(min + Math.round((v - min) / step) * step, min, max);
    if (next.length === 2) {
      if (k === 0) next[0] = Math.min(next[0], next[1] - minGap);
      else next[1] = Math.max(next[1], next[0] + minGap);
    }
    if (next.some((x, i) => x !== values[i])) onChange(Array.isArray(value) ? next : next[0]);
  };
  const fromPointer = (e) => {
    const r = ref.current.getBoundingClientRect();
    return min + clamp((e.clientX - r.left) / r.width, 0, 1) * (max - min);
  };
  const down = (e) => {
    const v = fromPointer(e);
    const k = values.length === 1 || Math.abs(v - values[0]) <= Math.abs(v - values[1]) ? 0 : 1;
    ref.current.setPointerCapture(e.pointerId);
    setDrag(k);
    set(k, v);
  };
  const keys = (k) => (e) => {
    const by = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -5 * step, PageUp: 5 * step }[e.key];
    if (by) {
      e.preventDefault();
      set(k, values[k] + by);
    }
  };
  const lo = values.length === 2 ? values[0] : min;
  const hi = values[values.length - 1];
  return (
    <div
      ref={ref}
      className={`slider ${drag !== null ? "dragging" : ""} ${accent ? "accent" : ""} ${disabled ? "disabled" : ""}`}
      style={{ margin: "0 9px" }}
      onPointerDown={down}
      onPointerMove={(e) => drag !== null && set(drag, fromPointer(e))}
      onPointerUp={() => setDrag(null)}
      onPointerCancel={() => setDrag(null)}
    >
      <div className="slider-track" />
      <div className="slider-fill" style={{ left: `${at(lo)}%`, width: `${at(hi) - at(lo)}%` }} />
      {values.map((v, k) => (
        <button
          key={k}
          type="button"
          className="slider-thumb"
          role="slider"
          aria-label={values.length === 2 ? `${label} ${k === 0 ? "from" : "to"}` : label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={v}
          aria-valuetext={format(v)}
          disabled={disabled}
          style={{ left: `${at(v)}%` }}
          onKeyDown={keys(k)}
        />
      ))}
    </div>
  );
}

// ---------- Layout ----------
export function Card({ title, sub, tools, children, className = "", flush }) {
  return (
    <motion.section className={`card ${className}`} variants={cardVariants}>
      {(title || tools) && (
        <header className="card-head">
          <div className="card-titles">
            <h2 className="card-title">{title}</h2>
            {sub && <span className="card-sub"><Swap>{sub}</Swap></span>}
          </div>
          {tools && <div className="card-tools">{tools}</div>}
        </header>
      )}
      <div className={`card-body ${flush ? "flush" : ""}`}>{children}</div>
    </motion.section>
  );
}

// A tile with a label, a rolling number and a line underneath. Clickable tiles share one sliding highlight.
export function Stat({ label, value, format, sub, selected, onClick, group, title, tone }) {
  const body = (
    <>
      {selected && <motion.span className="stat-thumb" layoutId={group} transition={spring.snappy} />}
      <span className="stat-label">{label}</span>
      <span className={`stat-value ${tone ? `${tone}-text` : ""}`}>{typeof value === "string" ? <Swap>{value}</Swap> : <Counter value={value} format={format} />}</span>
      <span className="stat-sub">{sub}</span>
    </>
  );
  if (!onClick) return <motion.div className="stat" title={title} variants={cardVariants}>{body}</motion.div>;
  return (
    <motion.button type="button" className="stat" title={title} aria-pressed={!!selected} onClick={onClick} whileTap={{ scale: 0.985 }} transition={spring.responsive}>
      {body}
    </motion.button>
  );
}

export function Legend({ items }) {
  return (
    <div className="legend">
      {items.map((it) => (
        <span key={it.label} style={{ color: it.dashed ? it.color : undefined }}>
          <i className={`${it.box ? "box" : ""} ${it.dashed ? "dash" : ""}`} style={{ background: it.color, opacity: it.opacity }} />
          <span style={{ color: "var(--fg-2)" }}>{it.label}</span>
        </span>
      ))}
    </div>
  );
}

export function KV({ label, children }) {
  return (
    <div className="kv">
      <span>{label}</span>
      <b>{children}</b>
    </div>
  );
}

export function Expand({ open, children }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          style={{ overflow: "hidden" }}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={spring.morph}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Skeleton({ height = 16, width = "100%", delay = 0, style }) {
  return <div className="skel" style={{ height, width, animationDelay: `${delay}s`, ...style }} />;
}
