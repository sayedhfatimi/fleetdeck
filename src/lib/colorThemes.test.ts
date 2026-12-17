import { describe, expect, it } from "vitest";
import {
  applyThemeToRoot,
  applyThemeToWindow,
  COLOR_THEME_IDS,
  COLOR_THEME_KEY,
  COLOR_THEMES,
  type ColorTheme,
  type ColorThemeId,
  contrastRatio,
  cssVarsFor,
  cycleThemeItem,
  DEFAULT_COLOR_THEME,
  getColorTheme,
  hexToHsl,
  hslToHex,
  hslToRgb,
  isHslTriplet,
  isSingleVariant,
  MODE_KEY,
  onlyVariantNote,
  particleColour,
  readStoredColorTheme,
  resolveVariant,
  SELECTED_FILL_BARS,
  SNAPSHOT_KEY,
  storeColorTheme,
  storeThemeSnapshot,
  THEME_TOKENS,
  type ThemePalette,
  type ThemeToken,
  TOOLTIP_EDGE_BARS,
  TRANSPARENT,
  themeSnapshot,
  tooltipSurface,
  windowBackgroundFor,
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

  it("leaves the theme it reads untouched", () => {
    const before = JSON.stringify(LIGHT_ONLY);
    expect(resolveVariant(LIGHT_ONLY, "dark", true)).toBe("light");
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

describe("theme palettes", () => {
  const themed = COLOR_THEMES.filter((t) => t.id !== "valeon");

  it("ships the variants each upstream project ships, and no others", () => {
    const shipped = Object.fromEntries(
      themed.map((t) => [t.id, Object.keys(t.variants).sort()]),
    );
    expect(shipped).toEqual({
      dracula: ["dark", "light"],
      nord: ["dark"],
      gruvbox: ["dark", "light"],
      "one-dark-pro": ["dark"],
      github: ["dark", "light"],
      solarized: ["dark", "light"],
      ayu: ["dark", "light"],
      catppuccin: ["dark", "light"],
      everforest: ["dark", "light"],
    });
  });

  it("records a source, licence and swatch for every theme", () => {
    for (const t of COLOR_THEMES) {
      expect(t.source, t.id).not.toBe("");
      expect(t.licence, t.id).not.toBe("");
      expect(t.swatch.length, t.id).toBeGreaterThanOrEqual(2);
      expect(t.swatch.length, t.id).toBeLessThanOrEqual(3);
      for (const hex of t.swatch) expect(hex, t.id).toMatch(/^#[\dA-F]{6}$/);
    }
  });

  const cases = themed.flatMap((t) =>
    (["light", "dark"] as const).flatMap((variant) => {
      const p = t.variants[variant];
      return p ? [{ name: `${t.name} ${variant}`, variant, p }] : [];
    }),
  );

  it.each(cases)(
    "$name makes the selected-item fill stand out as much as Valeon's",
    ({ variant, p }) => {
      const bars = SELECTED_FILL_BARS[variant];
      for (const [surface, bar] of [
        ["sidebar", bars.sidebar],
        ["card", bars.card],
        ["popover", bars.card],
        ["background", bars.background],
      ] as const) {
        expect(
          contrastRatio(p["sidebar-accent"], p[surface]),
          `fill on ${surface}`,
        ).toBeGreaterThanOrEqual(bar);
      }
    },
  );

  /** Whether the tooltip surface stands out less than Valeon dark's does. */
  const tooltipBlends = (variant: "light" | "dark", p: ThemePalette) => {
    const surface = tooltipSurface(variant, p);
    return (
      contrastRatio(surface, p.background) < TOOLTIP_EDGE_BARS.background ||
      contrastRatio(surface, p.card) < TOOLTIP_EDGE_BARS.card ||
      contrastRatio(surface, p.popover) < TOOLTIP_EDGE_BARS.card
    );
  };

  it.each(cases)(
    "$name gives tooltips an edge only where their surface blends in",
    ({ variant, p }) => {
      // The tooltip is drawn on --sidebar in dark and --foreground in light.
      // Where it stands out from the page, cards and popovers less than
      // Valeon dark's does, it gets a border that stands out from it as much
      // as Valeon dark's card border does from the card; elsewhere none.
      const border = p["tooltip-border"];
      if (tooltipBlends(variant, p)) {
        expect(border, "an opaque border").not.toContain("/");
        expect(
          contrastRatio(border, tooltipSurface(variant, p)),
          "border on the tooltip",
        ).toBeGreaterThanOrEqual(TOOLTIP_EDGE_BARS.edge);
      } else {
        expect(border).toBe(TRANSPARENT);
      }
    },
  );

  it("gives tooltips an edge in exactly these variants", () => {
    // Recorded so a palette change that adds or drops a border is seen.
    expect(
      cases
        .filter((c) => c.p["tooltip-border"] !== TRANSPARENT)
        .map((c) => c.name),
    ).toEqual([
      "Nord dark",
      "One Dark Pro dark",
      "Solarized dark",
      "Ayu dark",
      "Catppuccin dark",
    ]);
  });

  it.each(cases)(
    "$name keeps muted text distinct from body text (1.25:1)",
    ({ p }) => {
      // Valeon: 1.84 in dark. Muted text that nears body text loses the
      // hierarchy the muted colour exists for.
      expect(
        contrastRatio(p["muted-foreground"], p.foreground),
      ).toBeGreaterThanOrEqual(1.25);
    },
  );

  it.each(cases)("$name sets every token, well-formed", ({ p }) => {
    for (const token of THEME_TOKENS) {
      expect(isHslTriplet(p[token]), `${token}: ${p[token]}`).toBe(true);
    }
    expect(p.particleRgb).toMatch(/^\d{1,3}, \d{1,3}, \d{1,3}$/);
  });

  it.each(cases)(
    "$name paints the window in its background colour",
    ({ p }) => {
      expect(p.windowBackground).toMatch(/^#[\dA-F]{6}$/);
      expect(p.windowBackground).toBe(hslToHex(p.background));
    },
  );

  it.each(cases)("$name meets WCAG AA (4.5:1) for text", ({ variant, p }) => {
    const pairs: [string, string, string][] = [];
    for (const surface of ["background", "card"] as const) {
      for (const text of [
        "foreground",
        "muted-foreground",
        "status-running",
        "status-pending",
        // Error text and the stopped/error status words.
        "destructive",
      ] as const) {
        pairs.push([text, surface, `${text} on ${surface}`]);
      }
    }
    // Brand text: selected tabs and link buttons (--uui-text-brand-secondary),
    // their hover, and the brand tab pill on the selected-item fill.
    for (const surface of ["background", "card", "sidebar-accent"] as const) {
      pairs.push(["primary", surface, `brand text on ${surface}`]);
    }
    for (const surface of ["background", "card"] as const) {
      pairs.push([
        "brand-text-hover",
        surface,
        `brand text hover on ${surface}`,
      ]);
    }
    // Brand badge text (--uui-util-brand-700) on --uui-util-brand-50.
    pairs.push([
      variant === "light" ? "primary" : "sidebar-accent-foreground",
      "sidebar-accent",
      "brand badge text",
    ]);
    pairs.push(["primary-foreground", "primary", "text on the brand fill"]);
    pairs.push([
      "primary-foreground",
      "brand-solid-hover",
      "text on the hovered brand fill",
    ]);
    pairs.push([
      "destructive-foreground",
      "destructive",
      "text on destructive",
    ]);
    pairs.push(["sidebar-foreground", "sidebar", "sidebar text"]);
    pairs.push([
      "sidebar-accent-foreground",
      "sidebar-accent",
      "selected sidebar item",
    ]);
    const failures = pairs
      .map(([fg, bg, label]) => ({
        label,
        ratio: contrastRatio(
          p[fg as ThemeToken],
          p[bg as ThemeToken],
          p.background,
        ),
      }))
      .filter(({ ratio }) => ratio < 4.5)
      .map(({ label, ratio }) => `${label}: ${ratio.toFixed(2)}`);
    // Non-text (3:1): the brand badge's close icon (--uui-util-brand-500) on
    // its hover fill (--uui-util-brand-100).
    const icon = contrastRatio(p.primary, p["util-brand-100"], p.background);
    if (icon < 3)
      failures.push(`brand badge icon on hover: ${icon.toFixed(2)}`);
    // Tooltips: a literal white title on --foreground (light) or --sidebar
    // (dark), with the supporting text in --tooltip-supporting.
    const tooltip = variant === "dark" ? p.sidebar : p.foreground;
    for (const [fg, label] of [
      ["0 0% 100%", "tooltip title"],
      [p["tooltip-supporting"], "tooltip supporting text"],
    ] as const) {
      const ratio = contrastRatio(fg, tooltip);
      if (ratio < 4.5) failures.push(`${label}: ${ratio.toFixed(2)}`);
    }
    expect(failures).toEqual([]);
  });
});

/** A stand-in for `document.documentElement`, enough for applyThemeToRoot. */
function fakeRoot(initial: Record<string, string> = {}) {
  const props = new Map(Object.entries(initial));
  const classes = new Set<string>();
  return {
    props,
    classes,
    classList: {
      toggle(name: string, force: boolean) {
        if (force) classes.add(name);
        else classes.delete(name);
        return force;
      },
    },
    style: {
      backgroundColor: "",
      get length() {
        return props.size;
      },
      item(i: number) {
        return [...props.keys()][i] ?? "";
      },
      setProperty(name: string, value: string) {
        props.set(name, value);
      },
      removeProperty(name: string) {
        props.delete(name);
        return "";
      },
    },
  };
}

describe("applyThemeToWindow", () => {
  // The native window keeps its own background, which WebKitGTK shows for a
  // frame before the page paints (reopening from the tray, resizing): it must
  // follow every theme change, not only the one at launch.
  function fakeWindow(fail?: "theme" | "background") {
    const calls: string[] = [];
    return {
      calls,
      win: {
        setTheme: async (mode: string) => {
          calls.push(`theme ${mode}`);
          if (fail === "theme") throw new Error("no theme");
        },
        setBackground: async (hex: string) => {
          calls.push(`background ${hex}`);
          if (fail === "background") throw new Error("no background");
        },
      },
    };
  }
  const warn = () => {};

  it("paints Valeon's background for the variant, and passes the mode", async () => {
    const { calls, win } = fakeWindow();
    await applyThemeToWindow(
      win,
      getColorTheme("valeon"),
      "system",
      "light",
      warn,
    );
    await applyThemeToWindow(
      win,
      getColorTheme("valeon"),
      "system",
      "dark",
      warn,
    );
    expect(calls).toEqual([
      "theme system",
      "background #F2F8F4",
      "theme system",
      "background #161D19",
    ]);
  });

  it("uses a single-variant theme's only variant and its background", async () => {
    const { calls, win } = fakeWindow();
    const nord = getColorTheme("nord");
    await applyThemeToWindow(win, nord, "light", "dark", warn);
    expect(calls).toEqual([
      "theme dark",
      `background ${nord.variants.dark?.windowBackground}`,
    ]);
  });

  it("still sets the background when the theme call fails, and the other way round", async () => {
    const warned: string[] = [];
    const record = (message: string) => warned.push(message);
    const a = fakeWindow("theme");
    await applyThemeToWindow(
      a.win,
      getColorTheme("valeon"),
      "dark",
      "dark",
      record,
    );
    expect(a.calls).toEqual(["theme dark", "background #161D19"]);
    const b = fakeWindow("background");
    await applyThemeToWindow(
      b.win,
      getColorTheme("valeon"),
      "dark",
      "dark",
      record,
    );
    expect(b.calls).toEqual(["theme dark", "background #161D19"]);
    expect(warned).toHaveLength(2);
  });
});

describe("windowBackgroundFor", () => {
  it("is the palette's window background, or Valeon's", () => {
    expect(windowBackgroundFor(getColorTheme("valeon"), "light")).toBe(
      "#F2F8F4",
    );
    expect(windowBackgroundFor(getColorTheme("valeon"), "dark")).toBe(
      "#161D19",
    );
    const github = getColorTheme("github");
    expect(windowBackgroundFor(github, "light")).toBe(
      github.variants.light?.windowBackground,
    );
  });
});

describe("applyThemeToRoot", () => {
  const nord = getColorTheme("nord");
  const github = getColorTheme("github");

  it("sets the variant's classes, variables and background", () => {
    const root = fakeRoot();
    applyThemeToRoot(root, github, "dark");
    expect([...root.classes].sort()).toEqual(["dark", "dark-mode"]);
    expect(Object.fromEntries(root.props)).toEqual(cssVarsFor(github, "dark"));
    expect(root.style.backgroundColor).toBe(
      github.variants.dark?.windowBackground,
    );
    applyThemeToRoot(root, github, "light");
    expect([...root.classes]).toEqual([]);
    expect(Object.fromEntries(root.props)).toEqual(cssVarsFor(github, "light"));
  });

  it("clears every inline custom property, including the start-up script's, for Valeon", () => {
    const root = fakeRoot({ "--background": "1 1% 1%", "--stale": "x" });
    applyThemeToRoot(root, nord, "dark");
    expect(root.props.has("--stale")).toBe(false);
    applyThemeToRoot(root, getColorTheme("valeon"), "dark");
    expect(root.props.size).toBe(0);
    expect(root.style.backgroundColor).toBe("#161D19");
    applyThemeToRoot(root, getColorTheme("valeon"), "light");
    expect(root.style.backgroundColor).toBe("#F2F8F4");
    expect([...root.classes]).toEqual([]);
  });
});

describe("particleColour", () => {
  it("uses the theme's colour when set, else Valeon's", () => {
    expect(particleColour(" 136, 192, 208 ", true)).toBe("136, 192, 208");
    expect(particleColour("", true)).toBe("216, 185, 90");
    expect(particleColour("", false)).toBe("54, 99, 70");
    expect(particleColour("nonsense", false)).toBe("54, 99, 70");
  });
});

/** A stand-in for localStorage that records every write. */
function recordingStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  const writes: string[] = [];
  return {
    items,
    writes,
    setItem(key: string, value: string) {
      writes.push(`set ${key}`);
      items.set(key, value);
    },
    removeItem(key: string) {
      writes.push(`remove ${key}`);
      items.delete(key);
    },
  };
}

describe("theme storage", () => {
  it("setting a colour theme writes only its own key, never the mode", () => {
    for (const id of COLOR_THEME_IDS) {
      const storage = recordingStorage({ [MODE_KEY]: "dark" });
      storeColorTheme(storage, id);
      expect(storage.writes).toEqual([`set ${COLOR_THEME_KEY}`]);
      expect(storage.items.get(COLOR_THEME_KEY)).toBe(id);
      expect(storage.items.get(MODE_KEY)).toBe("dark");
    }
  });

  it("saves the start-up snapshot for a theme, and clears it for Valeon", () => {
    const storage = recordingStorage({ [MODE_KEY]: "dark" });
    storeThemeSnapshot(storage, getColorTheme("nord"));
    expect(storage.items.get(SNAPSHOT_KEY)).toBe(
      themeSnapshot(getColorTheme("nord")),
    );
    storeThemeSnapshot(storage, getColorTheme("valeon"));
    expect(storage.items.has(SNAPSHOT_KEY)).toBe(false);
    expect(storage.writes).toEqual([
      `set ${SNAPSHOT_KEY}`,
      `remove ${SNAPSHOT_KEY}`,
    ]);
    expect(storage.items.get(MODE_KEY)).toBe("dark");
  });

  it("uses the keys the start-up script reads", () => {
    expect([MODE_KEY, COLOR_THEME_KEY, SNAPSHOT_KEY]).toEqual([
      "fleetdeck:theme",
      "fleetdeck:color-theme",
      "fleetdeck:theme-snapshot",
    ]);
  });
});

describe("cycleThemeItem", () => {
  it("cycles System → Light → Dark and shows the mode", () => {
    for (const id of ["valeon", "github"] as const) {
      const theme = getColorTheme(id);
      expect(cycleThemeItem("system", theme)).toEqual({
        disabled: false,
        addon: "system",
        next: "light",
      });
      expect(cycleThemeItem("light", theme).next).toBe("dark");
      expect(cycleThemeItem("dark", theme).next).toBe("system");
    }
  });

  it("is disabled with a short addon for a single-variant theme", () => {
    expect(cycleThemeItem("light", getColorTheme("nord"))).toEqual({
      disabled: true,
      addon: "dark only",
      next: "light",
    });
    expect(cycleThemeItem("dark", LIGHT_ONLY)).toEqual({
      disabled: true,
      addon: "light only",
      next: "dark",
    });
    // Short enough to leave the "Cycle Theme" label room in the w-60 menu.
    for (const t of COLOR_THEMES) {
      expect(cycleThemeItem("system", t).addon.length).toBeLessThanOrEqual(10);
    }
  });
});
