/// <reference types="vite/client" />

import { register as registerFleet } from "@sayedhfatimi/convex-fleet/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

function setupTestBackend() {
  const t = convexTest(schema, modules);
  registerFleet(t, "fleet");
  return t;
}

describe("FleetDeck Convex backend", () => {
  it("initializes valid fleetId, 6 providers, and default boot templates", async () => {
    const t = setupTestBackend();
    const settings = await t.mutation(api.settings.ensureInitialized, {});
    expect(settings).not.toBeNull();
    expect(settings?.fleetId).toMatch(/^[a-z0-9]{1,16}$/);
    expect(settings?.sweepDryRun).toBe(true);
    expect(settings?.closeToTray).toBe(true);
    expect(settings?.theme).toBe("system");

    const bundle = await t.query(api.settings.getDeckSettings, {});
    expect(bundle.providers).toHaveLength(6);

    const templates = await t.query(api.infrastructure.listBootTemplates, {});
    expect(templates.length).toBeGreaterThanOrEqual(3);
  });

  it("rejects invalid fleetId format", async () => {
    const t = setupTestBackend();
    await t.mutation(api.settings.ensureInitialized, {});
    await expect(
      t.mutation(api.settings.updateDeckSettings, { fleetId: "bad-fleet-id!" }),
    ).rejects.toThrow(/1–16 lowercase alphanumeric/);
  });

  it("exposes capabilities matrix for all 6 convex-fleet providers", async () => {
    const t = setupTestBackend();
    await t.mutation(api.settings.ensureInitialized, {});
    const matrix = await t.query(api.infrastructure.getCapabilitiesMatrix, {});
    expect(matrix).toHaveLength(6);
    const hetzner = matrix.find((m) => m.id === "hetzner");
    expect(hetzner?.capabilities.power).toBe(true);
    expect(hetzner?.capabilities.prices).toBe("complete");
  });

  it("runs every initial Dashboard query cleanly before and after ensureInitialized", async () => {
    const t = setupTestBackend();
    const now = Date.now();
    const monthStart = Date.UTC(2026, 11, 1);

    // Before ensureInitialized
    await t.query(api.settings.getDeckSettings, {});
    await t.query(api.usage.getLiveBurnRate, {});
    await t.query(api.servers.listResources, { kind: "server", numItems: 50 });
    await t.query(api.reconciliation.listEvents, { limit: 10 });
    await t.query(api.infrastructure.listAccountsStatus, {});
    await t.query(api.usage.getReactiveUsage, { from: monthStart, to: now });

    // After ensureInitialized
    await t.mutation(api.settings.ensureInitialized, {});
    await t.query(api.usage.getLiveBurnRate, {});
    await t.query(api.servers.listResources, { kind: "server", numItems: 50 });
    await t.query(api.reconciliation.listEvents, { limit: 10 });
    await t.query(api.infrastructure.listAccountsStatus, {});
    await t.query(api.usage.getReactiveUsage, { from: monthStart, to: now });
  });

  it("supports full CRUD for key sets, firewalls, failover regions, and boot templates", async () => {
    const t = setupTestBackend();
    await t.mutation(api.settings.ensureInitialized, {});

    await t.mutation(api.infrastructure.saveKeySet, {
      name: "laptop-keys",
      publicKeys: ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestKey user@host"],
    });
    const keys = await t.query(api.infrastructure.listKeySets, {});
    expect(keys.some((k) => k.name === "laptop-keys")).toBe(true);

    await t.mutation(api.infrastructure.saveFirewall, {
      name: "web-ingress",
      inbound: [
        { protocol: "tcp", ports: "22", sources: ["0.0.0.0/0"] },
        { protocol: "tcp", ports: "443", sources: ["0.0.0.0/0", "::/0"] },
      ],
    });
    const firewalls = await t.query(api.infrastructure.listFirewalls, {});
    expect(firewalls.some((f) => f.name === "web-ingress")).toBe(true);

    await t.mutation(api.infrastructure.saveRegion, {
      name: "eu-core",
      candidates: [
        { account: "hetzner", location: "fsn1", serverType: "cx22" },
        { account: "hetzner", location: "nbg1", serverType: "cx22" },
      ],
    });
    const regions = await t.query(api.infrastructure.listRegions, {});
    expect(regions.some((r) => r.name === "eu-core")).toBe(true);

    // Every secondary page query executes cleanly
    await t.query(api.infrastructure.readCatalog, { account: "hetzner" });
    await t.query(api.infrastructure.getRegionAvailability, {
      region: "eu-core",
    });
    await t.query(api.adopt.listAdoptRecords, {});
    await t.query(api.reconciliation.listReconciliationRuns, {});
    await t.query(api.reconciliation.getSweepReports, { runIds: [] });
    await t.query(api.sim.hetzner.listSandboxCloudResources, {});

    // Cleanup mutations
    const regionDoc = regions.find((r) => r.name === "eu-core");
    const fwDoc = firewalls.find((f) => f.name === "web-ingress");
    const keyDoc = keys.find((k) => k.name === "laptop-keys");
    if (regionDoc) {
      await t.mutation(api.infrastructure.deleteRegion, { id: regionDoc._id });
    }
    if (fwDoc) {
      await t.mutation(api.infrastructure.deleteFirewall, { id: fwDoc._id });
    }
    if (keyDoc) {
      await t.mutation(api.infrastructure.deleteKeySet, { id: keyDoc._id });
    }

    expect(await t.query(api.infrastructure.listRegions, {})).toHaveLength(0);
    expect(await t.query(api.infrastructure.listFirewalls, {})).toHaveLength(0);
    expect(await t.query(api.infrastructure.listKeySets, {})).toHaveLength(0);
  });

  it("persists currency, FX rates, burn-rate alert threshold, and Sandbox toggle", async () => {
    const t = setupTestBackend();
    await t.mutation(api.settings.ensureInitialized, {});

    await t.mutation(api.settings.updateDeckSettings, {
      preferredCurrency: "GBP",
      showConvertedTotals: true,
      fxRatesJson: JSON.stringify({ USD: 1, EUR: 1.09, GBP: 1.28 }),
      burnRateAlertHourly: 1.5,
      sandboxMode: true,
    });

    const bundle = await t.query(api.settings.getDeckSettings, {});
    expect(bundle.settings?.preferredCurrency).toBe("GBP");
    expect(bundle.settings?.showConvertedTotals).toBe(true);
    expect(bundle.settings?.burnRateAlertHourly).toBe(1.5);
    expect(bundle.settings?.sandboxMode).toBe(true);

    // Sandbox account now appears in accountsStatus
    const accounts = await t.query(api.infrastructure.listAccountsStatus, {});
    expect(accounts.some((a) => a.id === "sandbox")).toBe(true);
  });

  it("persists the colour theme and rejects an unknown id", async () => {
    const t = setupTestBackend();
    await t.mutation(api.settings.ensureInitialized, {});

    const before = await t.query(api.settings.getDeckSettings, {});
    expect(before.settings?.colorTheme).toBeUndefined();

    await t.mutation(api.settings.updateDeckSettings, { colorTheme: "nord" });
    const bundle = await t.query(api.settings.getDeckSettings, {});
    expect(bundle.settings?.colorTheme).toBe("nord");
    // The mode is a separate preference and stays as it was.
    expect(bundle.settings?.theme).toBe("system");

    await expect(
      t.mutation(api.settings.updateDeckSettings, {
        colorTheme: "nope" as never,
      }),
    ).rejects.toThrow();
    const after = await t.query(api.settings.getDeckSettings, {});
    expect(after.settings?.colorTheme).toBe("nord");
  });

  it("onEvent stores a notifiable record and survives an unknown server", async () => {
    const t = setupTestBackend();
    await t.mutation(api.settings.ensureInitialized, {});
    await t.mutation(internal.fleet.onEvent, {
      event: {
        type: "status",
        id: "no-such-server",
        previous: "creating",
        status: "created",
      },
    });
    const events = await t.query(api.reconciliation.listEvents, {});
    expect(events[0]).toMatchObject({
      title: "A server is running",
      notify: true,
      tone: "success",
    });
  });
});
