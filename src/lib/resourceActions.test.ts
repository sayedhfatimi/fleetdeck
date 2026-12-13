import type { ResourceInfo, ResourceStatus } from "@sayedhfatimi/convex-fleet";
import { describe, expect, it } from "vitest";
import { availableActions, isGone, visibleInRegister } from "./resourceActions";

type Input = Pick<ResourceInfo, "status" | "ip" | "protected" | "observed">;

function make(status: ResourceStatus, extra: Partial<Input> = {}): Input {
  return {
    status,
    ip: undefined,
    protected: false,
    observed: undefined,
    ...extra,
  } as Input;
}

const sorted = (s: ReadonlySet<string>) => [...s].sort();

describe("availableActions", () => {
  it.each(["deleting", "deleted"] as const)(
    "offers nothing for %s",
    (status) => {
      expect(availableActions(make(status)).size).toBe(0);
    },
  );

  it("a destroyed server with a leftover ip offers nothing", () => {
    const r = make("deleted", { ip: "178.104.208.32", protected: false });
    expect(availableActions(r).size).toBe(0);
  });

  it.each(["requested", "creating", "unknown", "failed"] as const)(
    "%s offers only protect and delete",
    (status) => {
      expect(sorted(availableActions(make(status, { ip: "1.2.3.4" })))).toEqual(
        ["delete", "protect-toggle"],
      );
    },
  );

  it("a server the provider no longer lists offers only protect and delete", () => {
    const r = make("created", {
      ip: "1.2.3.4",
      observed: { state: "running", at: 0, missing: true },
    });
    expect(sorted(availableActions(r))).toEqual(["delete", "protect-toggle"]);
  });

  it.each(["created", "booted"] as const)(
    "%s running server with an ip",
    (status) => {
      const r = make(status, {
        ip: "1.2.3.4",
        observed: { state: "running", at: 0 },
      });
      expect(sorted(availableActions(r))).toEqual(
        [
          "copy-ip",
          "copy-ssh",
          "delete",
          "open-ssh",
          "power-off",
          "probe-ssh",
          "protect-toggle",
          "reboot",
          "snapshot",
        ].sort(),
      );
    },
  );

  it("a running server without an ip has no ip actions", () => {
    const a = availableActions(make("created"));
    expect(a.has("copy-ip")).toBe(false);
    expect(a.has("open-ssh")).toBe(false);
    expect(a.has("reboot")).toBe(true);
  });

  it("a running server that is powered off offers power-on, not reboot", () => {
    const a = availableActions(
      make("created", { observed: { state: "off", at: 0 } }),
    );
    expect(a.has("power-on")).toBe(true);
    expect(a.has("power-off")).toBe(false);
    expect(a.has("reboot")).toBe(false);
  });

  it("keeps delete when protected", () => {
    expect(
      availableActions(make("created", { protected: true })).has("delete"),
    ).toBe(true);
  });
});

describe("isGone", () => {
  it("is true for deleting and deleted only", () => {
    expect(isGone("deleting")).toBe(true);
    expect(isGone("deleted")).toBe(true);
    expect(isGone("created")).toBe(false);
    expect(isGone("failed")).toBe(false);
  });
});

describe("visibleInRegister", () => {
  it("hides destroyed rows unless asked", () => {
    const rows = [
      { status: "created" as const },
      { status: "deleted" as const },
    ];
    expect(visibleInRegister(rows, false)).toHaveLength(1);
    expect(visibleInRegister(rows, true)).toHaveLength(2);
  });

  it("keeps deleting rows either way", () => {
    const rows = [{ status: "deleting" as const }];
    expect(visibleInRegister(rows, false)).toHaveLength(1);
    expect(visibleInRegister(rows, true)).toHaveLength(1);
  });
});
