/** The parts of a DOM `Selection` `hasSelectionWithin` reads; tests pass a fake. */
export type SelectionLike = {
  toString(): string;
  anchorNode: unknown;
  focusNode: unknown;
};

/**
 * Whether non-blank text is selected that starts or ends inside `el`. A card
 * with its own right-click menu uses it to let the app-wide menu (with Copy)
 * open instead while the user has text of the card selected.
 */
export function hasSelectionWithin(
  selection: SelectionLike | null,
  el: { contains(node: never): boolean },
): boolean {
  if (!selection?.toString().trim()) return false;
  const inside = (node: unknown) => node != null && el.contains(node as never);
  return inside(selection.anchorNode) || inside(selection.focusNode);
}

/**
 * Wraps a row's or card's own right-click handler so that, with text of the
 * element selected, it does nothing: the event goes on, unprevented, to the
 * app-wide menu, whose Copy copies the selection.
 */
export function yieldingToSelection<
  E extends { currentTarget: { contains(node: never): boolean } },
>(
  onContextMenu: (event: E) => void,
  getSelection: () => SelectionLike | null = () => window.getSelection(),
): (event: E) => void {
  return (event) => {
    if (hasSelectionWithin(getSelection(), event.currentTarget)) return;
    onContextMenu(event);
  };
}
