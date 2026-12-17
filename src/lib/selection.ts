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
