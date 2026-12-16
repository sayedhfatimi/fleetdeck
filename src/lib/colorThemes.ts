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
