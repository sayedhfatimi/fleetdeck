import { describe, expect, it, vi } from "vitest";
import { hasSelectionWithin, yieldingToSelection } from "./selection";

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

describe("yieldingToSelection", () => {
  const event = { currentTarget: card };

  it("opens the row's own menu when no text of the row is selected", () => {
    const open = vi.fn();
    yieldingToSelection(open, () => sel("text", outside))(event);
    yieldingToSelection(open, () => null)(event);
    expect(open).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenCalledWith(event);
  });

  it("leaves the right-click to the app-wide menu with text of the row selected", () => {
    const open = vi.fn();
    yieldingToSelection(open, () => sel("100.64.0.1", inside))(event);
    expect(open).not.toHaveBeenCalled();
  });
});
