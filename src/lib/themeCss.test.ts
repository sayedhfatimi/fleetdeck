import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  SELECTED_FILL_CONTRAST,
  THEME_TOKENS,
} from "./colorThemes";
import VALEON_0_1_2 from "./themeCss.valeon-0.1.2.json";

/**
 * Proves the Valeon theme renders exactly as in 0.1.2: every `--uui-*`
 * variable, resolved through `var()`, keeps its 0.1.2 value in light and
 * dark. Reads the stylesheet from disk because Vitest stubs CSS imports.
 */

const CSS = readFileSync(
  path.resolve(process.cwd(), "src/styles/uui-theme.css"),
  "utf8",
);

type Decls = Record<string, string>;

function block(selector: RegExp): Decls {
  const start = CSS.search(selector);
  if (start < 0) throw new Error(`No block for ${selector}`);
  const open = CSS.indexOf("{", start);
  const close = CSS.indexOf("}", open);
  const body = CSS.slice(open + 1, close).replace(/\/\*[\s\S]*?\*\//g, "");
  const decls: Decls = {};
  for (const match of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    decls[match[1] as string] = (match[2] as string).trim();
  }
  return decls;
}

const ROOT = block(/:root\s*\{/);
const DARK = block(/\.dark,\s*\.dark-mode\s*\{/);
/** On `<html class="dark">` both blocks apply; dark wins where it declares. */
const DARK_CASCADE = { ...ROOT, ...DARK };

function resolve(decls: Decls, value: string, depth = 0): string {
  if (depth > 20) throw new Error(`var() loop in ${value}`);
  return value.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
    const inner = decls[name];
    if (inner === undefined) throw new Error(`Undefined ${name}`);
    return resolve(decls, inner, depth + 1);
  });
}

function resolvedUui(decls: Decls): Decls {
  const out: Decls = {};
  for (const name of Object.keys(decls).sort()) {
    if (name.startsWith("--uui-"))
      out[name] = resolve(decls, decls[name] ?? "");
  }
  return out;
}

const HSL_TRIPLET = /^-?[\d.]+\s+[\d.]+%\s+[\d.]+%(\s*\/\s*[\d.]+)?$/;

function baseColourVars(decls: Decls): string[] {
  return Object.entries(decls)
    .filter(
      ([name, value]) => !name.startsWith("--uui-") && HSL_TRIPLET.test(value),
    )
    .map(([name]) => name.slice(2))
    .sort();
}

describe("Valeon stylesheet", () => {
  it("resolves every --uui-* variable to its 0.1.2 value in light", () => {
    expect(resolvedUui(ROOT)).toEqual(VALEON_0_1_2.light);
  });

  it("resolves every --uui-* variable to its 0.1.2 value in dark", () => {
    expect(resolvedUui(DARK_CASCADE)).toEqual(VALEON_0_1_2.dark);
  });

  it("has no literal hsl(<number> in any --uui-* declaration", () => {
    for (const decls of [ROOT, DARK]) {
      for (const [name, value] of Object.entries(decls)) {
        if (name.startsWith("--uui-")) {
          expect(value, name).not.toMatch(/hsl\(\s*\d/);
        }
      }
    }
  });

  it("declares exactly the ThemeToken base colours in each block", () => {
    const expected = [...THEME_TOKENS].sort();
    expect(baseColourVars(ROOT)).toEqual(expected);
    expect(baseColourVars(DARK)).toEqual(expected);
  });
});

describe("Valeon's selected-item fill", () => {
  // --sidebar-accent is the selected nav item (on --sidebar) and the focused
  // row in menus, selects and the palette (on --popover, and --card around
  // them). Colour themes must make it stand out at least as much as Valeon's
  // smallest ratio for those pairs: light 1.1183 (on --sidebar), dark 1.0508
  // (on --card and --popover).
  it.each([
    ["light", ROOT],
    ["dark", DARK_CASCADE],
  ] as const)("records Valeon's smallest ratio in %s", (variant, decls) => {
    const ratios = (["sidebar", "popover", "card"] as const).map((surface) =>
      contrastRatio(
        decls["--sidebar-accent"] ?? "",
        decls[`--${surface}`] ?? "",
      ),
    );
    expect(Math.min(...ratios)).toBeCloseTo(SELECTED_FILL_CONTRAST[variant], 4);
  });
});
