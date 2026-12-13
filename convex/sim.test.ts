/// <reference types="vite/client" />

import { register as registerFleet } from "@sayedhfatimi/convex-fleet/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

describe("Sandbox simulated Hetzner provider", () => {
  it("serves catalog, provisions servers, snapshots, powers off, and seeds unmanaged servers", async () => {
    const t = convexTest(schema, modules);
    registerFleet(t, "fleet");

    const typesRes = await t.mutation(internal.sim.hetzner.handleRequest, {
      method: "GET",
      path: ["server_types"],
      query: {},
      body: {},
    });
    expect(typesRes.status).toBe(200);
    expect(
      (typesRes.body as { server_types: unknown[] }).server_types.length,
    ).toBeGreaterThanOrEqual(5);

    const createRes = await t.mutation(internal.sim.hetzner.handleRequest, {
      method: "POST",
      path: ["servers"],
      query: {},
      body: {
        name: "sandbox-web-1",
        location: "fsn1",
        server_type: "cx22",
        labels: { "convex-fleet/fleet": "fd123456" },
      },
    });
    expect(createRes.status).toBe(201);
    const createdId = (createRes.body as { server: { id: number } }).server.id;

    const snapRes = await t.mutation(internal.sim.hetzner.handleRequest, {
      method: "POST",
      path: ["servers", String(createdId), "actions", "create_image"],
      query: {},
      body: { description: "web-1-snap" },
    });
    expect(snapRes.status).toBe(201);

    const seeded = await t.mutation(api.sim.hetzner.seedUnmanagedServer, {
      name: "legacy-box",
    });
    expect(seeded.name).toBe("legacy-box");

    const deleted = await t.mutation(api.sim.hetzner.simulateExternalDelete, {
      simId: seeded.simId,
    });
    expect(deleted).toBe(true);
  });
});
