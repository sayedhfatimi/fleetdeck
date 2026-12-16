import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  DEFAULT_BOOT_TEMPLATES,
  DEFAULT_FX_RATES,
  MVP_PROVIDERS,
  vColorThemeId,
} from "./constants";
import { getFleet } from "./fleet";

const FLEET_ID_REGEX = /^[a-z0-9]{1,16}$/;

function generateDefaultFleetId(): string {
  const alphabet = "0123456789abcdef";
  let suffix = "";
  for (let i = 0; i < 8; i++) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `fd${suffix}`;
}

export const getDeckSettings = query({
  args: {},
  handler: async (ctx) => {
    const settings = await ctx.db
      .query("deckSettings")
      .withIndex("by_singleton", (q) => q.eq("singleton", "default"))
      .unique();
    const providers = await ctx.db.query("providerConfigs").collect();
    return { settings, providers };
  },
});

export const ensureInitialized = mutation({
  args: {},
  handler: async (ctx) => {
    let settings = await ctx.db
      .query("deckSettings")
      .withIndex("by_singleton", (q) => q.eq("singleton", "default"))
      .unique();

    if (!settings) {
      const id = await ctx.db.insert("deckSettings", {
        singleton: "default",
        fleetId: generateDefaultFleetId(),
        preferredCurrency: "USD",
        showConvertedTotals: false,
        fxRatesJson: JSON.stringify(DEFAULT_FX_RATES),
        theme: "system",
        sandboxMode: false,
        closeToTray: true,
        autoReconcileOnWake: true,
        sweepDryRun: true,
        sweepGrace: "1h",
        bootDeadline: "15m",
      });
      settings = await ctx.db.get(id);
    }

    const existingProviders = await ctx.db.query("providerConfigs").collect();
    const existingIds = new Set(existingProviders.map((p) => p.accountId));
    const now = Date.now();
    for (const meta of MVP_PROVIDERS) {
      if (!existingIds.has(meta.id)) {
        await ctx.db.insert("providerConfigs", {
          accountId: meta.id,
          provider: meta.provider,
          enabled: false,
          updatedAt: now,
        });
      }
    }

    const existingTemplates = await ctx.db.query("bootTemplates").collect();
    if (existingTemplates.length === 0) {
      for (const tpl of DEFAULT_BOOT_TEMPLATES) {
        await ctx.db.insert("bootTemplates", {
          name: tpl.name,
          description: tpl.description,
          script: tpl.script,
          isDefault: tpl.isDefault,
          updatedAt: now,
        });
      }
    }

    return settings;
  },
});

export const updateDeckSettings = mutation({
  args: {
    fleetId: v.optional(v.string()),
    preferredCurrency: v.optional(v.string()),
    showConvertedTotals: v.optional(v.boolean()),
    fxRatesJson: v.optional(v.string()),
    theme: v.optional(
      v.union(v.literal("system"), v.literal("light"), v.literal("dark")),
    ),
    colorTheme: v.optional(vColorThemeId),
    sandboxMode: v.optional(v.boolean()),
    closeToTray: v.optional(v.boolean()),
    autoReconcileOnWake: v.optional(v.boolean()),
    sweepDryRun: v.optional(v.boolean()),
    sweepGrace: v.optional(v.string()),
    retentionRows: v.optional(v.union(v.string(), v.null())),
    retentionSweep: v.optional(v.union(v.string(), v.null())),
    bootDeadline: v.optional(v.string()),
    bootCallbackUrl: v.optional(v.union(v.string(), v.null())),
    burnRateAlertHourly: v.optional(v.union(v.number(), v.null())),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("deckSettings")
      .withIndex("by_singleton", (q) => q.eq("singleton", "default"))
      .unique();
    if (!existing) {
      throw new Error("FleetDeck settings not initialized yet");
    }

    if (args.fleetId !== undefined) {
      if (!FLEET_ID_REGEX.test(args.fleetId)) {
        throw new Error(
          "Fleet ID must be 1–16 lowercase alphanumeric characters ([a-z0-9]).",
        );
      }
    }

    const patch: Record<string, unknown> = {};
    if (args.fleetId !== undefined) patch.fleetId = args.fleetId;
    if (args.preferredCurrency !== undefined)
      patch.preferredCurrency = args.preferredCurrency.toUpperCase();
    if (args.showConvertedTotals !== undefined)
      patch.showConvertedTotals = args.showConvertedTotals;
    if (args.fxRatesJson !== undefined) patch.fxRatesJson = args.fxRatesJson;
    if (args.theme !== undefined) patch.theme = args.theme;
    if (args.colorTheme !== undefined) patch.colorTheme = args.colorTheme;
    if (args.sandboxMode !== undefined) patch.sandboxMode = args.sandboxMode;
    if (args.closeToTray !== undefined) patch.closeToTray = args.closeToTray;
    if (args.autoReconcileOnWake !== undefined)
      patch.autoReconcileOnWake = args.autoReconcileOnWake;
    if (args.sweepDryRun !== undefined) patch.sweepDryRun = args.sweepDryRun;
    if (args.sweepGrace !== undefined) patch.sweepGrace = args.sweepGrace;
    if (args.retentionRows !== undefined)
      patch.retentionRows = args.retentionRows || undefined;
    if (args.retentionSweep !== undefined)
      patch.retentionSweep = args.retentionSweep || undefined;
    if (args.bootDeadline !== undefined) patch.bootDeadline = args.bootDeadline;
    if (args.bootCallbackUrl !== undefined)
      patch.bootCallbackUrl = args.bootCallbackUrl?.trim() || undefined;
    if (args.burnRateAlertHourly !== undefined)
      patch.burnRateAlertHourly = args.burnRateAlertHourly ?? undefined;

    await ctx.db.patch(existing._id, patch);
    if (args.sandboxMode === true && !existing.sandboxMode) {
      const { fleet } = await getFleet(ctx);
      await fleet.syncCatalog(ctx);
      await ctx.db.patch(existing._id, { lastCatalogSyncAt: Date.now() });
    }
    return await ctx.db.get(existing._id);
  },
});

export const updateProviderConfig = mutation({
  args: {
    accountId: v.string(),
    enabled: v.optional(v.boolean()),
    fingerprint: v.optional(v.union(v.string(), v.null())),
    catalogTypes: v.optional(v.array(v.string())),
    catalogLocations: v.optional(v.array(v.string())),
    concurrency: v.optional(v.union(v.number(), v.null())),
    gcpNetwork: v.optional(v.union(v.string(), v.null())),
    gcpSubnetworksJson: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("providerConfigs")
      .withIndex("by_accountId", (q) => q.eq("accountId", args.accountId))
      .unique();
    if (!existing) {
      throw new Error(`Unknown provider account: ${args.accountId}`);
    }

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (args.enabled !== undefined) patch.enabled = args.enabled;
    if (args.fingerprint !== undefined)
      patch.fingerprint = args.fingerprint ?? undefined;
    if (args.catalogTypes !== undefined) patch.catalogTypes = args.catalogTypes;
    if (args.catalogLocations !== undefined)
      patch.catalogLocations = args.catalogLocations;
    if (args.concurrency !== undefined)
      patch.concurrency = args.concurrency ?? undefined;
    if (args.gcpNetwork !== undefined)
      patch.gcpNetwork = args.gcpNetwork?.trim() || undefined;
    if (args.gcpSubnetworksJson !== undefined)
      patch.gcpSubnetworksJson = args.gcpSubnetworksJson?.trim() || undefined;

    await ctx.db.patch(existing._id, patch);
    return await ctx.db.get(existing._id);
  },
});
