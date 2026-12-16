import { describe, expect, it } from "vitest";
import { COLOR_THEMES } from "./colorThemes";
import { colorThemeCommands, firstRunnable } from "./commandPalette";

describe("firstRunnable", () => {
  it("returns the first command that isn't disabled", () => {
    expect(
      firstRunnable([
        { id: "a", disabled: true },
        { id: "b" },
        { id: "c", disabled: false },
      ])?.id,
    ).toBe("b");
    expect(firstRunnable([{ id: "a", disabled: true }])).toBeUndefined();
    expect(firstRunnable([])).toBeUndefined();
  });
});

describe("colorThemeCommands", () => {
  it("lists every colour theme as an action, marking the current one", () => {
    const commands = colorThemeCommands("nord");
    expect(commands.map((c) => c.label)).toEqual(
      COLOR_THEMES.map((t) => `Colour theme: ${t.name}`),
    );
    expect(commands.map((c) => c.themeId)).toEqual(
      COLOR_THEMES.map((t) => t.id),
    );
    expect(commands.find((c) => c.themeId === "nord")?.hint).toBe("Current");
    expect(commands.filter((c) => c.hint)).toHaveLength(1);
    expect(new Set(commands.map((c) => c.id)).size).toBe(commands.length);
  });
});
