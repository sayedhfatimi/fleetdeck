import { COLOR_THEMES, type ColorThemeId, type ThemeMode } from "./colorThemes";

/**
 * The command Enter runs: the first visible one, or none when that one is
 * disabled (Enter never skips ahead to a command further down the list).
 */
export function commandForEnter<T extends { disabled?: boolean }>(
  visible: readonly T[],
): T | undefined {
  const first = visible[0];
  return first && !first.disabled ? first : undefined;
}

/**
 * Commands matching the query by label, group or hint. A `note` (shown in
 * place of the hint, such as why a command is disabled) is not searched.
 */
export function filterCommands<
  T extends { label: string; group: string; hint?: string },
>(commands: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...commands];
  return commands.filter(
    (c) =>
      c.label.toLowerCase().includes(q) ||
      c.group.toLowerCase().includes(q) ||
      (c.hint?.toLowerCase().includes(q) ?? false),
  );
}

/** One palette action per colour theme ("Colour theme: Nord", …). */
export function colorThemeCommands(current: ColorThemeId): {
  id: string;
  label: string;
  themeId: ColorThemeId;
  hint?: string;
}[] {
  return COLOR_THEMES.map((theme) => ({
    id: `color-theme-${theme.id}`,
    label: `Colour theme: ${theme.name}`,
    themeId: theme.id,
    hint: theme.id === current ? "Current" : undefined,
  }));
}

/**
 * The palette's three mode commands. Under a single-variant theme they are
 * disabled and carry the note as `note`: shown in place of the hint, never
 * searched, so typing "dark" can't match them through it.
 */
export function modeCommands(note: string | null): {
  id: string;
  label: string;
  mode: ThemeMode;
  note?: string;
  disabled: boolean;
}[] {
  return (
    [
      ["system", "Theme: Follow OS System"],
      ["light", "Theme: Light Mode"],
      ["dark", "Theme: Dark Mode"],
    ] as const
  ).map(([mode, label]) => ({
    id: `theme-${mode}`,
    label,
    mode,
    ...(note === null ? {} : { note }),
    disabled: note !== null,
  }));
}
