import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getFleet } from "./fleet";

const vKind = v.union(
  v.literal("server"),
  v.literal("reservedIp"),
  v.literal("firewall"),
  v.literal("sshKey"),
  v.literal("image"),
);

export const startAdopt = mutation({
  args: {
    account: v.string(),
    kind: vKind,
    ids: v.optional(v.array(v.string())),
    namePrefix: v.optional(v.string()),
    labelKey: v.optional(v.string()),
    labelValue: v.optional(v.string()),
    tenant: v.optional(v.string()),
    group: v.optional(v.string()),
    cost: v.optional(
      v.object({
        hourly: v.optional(v.string()),
        monthly: v.optional(v.string()),
        currency: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const { fleet } = await getFleet(ctx);
    const match: {
      ids?: string[];
      namePrefix?: string;
      label?: [string, string];
    } = {};

    const summaryParts: string[] = [];
    if (args.ids?.length) {
      match.ids = args.ids;
      summaryParts.push(`ids(${args.ids.length})`);
    }
    if (args.namePrefix?.trim()) {
      match.namePrefix = args.namePrefix.trim();
      summaryParts.push(`prefix:${match.namePrefix}`);
    }
    if (args.labelKey?.trim()) {
      match.label = [args.labelKey.trim(), args.labelValue?.trim() ?? ""];
      summaryParts.push(`label:${match.label[0]}=${match.label[1]}`);
    }

    const runId = await fleet.adopt(ctx, {
      account: args.account,
      kind: args.kind,
      match,
      ...(args.tenant ? { tenant: args.tenant } : {}),
      ...(args.group ? { group: args.group } : {}),
      ...(args.cost ? { cost: args.cost } : {}),
    });

    await ctx.db.insert("adoptRecords", {
      runId,
      account: args.account,
      kind: args.kind,
      matchSummary: summaryParts.join(", ") || "custom match",
      tenant: args.tenant,
      createdAt: Date.now(),
    });

    return runId;
  },
});

export const listAdoptRecords = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db
      .query("adoptRecords")
      .withIndex("by_createdAt")
      .order("desc")
      .take(25);
  },
});

export const getAdoptReport = query({
  args: { runId: v.string() },
  handler: async (ctx, { runId }) => {
    const { fleet } = await getFleet(ctx);
    return await fleet.adoptReport(ctx, runId);
  },
});
