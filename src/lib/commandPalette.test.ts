import { describe, expect, it } from "vitest";
import { COLOR_THEMES } from "./colorThemes";
import {
  colorThemeCommands,
  commandForEnter,
  filterCommands,
  modeCommands,
} from "./commandPalette";

type Cmd = {
  id: string;
  label: string;
  group: string;
  hint?: string;
  note?: string;
  disabled?: boolean;
};

const NOTE = "Nord has only a dark variant";
/** The palette's theme commands as they stand with Nord selected. */
const NORD_COMMANDS: Cmd[] = [
  {
    id: "nav-settings",
    label: "Go to Settings",
    group: "Navigation",
    hint: "Keyring, Theme, Sandbox",
  },
  {
    id: "theme-system",
    label: "Theme: Follow OS System",
    group: "Theme",
    note: NOTE,
    disabled: true,
  },
  {
    id: "theme-light",
    label: "Theme: Light Mode",
    group: "Theme",
    note: NOTE,
    disabled: true,
  },
  {
    id: "theme-dark",
    label: "Theme: Dark Mode",
    group: "Theme",
    note: NOTE,
    disabled: true,
  },
  ...colorThemeCommands("nord").map((c) => ({ ...c, group: "Theme" })),
];

describe("commandForEnter", () => {
  it("runs the first visible command", () => {
    expect(
      commandForEnter<{ id: string; disabled?: boolean }>([
        { id: "a" },
        { id: "b" },
      ])?.id,
    ).toBe("a");
  });

  it("does nothing when the first visible command is disabled", () => {
    expect(
      commandForEnter<{ id: string; disabled?: boolean }>([
        { id: "a", disabled: true },
        { id: "b" },
      ]),
    ).toBeUndefined();
    expect(commandForEnter([])).toBeUndefined();
  });

  it("never runs another theme when a disabled mode command is on top", () => {
    const filtered = filterCommands(NORD_COMMANDS, "dark");
    expect(filtered[0]?.id).toBe("theme-dark");
    expect(commandForEnter(filtered)).toBeUndefined();
  });
});

describe("filterCommands", () => {
  it("matches label, group and hint", () => {
    expect(filterCommands(NORD_COMMANDS, "keyring").map((c) => c.id)).toEqual([
      "nav-settings",
    ]);
    expect(filterCommands(NORD_COMMANDS, "  ").length).toBe(
      NORD_COMMANDS.length,
    );
    expect(filterCommands(NORD_COMMANDS, "current").map((c) => c.id)).toEqual([
      "color-theme-nord",
    ]);
  });

  it("leaves the single-variant note out of the search text", () => {
    expect(filterCommands(NORD_COMMANDS, "variant")).toEqual([]);
    expect(filterCommands(NORD_COMMANDS, "dark").map((c) => c.id)).toEqual([
      "theme-dark",
      "color-theme-one-dark-pro",
    ]);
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

describe("modeCommands", () => {
  it("offers the three modes, runnable, when the theme has both variants", () => {
    expect(modeCommands(null)).toEqual([
      {
        id: "theme-system",
        label: "Theme: Follow OS System",
        mode: "system",
        disabled: false,
      },
      {
        id: "theme-light",
        label: "Theme: Light Mode",
        mode: "light",
        disabled: false,
      },
      {
        id: "theme-dark",
        label: "Theme: Dark Mode",
        mode: "dark",
        disabled: false,
      },
    ]);
  });

  it("disables them and carries the note as a note, not a searchable hint", () => {
    for (const command of modeCommands(NOTE)) {
      expect(command.disabled).toBe(true);
      expect(command.note).toBe(NOTE);
      expect("hint" in command).toBe(false);
    }
    expect(
      filterCommands(
        modeCommands(NOTE).map((c) => ({ ...c, group: "Theme" })),
        "variant",
      ),
    ).toEqual([]);
  });
});
