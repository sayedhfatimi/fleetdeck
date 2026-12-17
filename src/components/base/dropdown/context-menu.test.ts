import { createRef, type ReactElement, type ReactPortal } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { ContextMenuOverlay } from "./context-menu";

/**
 * The menu's anchor is a `position: fixed` box at the cursor; rendered
 * inside a transformed ancestor, `fixed` would be relative to that ancestor
 * rather than the viewport. This checks only that ContextMenuOverlay renders
 * the anchor through a portal into document.body, at the cursor point it is
 * given. Where the popover then appears on screen was checked by hand in
 * Chromium and WebKitGTK, not here.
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
