import type { ColorTheme } from "@/lib/colorThemes";

/**
 * A theme's 2–3 signature colours as overlapping dots. Drawn from the
 * registry's fixed hex values, not CSS variables, so every option shows its
 * own colours whichever theme is active. In dark variants the ring is the
 * text colour at 40%, so a dot as dark as the surface (Valeon's forest green)
 * still shows its outline.
 */
export function ColorThemeSwatch({ theme }: { theme: ColorTheme }) {
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center -space-x-1">
      {theme.swatch.map((hex) => (
        <span
          key={hex}
          className="size-3.5 rounded-full ring-1 ring-border dark:ring-foreground/40"
          style={{ backgroundColor: hex }}
        />
      ))}
    </span>
  );
}
