import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { revealMainWindow, setWindowBackground } from "@/lib/tauri";
import {
  cssColorToHex,
  prepareReveal,
  revealAfterPaint,
} from "@/lib/windowReveal";
import { App } from "./App";
import "./index.css";

// Before anything can show the window: paint its native background in the
// page's colour (set by the start-up script in index.html), so the frame
// shown before the page paints is the theme's background, not the dark
// default in tauri.conf.json. The reveal waits for this.
const revealWhenBackgroundSet = prepareReveal({
  background: cssColorToHex(
    getComputedStyle(document.documentElement).backgroundColor,
  ),
  setBackground: setWindowBackground,
  reveal: revealMainWindow,
  warn: (message, err) => console.warn(message, err),
});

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
          void revealWhenBackgroundSet();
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
