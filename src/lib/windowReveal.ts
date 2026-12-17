/**
 * The desktop window starts hidden (`"visible": false` in tauri.conf.json),
 * so it never shows the native background before the page paints. The page
 * reveals it once it has painted; the Rust host shows it anyway after a few
 * seconds if this never runs.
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
