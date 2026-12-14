import { describe, expect, it } from "vitest";
import { catalogArgsFor, launchAccountChosen } from "./launch";

describe("launchAccountChosen", () => {
  it("needs an account for a direct launch, not for a region launch", () => {
    expect(launchAccountChosen({ mode: "direct", account: "" })).toBe(false);
    expect(launchAccountChosen({ mode: "direct", account: "aws" })).toBe(true);
    expect(launchAccountChosen({ mode: "region", account: "" })).toBe(true);
  });
});

describe("catalogArgsFor", () => {
  it("skips the catalog read until an account is chosen", () => {
    expect(catalogArgsFor("")).toBe("skip");
    expect(catalogArgsFor("aws")).toEqual({ account: "aws" });
  });
});
