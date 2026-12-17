/**
 * The desktop window starts hidden (`"visible": false` in tauri.conf.json).
 * The page first paints the native window and webview background in its own
 * colour, then reveals the window once it has painted; the Rust host shows
 * it anyway after a few seconds if this never runs. The background matters
 * because WebKitGTK runs no animation frames in a never-shown window and
 * shows the native background for a frame or more after show(), before the
 * page paints.
 */

/**
 * How long to wait for a painted frame. A hidden webview may not run
 * animation frames at all, so the reveal can't wait for them alone.
 */
export const REVEAL_TIMEOUT_MS = 100;

export interface RevealDeps {
  requestFrame: (cb: () => void) => number;
  cancelFrame: (id: number) => void;
  setTimer: (cb: () => void, ms: number) => number;
  clearTimer: (id: number) => void;
  reveal: () => void;
}

/**
 * Calls `reveal` once: on the second animation frame (the first has painted
 * by then), or after `REVEAL_TIMEOUT_MS` if frames don't come. Returns a
 * cancel function, for use as an effect's cleanup.
 */
export function revealAfterPaint(deps: RevealDeps): () => void {
  let done = false;
  let frame = 0;
  let timer = 0;
  const stop = () => {
    done = true;
    deps.cancelFrame(frame);
    deps.clearTimer(timer);
  };
  const finish = () => {
    if (done) return;
    stop();
    deps.reveal();
  };
  frame = deps.requestFrame(() => {
    frame = deps.requestFrame(finish);
  });
  timer = deps.setTimer(finish, REVEAL_TIMEOUT_MS);
  return stop;
}

/**
 * A computed CSS colour (`rgb(r, g, b)`, or `rgba(...)` with alpha 1) as
 * `#RRGGBB`, for the native window background; `null` when it isn't opaque.
 */
export function cssColorToHex(value: string): string | null {
  const m = value
    .trim()
    .match(
      /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/,
    );
  if (!m) return null;
  if (m[4] !== undefined && Number(m[4]) !== 1) return null;
  const channels = [m[1], m[2], m[3]].map(Number);
  if (channels.some((c) => c > 255)) return null;
  return `#${channels
    .map((c) => c.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

export interface PrepareRevealDeps {
  /** The page's background as `#RRGGBB`, or `null` if it has none. */
  background: string | null;
  setBackground: (hex: string) => Promise<void>;
  reveal: () => Promise<void>;
  warn: (message: string, err: unknown) => void;
}

/**
 * Starts painting the native window background in the page's colour now,
 * and returns the reveal to call once the page has painted. The reveal waits
 * for the background (WebKitGTK shows it for a frame before the page
 * paints), still runs if that call fails, and reports failures to `warn`
 * rather than throwing.
 */
export function prepareReveal(deps: PrepareRevealDeps): () => Promise<void> {
  let started: Promise<void>;
  try {
    started = deps.background
      ? deps.setBackground(deps.background)
      : Promise.resolve();
  } catch (err) {
    started = Promise.reject(err);
  }
  const backgroundReady = started.catch((err) => {
    deps.warn("Couldn't set the window background", err);
  });
  return () =>
    backgroundReady
      .then(() => deps.reveal())
      .catch((err) => {
        deps.warn("Couldn't reveal the window", err);
      });
}
