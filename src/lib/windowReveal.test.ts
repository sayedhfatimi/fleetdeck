// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REVEAL_TIMEOUT_MS, revealAfterPaint } from "./windowReveal";

/** Fake frame and timer queues the test advances by hand. */
function fakeClock() {
  let nextId = 1;
  const frames = new Map<number, () => void>();
  const timers = new Map<number, { cb: () => void; ms: number }>();
  let revealed = 0;
  const deps = {
    requestFrame: (cb: () => void) => {
      const id = nextId++;
      frames.set(id, cb);
      return id;
    },
    cancelFrame: (id: number) => frames.delete(id),
    setTimer: (cb: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { cb, ms });
      return id;
    },
    clearTimer: (id: number) => timers.delete(id),
    reveal: () => {
      revealed++;
    },
  };
  return {
    deps,
    revealed: () => revealed,
    /** Runs the frame callbacks queued now (one animation frame). */
    frame: () => {
      const due = [...frames.entries()];
      frames.clear();
      for (const [, cb] of due) cb();
    },
    timeout: () => {
      const due = [...timers.entries()];
      timers.clear();
      for (const [, { cb }] of due) cb();
    },
    timerDelays: () => [...timers.values()].map((t) => t.ms),
  };
}

describe("revealAfterPaint", () => {
  it("reveals after the first frame has painted, not before", () => {
    const clock = fakeClock();
    revealAfterPaint(clock.deps);
    expect(clock.revealed()).toBe(0);
    clock.frame(); // runs before the first paint
    expect(clock.revealed()).toBe(0);
    clock.frame(); // runs once that frame has painted
    expect(clock.revealed()).toBe(1);
  });

  it("reveals after a timeout when no frame comes (a hidden webview may skip frames)", () => {
    const clock = fakeClock();
    revealAfterPaint(clock.deps);
    expect(clock.timerDelays()).toEqual([REVEAL_TIMEOUT_MS]);
    clock.timeout();
    expect(clock.revealed()).toBe(1);
  });

  it("reveals only once when both the frames and the timeout come", () => {
    const clock = fakeClock();
    revealAfterPaint(clock.deps);
    clock.frame();
    clock.frame();
    clock.timeout();
    clock.frame();
    expect(clock.revealed()).toBe(1);
  });

  it("does nothing once cancelled (React StrictMode re-runs effects)", () => {
    const clock = fakeClock();
    const cancel = revealAfterPaint(clock.deps);
    cancel();
    clock.frame();
    clock.frame();
    clock.timeout();
    expect(clock.revealed()).toBe(0);
  });
});

describe("launch wiring", () => {
  const read = (file: string) =>
    readFileSync(path.resolve(process.cwd(), file), "utf8");

  it("creates the main window hidden, keeping its background colour", () => {
    const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
    const main = conf.app.windows.find(
      (w: { label: string }) => w.label === "main",
    );
    expect(main.visible).toBe(false);
    expect(main.backgroundColor).toBe("#161D19");
  });

  it("reveals the window from the app's root", () => {
    const main = read("src/main.tsx");
    expect(main).toMatch(/revealAfterPaint\(/);
    expect(read("src/lib/tauri.ts")).toMatch(/invoke\("reveal_main_window"\)/);
  });

  it("registers the reveal command in the Rust host", () => {
    const lib = read("src-tauri/src/lib.rs");
    expect(lib).toMatch(/fn reveal_main_window\(/);
    expect(lib).toMatch(/generate_handler!\[[\s\S]*reveal_main_window,/);
  });
});
