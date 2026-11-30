// Entry point. Talks to Streamlit: sends requests, receives either a loading status or the numbers as JSON.
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import interUrl from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url";
import "./style.css";
import App from "./App.jsx";
import { Boot } from "./boot.jsx";
import { dur } from "./lib.js";

const inter = new FontFace("Inter Variable", `url(${interUrl}) format("woff2")`, { weight: "100 900", style: "normal", display: "swap" });
document.fonts.add(inter);
inter.load().catch(() => {});

// Streamlit's message protocol for custom components.
const post = (type, data = {}) => window.parent.postMessage({ isStreamlitMessage: true, type, ...data }, "*");

function Root() {
  // doc: the last numbers. boot: Python's status while it is still loading, or its error.
  const [state, setState] = useState({ raw: null, doc: null, boot: null, n: 0 });
  const [live, setLive] = useState(null);       // what each source delivered and its last connection test
  const counter = useRef(0);
  const last = useRef({});

  useEffect(() => {
    const onMessage = (event) => {
      if (event.source !== window.parent || event.data?.type !== "streamlit:render") return;
      const { payload, n = 0, live: status } = event.data.args ?? {};
      if (typeof payload !== "string") return;
      counter.current = Math.max(counter.current, n);
      if (typeof status === "string") setLive(JSON.parse(status));
      setState((s) => {
        if (s.raw === payload) return s.n === n ? s : { ...s, n };
        const data = JSON.parse(payload);
        return data.boot || data.error ? { ...s, raw: payload, boot: data, n } : { raw: payload, doc: data, boot: null, n };
      });
    };
    window.addEventListener("message", onMessage);
    post("streamlit:componentReady", { apiVersion: 1 });
    post("streamlit:setFrameHeight", { height: Math.max(600, window.innerHeight) });
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Every request gets a number. Python sends it back, so an answer can be matched to its question.
  const request = useCallback((value) => {
    counter.current += 1;
    last.current = value;
    post("streamlit:setComponentValue", { value: { ...value, n: counter.current }, dataType: "json" });
    return counter.current;
  }, []);

  // While Python is loading, ask again: at once when it is about to calculate, otherwise a few times a second.
  const { boot, n, doc } = state;
  useEffect(() => {
    if (!boot || boot.error) return undefined;
    const again = () => request({ ...last.current, boot: true, stage: boot.stage, retry: false });
    const timer = setTimeout(again, boot.stage === "build" ? 20 : 400);
    return () => clearTimeout(timer);
  }, [boot, n, request]);

  return (
    <AnimatePresence mode="wait" initial={false}>
      {doc ? (
        <motion.div key="app" style={{ height: "100%" }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: dur.standard }}>
          <App fresh={doc} answered={boot ? -1 : n} send={request} live={live} />
        </motion.div>
      ) : (
        <motion.div key="boot" style={{ height: "100%" }} exit={{ opacity: 0 }} transition={{ duration: dur.fast }}>
          <Boot boot={boot} onRetry={() => request({ ...last.current, boot: true, retry: true })} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

createRoot(document.getElementById("root")).render(
  <MotionConfig reducedMotion="user">
    <Root />
  </MotionConfig>,
);
