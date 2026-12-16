import { COLOR_THEME_IDS } from "@convex/constants";

/**
 * Colour themes: popular editor palettes mapped onto the base colour
 * variables `src/styles/uui-theme.css` reads. Valeon is the default and has
 * no palette: selecting it means "the stylesheet as is".
 */

export { COLOR_THEME_IDS };

export type ColorThemeId = (typeof COLOR_THEME_IDS)[number];

export const DEFAULT_COLOR_THEME: ColorThemeId = "valeon";

export type ThemeVariant = "light" | "dark";

/**
 * Every base colour variable a palette sets, without the leading `--`.
 * `src/lib/themeCss.test.ts` checks this list against the variables the
 * stylesheet declares, so a new CSS variable without a palette entry fails.
 */
export const THEME_TOKENS = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "destructive-foreground",
  "border",
  "input",
  "ring",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
  "sidebar",
  "sidebar-foreground",
  "sidebar-accent",
  "sidebar-accent-foreground",
  "sidebar-border",
  "status-running",
  "status-pending",
  "brand-solid-hover",
  "destructive-solid-hover",
  "brand-text-hover",
  "destructive-text-hover",
  "tooltip-supporting",
  "util-brand-100",
  "util-brand-200",
] as const;

export type ThemeToken = (typeof THEME_TOKENS)[number];

/**
 * One variant of a theme. Token values are space-separated HSL triplets, as
 * the stylesheet uses them (`"145 30% 96%"`, alpha allowed as
 * `"45 62% 60% / 0.32"`).
 */
export type ThemePalette = Record<ThemeToken, string> & {
  /** Hex colour of `--background`, painted on `<html>` and the window. */
  windowBackground: string;
  /** Particle colour as `"r, g, b"`. */
  particleRgb: string;
};

export interface ColorTheme {
  id: ColorThemeId;
  name: string;
  /** Upstream project the palette was read from. */
  source: string;
  licence: string;
  /** 2–3 hex colours drawn in the dropdown. */
  swatch: readonly string[];
  variants: Partial<Record<ThemeVariant, ThemePalette>>;
}

const VALEON: ColorTheme = {
  id: "valeon",
  name: "Valeon",
  // FleetDeck's own palette (@valeon-org/ui 0.3.5), kept in the stylesheet.
  source: "src/styles/uui-theme.css",
  licence: "Apache-2.0 (part of FleetDeck)",
  // Forest, gold and cream (uui-theme.css header comment).
  swatch: ["#0B2315", "#D8B95A", "#FAF7F0"],
  variants: {},
};

/** The registry, one entry per id in `COLOR_THEME_IDS`, in that order. */
export const COLOR_THEMES: readonly ColorTheme[] = [
  VALEON,
  // Palettes, sources and licences are filled from each upstream project.
  {
    id: "dracula",
    name: "Dracula",
    source: "",
    licence: "",
    swatch: [],
    variants: {},
  },
  {
    id: "nord",
    name: "Nord",
    source: "",
    licence: "",
    swatch: [],
    variants: {},
  },
  {
    id: "gruvbox",
    name: "Gruvbox",
    source: "",
    licence: "",
    swatch: [],
    variants: {},
  },
  {
    id: "one-dark-pro",
    name: "One Dark Pro",
    source: "",
    licence: "",
    swatch: [],
    variants: {},
  },
  {
    id: "github",
    name: "GitHub",
    source: "",
    licence: "",
    swatch: [],
    variants: {},
  },
  {
    id: "solarized",
    name: "Solarized",
    source: "",
    licence: "",
    swatch: [],
    variants: {},
  },
  { id: "ayu", name: "Ayu", source: "", licence: "", swatch: [], variants: {} },
  {
    id: "catppuccin",
    name: "Catppuccin",
    source: "",
    licence: "",
    swatch: [],
    variants: {},
  },
  {
    id: "everforest",
    name: "Everforest",
    source: "",
    licence: "",
    swatch: [],
    variants: {},
  },
];

/** The user's light/dark preference (`fleetdeck:theme`). */
export type ThemeMode = "system" | "light" | "dark";

const BY_ID = new Map<ColorThemeId, ColorTheme>(
  COLOR_THEMES.map((theme) => [theme.id, theme]),
);

export function getColorTheme(id: ColorThemeId): ColorTheme {
  return BY_ID.get(id) ?? VALEON;
}

export function isColorThemeId(value: unknown): value is ColorThemeId {
  return (
    typeof value === "string" &&
    (COLOR_THEME_IDS as readonly string[]).includes(value)
  );
}

/** Reads `fleetdeck:color-theme`; anything missing or unknown is Valeon. */
export function readStoredColorTheme(raw: string | null): ColorThemeId {
  return isColorThemeId(raw) ? raw : DEFAULT_COLOR_THEME;
}

function variantsOf(theme: ColorTheme): ThemeVariant[] {
  return (["light", "dark"] as const).filter((v) => theme.variants[v]);
}

/** True when the theme ships exactly one variant (never Valeon). */
export function isSingleVariant(theme: ColorTheme): boolean {
  return variantsOf(theme).length === 1;
}

