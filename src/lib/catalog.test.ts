import { describe, expect, it } from "vitest";
import catalogPageSource from "../pages/CatalogPage.tsx?raw";
import { CATALOG_TABS, catalogFilterOptions } from "./catalog";

describe("catalogFilterOptions", () => {
  it("offers all providers, then each account given", () => {
    expect(
      catalogFilterOptions([
        { id: "sandbox", label: "Sandbox (Simulated)" },
        { id: "hetzner", label: "Hetzner Cloud" },
      ]),
    ).toEqual([
      { value: "", label: "All providers" },
      { value: "sandbox", label: "Sandbox (Simulated)" },
      { value: "hetzner", label: "Hetzner Cloud" },
    ]);
  });
});

describe("Catalog page", () => {
  it("has one tab per section", () => {
    expect(CATALOG_TABS.map((t) => t.id)).toEqual(["types", "capabilities"]);
  });

  it("uses no native <option> elements", () => {
    expect(catalogPageSource).not.toMatch(/<option\b/);
    expect(catalogPageSource).not.toMatch(/<select\b/);
  });
});
