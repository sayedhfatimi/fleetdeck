import { createRef, type ReactElement, type ReactPortal } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { ContextMenuOverlay } from "./context-menu";

/**
 * The menu's anchor is a `position: fixed` box at the cursor. Inside an
 * ancestor with a transform (the pages' `fd-page-in` animation keeps
 * `translate3d(0,0,0)` with fill-mode both), `fixed` is relative to that
 * ancestor, so the menu opened away from the cursor (measured: 256 px right
 * and 47 px down on a server row). Rendering the anchor into document.body
 * keeps it relative to the viewport.
 */

const PORTAL = Symbol.for("react.portal");
const g = globalThis as { document?: unknown };
const hadDocument = "document" in g;
const original = g.document;

afterEach(() => {
  if (hadDocument) g.document = original;
  else delete g.document;
});

function render() {
  const body = { nodeType: 1, tagName: "BODY" };
  g.document = { body };
  const tree = ContextMenuOverlay({
    isOpen: true,
    onOpenChange: () => {},
    point: { x: 40, y: 50 },
    anchorRef: createRef<HTMLDivElement>(),
    children: "menu",
  }) as ReactElement<{ children: unknown[] }>;
  return { body, children: tree.props.children };
}

describe("ContextMenuOverlay", () => {
  it("renders the cursor anchor into document.body", () => {
    const { body, children } = render();
    const portal = children.find(
      (c) => (c as { $$typeof?: symbol })?.$$typeof === PORTAL,
    ) as (ReactPortal & { containerInfo: unknown }) | undefined;
    expect(portal, "a portal").toBeDefined();
    expect(portal?.containerInfo).toBe(body);
    const anchor = portal?.children as ReactElement<{
      className: string;
      style: { left: number; top: number };
    }>;
    expect(anchor.props.className).toContain("fixed");
    expect(anchor.props.style).toEqual({ left: 40, top: 50 });
  });
});
