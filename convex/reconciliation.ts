import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getFleet } from "./fleet";

export const reconcileNow = mutation({
  args: {
    trigger: v.union(
      v.literal("launch"),
      v.literal("wake"),
      v.literal("manual"),
    ),
    overrideDryRun: v.optional(v.boolean()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { fleet, state } = await getFleet(ctx);
    if (!state.settings?.fleetId) {
      throw new Error("Configure a Fleet ID in Settings before reconciling.");
    }

    const effectiveDryRun = args.overrideDryRun ?? state.settings.sweepDryRun;
    if (args.overrideDryRun !== undefined) {
      fleet.options.sweep = {
        ...fleet.options.sweep,
        dryRun: args.overrideDryRun,
      };
    }

    await fleet.tick(ctx);
    const sweepRunIds = await fleet.sweep(ctx);
    const now = Date.now();

    const recordId = await ctx.db.insert("reconciliationRuns", {
      trigger: args.trigger,
      dryRun: effectiveDryRun,
      sweepRunIds,
      startedAt: now,
      note: args.note,
    });
    await ctx.db.patch(state.settings._id, { lastReconciledAt: now });

    return { recordId, sweepRunIds };
  },
});

export const listReconciliationRuns = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db
      .query("reconciliationRuns")
      .withIndex("by_startedAt")
      .order("desc")
      .take(20);
  },
});

export const getSweepReports = query({
  args: { runIds: v.array(v.string()) },
  handler: async (ctx, { runIds }) => {
    const { fleet } = await getFleet(ctx);
    const reports = await Promise.all(
      runIds.map((runId) => fleet.sweepReport(ctx, runId)),
    );
    return reports.filter((r) => r !== null);
  },
});

export const listEvents = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { limit }) => {
    return await ctx.db
      .query("fleetEvents")
      .withIndex("by_createdAt")
      .order("desc")
      .take(limit ?? 80);
  },
});
