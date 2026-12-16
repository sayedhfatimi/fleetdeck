import { COLOR_THEMES, type ColorThemeId } from "./colorThemes";

/** The command Enter runs: the first match that isn't disabled. */
export function firstRunnable<T extends { disabled?: boolean }>(
  commands: readonly T[],
): T | undefined {
  return commands.find((command) => !command.disabled);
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