/**
 * The variant to show. Themes with both variants (and Valeon) follow the
 * mode, System following the OS; a single-variant theme always shows its
 * one variant. The stored mode is never changed.
 */
export function resolveVariant(
  theme: ColorTheme,
  mode: ThemeMode,
  prefersDark: boolean,
): ThemeVariant {
  const variants = variantsOf(theme);
  if (variants.length === 1 && variants[0]) return variants[0];
  if (mode === "dark") return "dark";
  if (mode === "light") return "light";
  return prefersDark ? "dark" : "light";
}

/** Copy shown beside the disabled mode controls, or null. */
export function onlyVariantNote(theme: ColorTheme): string | null {
  const variants = variantsOf(theme);
  if (variants.length !== 1) return null;
  return `${theme.name} has only a ${variants[0]} variant`;
}

/** What to pass to `setWindowTheme` for the native window. */
export function windowThemeFor(theme: ColorTheme, mode: ThemeMode): ThemeMode {
  const variants = variantsOf(theme);
  return variants.length === 1 && variants[0] ? variants[0] : mode;
}

/** Inline custom properties for a variant; `{}` for Valeon. */
export function cssVarsFor(
  theme: ColorTheme,
  variant: ThemeVariant,
): Record<string, string> {
  const palette = theme.variants[variant];
  if (!palette) return {};
  const vars: Record<string, string> = {};
  for (const token of THEME_TOKENS) vars[`--${token}`] = palette[token];
  vars["--particle-rgb"] = palette.particleRgb;
  return vars;
}

/** Shape of `fleetdeck:theme-snapshot`, read by the `index.html` script. */
export interface ThemeSnapshot {
  id: ColorThemeId;
  variants: Partial<
    Record<ThemeVariant, { background: string; vars: Record<string, string> }>
  >;
}

/**
 * JSON the start-up script applies before first paint, holding every
 * variant so the script can resolve the variant itself; null for Valeon.
 */
export function themeSnapshot(theme: ColorTheme): string | null {
  const variants = variantsOf(theme);
  if (variants.length === 0) return null;
  const snapshot: ThemeSnapshot = { id: theme.id, variants: {} };
  for (const variant of variants) {
    const palette = theme.variants[variant];
    if (!palette) continue;
    snapshot.variants[variant] = {
      background: palette.windowBackground,
      vars: cssVarsFor(theme, variant),
    };
  }
  return JSON.stringify(snapshot);
}

// --- Colour maths (WCAG 2.x) ---

type Rgb = [number, number, number];

interface Parsed {
  rgb: Rgb;
  alpha: number;
}

function parseHsl(value: string): Parsed {
  const match = value
    .trim()
    .match(/^(-?[\d.]+)\s+([\d.]+)%\s+([\d.]+)%(?:\s*\/\s*([\d.]+))?$/);
  if (!match) throw new Error(`Not an HSL triplet: "${value}"`);
  const h = (((Number(match[1]) % 360) + 360) % 360) / 360;
  const s = Number(match[2]) / 100;
  const l = Number(match[3]) / 100;
  const alpha = match[4] === undefined ? 1 : Number(match[4]);
  const k = (n: number) => (n + h * 12) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) =>
    l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { rgb: [f(0) * 255, f(8) * 255, f(4) * 255], alpha };
}

/** True for a well-formed `"h s% l%"` (optionally `/ alpha`) value. */
export function isHslTriplet(value: string): boolean {
  try {
    parseHsl(value);
    return true;
  } catch {
    return false;
  }
}

/** HSL triplet → rounded 0–255 RGB (alpha ignored). */
export function hslToRgb(value: string): Rgb {
  const { rgb } = parseHsl(value);
  return [Math.round(rgb[0]), Math.round(rgb[1]), Math.round(rgb[2])];
}

/** HSL triplet → `#RRGGBB` (alpha ignored). */
export function hslToHex(value: string): string {
  return `#${hslToRgb(value)
    .map((c) => c.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

/** `#RRGGBB` → HSL triplet with one decimal, precise enough to round-trip. */
export function hexToHsl(hex: string): string {
  const m = hex.match(/^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
  if (!m) throw new Error(`Not a hex colour: "${hex}"`);
  const [r, g, b] = [m[1], m[2], m[3]].map(
    (c) => Number.parseInt(c ?? "0", 16) / 255,
  ) as Rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const round = (n: number) => Math.round(n * 10) / 10;
  return `${round(h)} ${round(s * 100)}% ${round(l * 100)}%`;
}

function composite(top: Parsed, under: Rgb): Rgb {
  return top.rgb.map(
    (c, i) => c * top.alpha + (under[i] ?? 0) * (1 - top.alpha),
  ) as Rgb;
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * WCAG contrast ratio of `fg` on `bg` (HSL triplets). A translucent `bg` is
 * composited over `base` (the variant's `--background`) first, then a
 * translucent `fg` over the result.
 */
export function contrastRatio(fg: string, bg: string, base = bg): number {
  const baseParsed = parseHsl(base);
  const bgRgb = composite(parseHsl(bg), baseParsed.rgb);
  const fgRgb = composite(parseHsl(fg), bgRgb);
  const a = luminance(fgRgb);
  const b = luminance(bgRgb);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
