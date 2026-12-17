import { describe, expect, it } from "vitest";
import { hasSelectionWithin } from "./selection";

const inside = { id: "inside" };
const outside = { id: "outside" };
const card = { contains: (n: unknown) => n === inside };

const sel = (text: string, anchorNode: unknown, focusNode = anchorNode) => ({
  toString: () => text,
  anchorNode,
  focusNode,
});

describe("hasSelectionWithin", () => {
  it("is true for selected text inside the element", () => {
    expect(hasSelectionWithin(sel("100.64.0.1", inside), card)).toBe(true);
  });

  it("is true when the selection starts or ends inside it", () => {
    expect(hasSelectionWithin(sel("a b", inside, outside), card)).toBe(true);
    expect(hasSelectionWithin(sel("a b", outside, inside), card)).toBe(true);
  });

  it("is false for no selection, a blank one, or one elsewhere", () => {
    expect(hasSelectionWithin(null, card)).toBe(false);
    expect(hasSelectionWithin(sel("", inside), card)).toBe(false);
    expect(hasSelectionWithin(sel("  \n", inside), card)).toBe(false);
    expect(hasSelectionWithin(sel("text", outside), card)).toBe(false);
    expect(hasSelectionWithin(sel("text", null), card)).toBe(false);
  });
});
