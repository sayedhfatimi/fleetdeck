/** A box on screen, as `Range.getClientRects()` gives it. */
type RectLike = { left: number; right: number; top: number; bottom: number };

/** The parts of a DOM `Selection` these helpers read; tests pass a fake. */
export type SelectionLike = {
  toString(): string;
  anchorNode: unknown;
  focusNode: unknown;
  rangeCount: number;
  getRangeAt(index: number): { getClientRects(): ArrayLike<RectLike> };
};

/** Whether non-blank text is selected that starts or ends inside `el`. */
export function hasSelectionWithin(
  selection: SelectionLike | null,
  el: { contains(node: never): boolean },
): boolean {
  if (!selection?.toString().trim()) return false;
  const inside = (node: unknown) => node != null && el.contains(node as never);
  return inside(selection.anchorNode) || inside(selection.focusNode);
}

/**
 * Whether the point (`clientX`, `clientY`) is on the selected text itself:
 * inside one of the selection's line boxes. A selection left in place
 * elsewhere (clicking content that can't be selected doesn't clear it)
 * doesn't count.
 */
export function pointOnSelection(
  selection: SelectionLike | null,
  x: number,
  y: number,
): boolean {
  if (!selection?.toString().trim()) return false;
  for (let i = 0; i < selection.rangeCount; i++) {
    const rects = selection.getRangeAt(i).getClientRects();
    for (let j = 0; j < rects.length; j++) {
      const r = rects[j];
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Wraps a row's or card's own right-click handler so that a right-click on
 * text of the element that is selected does nothing: the event goes on,
 * unprevented, to the app-wide menu, whose Copy copies the selection. A
 * right-click anywhere else on the element opens its own menu, whatever is
 * selected. (On macOS a right-click on selectable text selects the word
 * under it first, so it gets Copy, as intended.)
 */
export function yieldingToSelection<
  E extends {
    currentTarget: { contains(node: never): boolean };
    clientX: number;
    clientY: number;
  },
>(
  onContextMenu: (event: E) => void,
  getSelection: () => SelectionLike | null = () => window.getSelection(),
): (event: E) => void {
  return (event) => {
    const selection = getSelection();
    if (
      hasSelectionWithin(selection, event.currentTarget) &&
      pointOnSelection(selection, event.clientX, event.clientY)
    ) {
      return;
    }
    onContextMenu(event);
  };
}
