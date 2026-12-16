import { describe, expect, it } from "vitest";
import {
  COLOR_THEME_IDS,
  COLOR_THEMES,
  type ColorTheme,
  type ColorThemeId,
  contrastRatio,
  cssVarsFor,
  DEFAULT_COLOR_THEME,
  getColorTheme,
  hexToHsl,
  hslToHex,
  hslToRgb,
  isSingleVariant,
  onlyVariantNote,
  readStoredColorTheme,
  resolveVariant,
  THEME_TOKENS,
  type ThemePalette,
  themeSnapshot,
  windowThemeFor,
} from "./colorThemes";

describe("colour theme registry", () => {
  it("has exactly one entry per id, in the contract's order", () => {
    expect(COLOR_THEMES.map((theme) => theme.id)).toEqual([...COLOR_THEME_IDS]);
  });

  it("defaults to Valeon, which carries no palette overrides", () => {
    expect(DEFAULT_COLOR_THEME).toBe("valeon");
    const valeon = COLOR_THEMES.find((theme) => theme.id === "valeon");
    expect(valeon?.variants).toEqual({});
  });
});

function palette(background: string, overrides: Partial<ThemePalette> = {}) {
  const entries = THEME_TOKENS.map((token) => [token, "0 0% 50%"]);
  return {
    ...Object.fromEntries(entries),
    background,
    windowBackground: "#000000",
    particleRgb: "1, 2, 3",
    ...overrides,
  } as ThemePalette;
}

const LIGHT = palette("0 0% 100%", { windowBackground: "#FFFFFF" });
const DARK = palette("0 0% 0%", {
  windowBackground: "#000000",
  particleRgb: "9, 9, 9",
});

function theme(
  name: string,
  variants: ColorTheme["variants"],
  id: ColorThemeId = "nord",
): ColorTheme {
  return { id, name, source: "x", licence: "MIT", swatch: [], variants };
}

const BOTH = theme("Both", { light: LIGHT, dark: DARK }, "github");
const DARK_ONLY = theme("Nord", { dark: DARK }, "nord");
const LIGHT_ONLY = theme("Sunny", { light: LIGHT }, "solarized");
const VALEON = getColorTheme("valeon");

describe("resolveVariant", () => {
  it("follows the mode for two-variant themes and Valeon", () => {
    for (const t of [BOTH, VALEON]) {
      expect(resolveVariant(t, "dark", false)).toBe("dark");
      expect(resolveVariant(t, "light", true)).toBe("light");
      expect(resolveVariant(t, "system", true)).toBe("dark");
      expect(resolveVariant(t, "system", false)).toBe("light");
    }
  });

  it("uses the only variant whatever the mode", () => {
    for (const mode of ["system", "light", "dark"] as const) {
      for (const prefersDark of [true, false]) {
        expect(resolveVariant(DARK_ONLY, mode, prefersDark)).toBe("dark");
        expect(resolveVariant(LIGHT_ONLY, mode, prefersDark)).toBe("light");
      }
    }
  });

  it("leaves its inputs untouched (a stored dark mode survives a light-only theme)", () => {
    const before = JSON.stringify(LIGHT_ONLY);
    const mode = "dark" as const;
    expect(resolveVariant(LIGHT_ONLY, mode, true)).toBe("light");
    expect(mode).toBe("dark");
    expect(JSON.stringify(LIGHT_ONLY)).toBe(before);
  });
});

describe("single-variant themes", () => {
  it("isSingleVariant is true only with exactly one variant", () => {
    expect(isSingleVariant(DARK_ONLY)).toBe(true);
    expect(isSingleVariant(LIGHT_ONLY)).toBe(true);
    expect(isSingleVariant(BOTH)).toBe(false);
    expect(isSingleVariant(VALEON)).toBe(false);
  });

  it("onlyVariantNote names the theme and its one variant", () => {
    expect(onlyVariantNote(DARK_ONLY)).toBe("Nord has only a dark variant");
    expect(onlyVariantNote(LIGHT_ONLY)).toBe("Sunny has only a light variant");
    expect(onlyVariantNote(BOTH)).toBeNull();
    expect(onlyVariantNote(VALEON)).toBeNull();
  });

  it("windowThemeFor passes the mode through unless there is one variant", () => {
    for (const mode of ["system", "light", "dark"] as const) {
      expect(windowThemeFor(BOTH, mode)).toBe(mode);
      expect(windowThemeFor(VALEON, mode)).toBe(mode);
      expect(windowThemeFor(DARK_ONLY, mode)).toBe("dark");
      expect(windowThemeFor(LIGHT_ONLY, mode)).toBe("light");
    }
  });
});

