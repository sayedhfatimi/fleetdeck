import { describe, expect, it, vi } from "vitest";
import {
  hasSelectionWithin,
  pointOnSelection,
  yieldingToSelection,
} from "./selection";

const inside = { id: "inside" };
const outside = { id: "outside" };
const card = { contains: (n: unknown) => n === inside };

type Rect = { left: number; right: number; top: number; bottom: number };

/** The selected IP's text box on screen, in the tests below. */
const IP_BOX: Rect = { left: 100, right: 180, top: 40, bottom: 56 };

const sel = (
  text: string,
  anchorNode: unknown,
  focusNode = anchorNode,
  rects: Rect[] = text.trim() ? [IP_BOX] : [],
) => ({
  toString: () => text,
  anchorNode,
  focusNode,
  rangeCount: rects.length ? 1 : 0,
  getRangeAt: () => ({ getClientRects: () => rects }),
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

describe("pointOnSelection", () => {
  it("is true for a point on the selected text, edges included", () => {
    const s = sel("100.64.0.1", inside);
    expect(pointOnSelection(s, 140, 48)).toBe(true);
    expect(pointOnSelection(s, 100, 40)).toBe(true);
    expect(pointOnSelection(s, 180, 56)).toBe(true);
  });

  it("checks every line of a selection that wraps", () => {
    const s = sel("a long\nvalue", inside, inside, [
      IP_BOX,
      { left: 20, right: 60, top: 56, bottom: 72 },
    ]);
    expect(pointOnSelection(s, 30, 64)).toBe(true);
    expect(pointOnSelection(s, 90, 64)).toBe(false);
  });

  it("is false for a point elsewhere, or with nothing selected", () => {
    expect(pointOnSelection(sel("100.64.0.1", inside), 20, 48)).toBe(false);
    expect(pointOnSelection(sel("100.64.0.1", inside), 140, 90)).toBe(false);
    expect(pointOnSelection(sel("", inside), 140, 48)).toBe(false);
    expect(pointOnSelection(null, 140, 48)).toBe(false);
  });
});

describe("yieldingToSelection", () => {
  const onText = { currentTarget: card, clientX: 140, clientY: 48 };
  const offText = { currentTarget: card, clientX: 20, clientY: 90 };

  it("opens the row's own menu when no text of the row is selected", () => {
    const open = vi.fn();
    yieldingToSelection(open, () => sel("text", outside))(onText);
    yieldingToSelection(open, () => null)(onText);
    expect(open).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenCalledWith(onText);
  });

  it("leaves a right-click on the selected text to the app-wide menu", () => {
    const open = vi.fn();
    yieldingToSelection(open, () => sel("100.64.0.1", inside))(onText);
    expect(open).not.toHaveBeenCalled();
  });

  it("opens the row's own menu for a right-click elsewhere on the row, though its text is still selected", () => {
    const open = vi.fn();
    yieldingToSelection(open, () => sel("100.64.0.1", inside))(offText);
    expect(open).toHaveBeenCalledWith(offText);
  });
});
