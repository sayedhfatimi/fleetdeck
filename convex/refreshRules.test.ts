/// <reference types="vite/client" />

import type { ResourceStatus } from "@sayedhfatimi/convex-fleet";
import { register as registerFleet } from "@sayedhfatimi/convex-fleet/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import { refreshRefusal } from "./refreshRules";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

const row = (status: ResourceStatus, providerId?: string, fleetId = "fd1") => ({
  status,
  fleetId,
  ...(providerId ? { providerId } : {}),
});

describe("refreshRefusal", () => {
  it.each([
    ["unknown", undefined],
    ["booted", undefined],
    ["booted", "42"],
    ["created", "42"],
  ] as const)("reads a %s row (provider id %s)", (status, providerId) => {
    expect(refreshRefusal(row(status, providerId), "fd1")).toBeNull();
  });

  it.each([
    ["requested", "it is still being created"],
    ["creating", "it is still being created"],
    ["deleting", "it is being deleted"],
    ["deleted", "it was deleted"],
    ["failed", "it failed, so there is nothing at the provider to read"],
  ] as const)("reads nothing for a %s row", (status, reason) => {
    expect(refreshRefusal(row(status, "42"), "fd1")).toBe(reason);
  });

  it("reads nothing for a created row with no provider id", () => {
    expect(refreshRefusal(row("created"), "fd1")).toBe(
      "the provider hasn't given it an id yet",
    );
  });

  it("reads nothing for another fleet's row", () => {
    expect(refreshRefusal(row("created", "42", "other"), "fd1")).toBe(
      "it belongs to another fleet",
    );
  });
});

describe("servers.refreshResource", () => {
  async function backend() {
    const t = convexTest(schema, modules);
    registerFleet(t, "fleet");
    await t.mutation(api.settings.ensureInitialized, {});
    await t.mutation(api.settings.updateDeckSettings, { sandboxMode: true });
    return t;
  }

  it("says why a server still being created isn't refreshed", async () => {
    const t = await backend();
    const id = await t.mutation(api.servers.createServer, {
      name: "web-1",
      mode: "direct",
      account: "sandbox",
      location: "fsn1",
      serverType: "cx22",
      imageBase: "ubuntu-24.04",
    });
    const result = await t.mutation(api.servers.refreshResource, { id });
    expect(result).toEqual({
      queued: false,
      reason: "it is still being created",
    });
  });

  it("says so for an id FleetDeck doesn't hold", async () => {
    const t = await backend();
    const result = await t.mutation(api.servers.refreshResource, {
      id: "nope",
    });
    expect(result).toEqual({
      queued: false,
      reason: "FleetDeck has no such resource",
    });
  });
});
