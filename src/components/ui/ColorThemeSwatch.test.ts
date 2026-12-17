// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COLOR_THEMES, contrastRatio } from "@/lib/colorThemes";

/**
 * The colour-theme picker draws each theme's swatch dots with a ring. On dark
 * surfaces the ring must show, so a dot as dark as the surface (Valeon's
 * forest green on Valeon dark) still has an outline. Reads the files from
 * disk because Vitest stubs CSS imports.
 */

const read = (file: string) =>
  readFileSync(path.resolve(process.cwd(), file), "utf8");

const SWATCH = read("src/components/ui/ColorThemeSwatch.tsx");
const DOT_CLASSES =
  SWATCH.match(/"([^"]*rounded-full[^"]*)"/)?.[1]?.split(/\s+/) ?? [];

/** Valeon dark's base tokens, from the stylesheet's `.dark` block. */
function valeonDark(): Record<string, string> {
  const css = read("src/styles/uui-theme.css");
  const start = css.search(/\.dark,\s*\.dark-mode\s*\{/);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  const decls: Record<string, string> = {};
  for (const m of body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
    decls[m[1] as string] = (m[2] as string).trim();
  }
  return decls;
}

/** Ring contrast on a surface needed for the ring to read as an outline. */
const DARK_RING_BAR = 2;

/** Where the picker draws a swatch: the list, its focused row, the trigger. */
const SURFACES = ["popover", "sidebar-accent", "card", "background"] as const;

describe("colour-theme swatch ring", () => {
  it("keeps the light-mode ring as it was", () => {
    expect(DOT_CLASSES).toContain("ring-1");
    expect(DOT_CLASSES).toContain("ring-border");
  });

  const alpha = Number(
    DOT_CLASSES.find((c) => /^dark:ring-foreground\/\d+$/.test(c))?.split(
      "/",
    )[1] ?? Number.NaN,
  );

  it("uses a translucent text-colour ring in dark variants", () => {
    expect(alpha).toBeGreaterThan(0);
    expect(alpha).toBeLessThanOrEqual(100);
  });

  const darkVariants = [
    { name: "Valeon dark", p: valeonDark() },
    ...COLOR_THEMES.flatMap((t) =>
      t.variants.dark
        ? [
            {
              name: `${t.name} dark`,
              p: t.variants.dark as Record<string, string>,
            },
          ]
        : [],
    ),
  ];

  it.each(darkVariants)(
    "$name: the ring stands out from every picker surface (2:1)",
    ({ p }) => {
      for (const surface of SURFACES) {
        const ring = `${p.foreground} / ${alpha / 100}`;
        expect(
          contrastRatio(ring, p[surface] ?? ""),
          `ring on ${surface}`,
        ).toBeGreaterThanOrEqual(DARK_RING_BAR);
      }
    },
  );
});
