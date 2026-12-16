// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  COLOR_THEMES,
  type ColorTheme,
  cssVarsFor,
  resolveVariant,
  type ThemeMode,
  themeSnapshot,
} from "./colorThemes";

/**
 * Runs the inline start-up script from index.html against a fake document,
 * and checks it applies the same variant `resolveVariant` would, before
 * React (and useTheme) mounts. Node environment: the script is run with
 * `new Function`, which the edge runtime disallows.
 */

const HTML = readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
const SCRIPT = (() => {
  const match = HTML.match(/<script>([\s\S]*?)<\/script>/);
  if (!match?.[1]) throw new Error("No inline start-up script in index.html");
  return match[1];
})();

function run(storage: Record<string, string>, prefersDark: boolean) {
  const classes = new Set<string>();
  const props = new Map<string, string>();
  const root = {
    classList: {
      toggle: (name: string, force: boolean) =>
        force ? classes.add(name) : classes.delete(name),
    },
    style: {
      backgroundColor: "",
      setProperty: (name: string, value: string) => props.set(name, value),
    },
  };
  const localStorage = {
    getItem: (key: string) => storage[key] ?? null,
  };
  const window = {
    matchMedia: () => ({ matches: prefersDark }),
  };
  new Function("document", "localStorage", "window", SCRIPT)(
    { documentElement: root },
    localStorage,
    window,
  );
  return {
    dark: classes.has("dark") && classes.has("dark-mode"),
    classes: [...classes].sort(),
    vars: Object.fromEntries(props),
    background: root.style.backgroundColor,
  };
}

const MODES: (ThemeMode | null)[] = ["system", "light", "dark", null];

describe("index.html start-up script", () => {
  it("keeps today's Valeon behaviour without a snapshot", () => {
    for (const prefersDark of [true, false]) {
      expect(run({}, prefersDark)).toEqual({
        dark: prefersDark,
        classes: prefersDark ? ["dark", "dark-mode"] : [],
        vars: {},
        background: prefersDark ? "#161D19" : "#F2F8F4",
      });
      expect(run({ "fleetdeck:theme": "dark" }, prefersDark).background).toBe(
        "#161D19",
      );
      expect(run({ "fleetdeck:theme": "light" }, prefersDark).background).toBe(
        "#F2F8F4",
      );
    }
  });

  const themed = COLOR_THEMES.filter((t) => t.id !== "valeon");
  it.each(themed)("applies $name the way resolveVariant does", (theme) => {
    const snapshot = themeSnapshot(theme as ColorTheme) ?? "";
    for (const mode of MODES) {
      for (const prefersDark of [true, false]) {
        const storage: Record<string, string> = {
          "fleetdeck:color-theme": theme.id,
          "fleetdeck:theme-snapshot": snapshot,
        };
        if (mode) storage["fleetdeck:theme"] = mode;
        const variant = resolveVariant(theme, mode ?? "system", prefersDark);
        const result = run(storage, prefersDark);
        expect(result.dark, `${mode} ${prefersDark}`).toBe(variant === "dark");
        expect(result.vars).toEqual(cssVarsFor(theme, variant));
        expect(result.background).toBe(
          theme.variants[variant]?.windowBackground,
        );
      }
    }
  });

  it("ignores a snapshot left by another theme, or one that doesn't parse", () => {
    const nord = themeSnapshot(
      COLOR_THEMES.find((t) => t.id === "nord") as ColorTheme,
    );
    for (const storage of [
      { "fleetdeck:color-theme": "valeon", "fleetdeck:theme-snapshot": nord },
      { "fleetdeck:theme-snapshot": nord },
      { "fleetdeck:color-theme": "nord", "fleetdeck:theme-snapshot": "{nope" },
    ]) {
      const result = run(
        { ...(storage as Record<string, string>), "fleetdeck:theme": "light" },
        true,
      );
      expect(result).toEqual({
        dark: false,
        classes: [],
        vars: {},
        background: "#F2F8F4",
      });
    }
  });
});
