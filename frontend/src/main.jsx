// Entry point. Talks to Streamlit: receives the numbers as JSON, sends the chosen assumptions back.
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig } from "motion/react";
import { LoaderCircle, RotateCcw, TriangleAlert } from "lucide-react";
import interUrl from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url";
import "./style.css";
import App from "./App.jsx";
import { Button } from "./ui.jsx";

const inter = new FontFace("Inter Variable", `url(${interUrl}) format("woff2")`, { weight: "100 900", style: "normal", display: "swap" });
document.fonts.add(inter);
inter.load().catch(() => {});

// Streamlit's message protocol for custom components.
const post = (type, data = {}) => window.parent.postMessage({ isStreamlitMessage: true, type, ...data }, "*");

function Root() {
  const [state, setState] = useState({ raw: null, doc: null, n: 0 });

  useEffect(() => {
    const onMessage = (event) => {
      if (event.source !== window.parent || event.data?.type !== "streamlit:render") return;
      const { payload, n = 0 } = event.data.args ?? {};
      if (typeof payload !== "string") return;
      setState((s) => (s.raw === payload && s.n === n ? s : { raw: payload, doc: JSON.parse(payload), n }));
    };
    window.addEventListener("message", onMessage);
    post("streamlit:componentReady", { apiVersion: 1 });
    post("streamlit:setFrameHeight", { height: Math.max(600, window.innerHeight) });
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const send = useCallback((value) => post("streamlit:setComponentValue", { value, dataType: "json" }), []);

  if (!state.doc) {
    return (
      <div className="center">
        <div className="center-box">
          <LoaderCircle className="spin" size={22} />
          <span>Loading market data</span>
        </div>
      </div>
    );
  }
  if (state.doc.error) {
    return (
      <div className="center">
        <div className="center-box">
          <TriangleAlert size={22} color="var(--warn)" />
          <span>{state.doc.error}</span>
          <Button onClick={() => send({ a: null, etf: false, n: state.n + 1, retry: true })}><RotateCcw size={14} />Try again</Button>
        </div>
      </div>
    );
  }
  return <App doc={state.doc} answered={state.n} send={send} />;
}

createRoot(document.getElementById("root")).render(
  <MotionConfig reducedMotion="user">
    <Root />
  </MotionConfig>,
);
