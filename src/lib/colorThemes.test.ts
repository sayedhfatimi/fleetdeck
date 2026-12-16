import { describe, expect, it } from "vitest";
import {
  COLOR_THEME_IDS,
  COLOR_THEMES,
  DEFAULT_COLOR_THEME,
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