describe("cssVarsFor", () => {
  it("sets every palette token and the particle colour", () => {
    const vars = cssVarsFor(BOTH, "dark");
    expect(Object.keys(vars)).toHaveLength(THEME_TOKENS.length + 1);
    for (const token of THEME_TOKENS) {
      expect(vars[`--${token}`]).toBe(DARK[token]);
    }
    expect(vars["--particle-rgb"]).toBe("9, 9, 9");
    expect(vars["--windowBackground"]).toBeUndefined();
  });

  it("is empty for Valeon and for a variant the theme lacks", () => {
    expect(cssVarsFor(VALEON, "dark")).toEqual({});
    expect(cssVarsFor(VALEON, "light")).toEqual({});
    expect(cssVarsFor(DARK_ONLY, "light")).toEqual({});
  });
});

describe("themeSnapshot", () => {
  it("is null for Valeon", () => {
    expect(themeSnapshot(VALEON)).toBeNull();
  });

  it("stores every variant the theme has, with its background and vars", () => {
    const raw = themeSnapshot(BOTH);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw ?? "");
    expect(parsed).toEqual({
      id: "github",
      variants: {
        light: { background: "#FFFFFF", vars: cssVarsFor(BOTH, "light") },
        dark: { background: "#000000", vars: cssVarsFor(BOTH, "dark") },
      },
    });
    const single = JSON.parse(themeSnapshot(DARK_ONLY) ?? "");
    expect(Object.keys(single.variants)).toEqual(["dark"]);
  });
});

describe("readStoredColorTheme", () => {
  it("accepts every known id", () => {
    for (const id of COLOR_THEME_IDS) {
      expect(readStoredColorTheme(id)).toBe(id);
    }
  });

  it("falls back to Valeon for missing or unknown values", () => {
    expect(readStoredColorTheme(null)).toBe("valeon");
    expect(readStoredColorTheme("")).toBe("valeon");
    expect(readStoredColorTheme("monokai")).toBe("valeon");
    expect(readStoredColorTheme("toString")).toBe("valeon");
  });
});

describe("colour maths", () => {
  it("converts HSL triplets to RGB and hex", () => {
    expect(hslToRgb("0 0% 100%")).toEqual([255, 255, 255]);
    expect(hslToRgb("0 0% 0%")).toEqual([0, 0, 0]);
    expect(hslToRgb("0 100% 50%")).toEqual([255, 0, 0]);
    expect(hslToRgb("120 100% 25%")).toEqual([0, 128, 0]);
    expect(hslToHex("145 12% 10%")).toBe("#161D19");
  });

  it("converts hex to an HSL triplet that round-trips", () => {
    for (const hex of ["#282A36", "#2E3440", "#FDF6E3", "#1E1E2E", "#FFFFFF"]) {
      expect(hslToHex(hexToHsl(hex))).toBe(hex);
    }
  });

  it("computes WCAG contrast ratios", () => {
    expect(contrastRatio("0 0% 0%", "0 0% 100%")).toBeCloseTo(21, 5);
    expect(contrastRatio("0 0% 100%", "0 0% 100%")).toBeCloseTo(1, 5);
    // Symmetric
    expect(contrastRatio("0 0% 100%", "0 0% 0%")).toBeCloseTo(21, 5);
    // Valeon light muted text on background (plan audit: 3.86:1)
    expect(contrastRatio("145 15% 45%", "145 30% 96%")).toBeCloseTo(3.86, 2);
  });

  it("composites alpha over the base colour", () => {
    // 50% black over white is mid grey (#808080 within rounding).
    const ratio = contrastRatio("0 0% 0% / 0.5", "0 0% 100%");
    expect(ratio).toBeCloseTo(contrastRatio("0 0% 50%", "0 0% 100%"), 1);
    // A translucent surface is composited over the given base first.
    expect(contrastRatio("0 0% 100%", "0 0% 0% / 0", "0 0% 100%")).toBeCloseTo(
      1,
      5,
    );
  });
});
