import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { revealMainWindow } from "@/lib/tauri";
import { revealAfterPaint } from "@/lib/windowReveal";
import { App } from "./App";
import "./index.css";

/** Shows the desktop window (created hidden) once the first render has painted. */
function RevealWindow() {
  useEffect(
    () =>
      revealAfterPaint({
        requestFrame: (cb) => window.requestAnimationFrame(cb),
        cancelFrame: (id) => window.cancelAnimationFrame(id),
        setTimer: (cb, ms) => window.setTimeout(cb, ms),
        clearTimer: (id) => window.clearTimeout(id),
        reveal: () => {
          revealMainWindow().catch((err) => {
            console.warn("Couldn't reveal the window", err);
          });
        },
      }),
    [],
  );
  return null;
}

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Missing #root element");
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
    <RevealWindow />
  </StrictMode>,
);
