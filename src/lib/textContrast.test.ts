import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COLOR_THEMES, getColorTheme, type ThemeVariant } from "./colorThemes";
import { declsFor, pairKey, pairRatio, TEXT_PAIRS } from "./contrastInventory";
import FLOORS from "./contrastInventory.floors-54d4dd9.json";

/**
 * Every text pair in the inventory meets WCAG AA for normal text (4.5:1) in
 * every variant of the nine colour themes. A pair Valeon itself fails at the
 * same place is exempt in that variant (the table records Valeon's ratio),
 * and must then not fall below its value at 54d4dd9.
 */

const CSS = readFileSync(
  path.resolve(process.cwd(), "src/styles/uui-theme.css"),
  "utf8",
);
const VALEON = getColorTheme("valeon");
const VARIANTS: ThemeVariant[] = ["light", "dark"];
const floors = FLOORS as Record<string, Record<string, number>>;

describe("text contrast inventory", () => {
  it.each(TEXT_PAIRS)(
    "$where: exemptions are exactly Valeon's failures",
    (pair) => {
      for (const variant of VARIANTS) {
        const valeon = pairRatio(declsFor(CSS, VALEON, variant), pair);
        const recorded = pair.exempt?.[variant];
        if (valeon < 4.5) {
          expect(
            recorded,
            `${variant}: Valeon ${valeon.toFixed(3)}`,
          ).toBeDefined();
          expect(valeon).toBeGreaterThanOrEqual(recorded ?? 0);
          expect(valeon).toBeLessThan((recorded ?? 0) + 0.01);
        } else {
          expect(recorded, `${variant}: Valeon passes`).toBeUndefined();
        }
      }
    },
  );

  it.each(TEXT_PAIRS)("$where: 4.5:1 in every theme variant", (pair) => {
    const failures: string[] = [];
    for (const theme of COLOR_THEMES) {
      if (theme.id === "valeon") continue;
      for (const variant of VARIANTS) {
        if (!theme.variants[variant]) continue;
        const ratio = pairRatio(declsFor(CSS, theme, variant), pair);
        const floor =
          pair.exempt?.[variant] === undefined
            ? 4.5
            : Math.min(
                4.5,
                floors[pairKey(pair)]?.[`${theme.id} ${variant}`] ?? 0,
              );
        if (ratio < floor) {
          failures.push(
            `${theme.id} ${variant}: ${ratio.toFixed(2)} < ${floor}`,
          );
        }
      }
    }
    expect(failures).toEqual([]);
  });
});
