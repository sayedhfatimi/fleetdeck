import { mergeUsage } from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";
import { action, query } from "./_generated/server";
import { getFleet } from "./fleet";

const vKind = v.union(
  v.literal("server"),
  v.literal("reservedIp"),
  v.literal("firewall"),
  v.literal("sshKey"),
  v.literal("image"),
);

export const getUsageReport = action({
  args: {
    from: v.number(),
    to: v.number(),
    tenant: v.optional(v.string()),
    kind: v.optional(vKind),
  },
  handler: async (ctx, args) => {
    const { fleet } = await getFleet(ctx);
    return await fleet.usage(ctx, {
      from: Math.floor(args.from),
      to: Math.floor(args.to),
      ...(args.tenant ? { tenant: args.tenant } : {}),
      ...(args.kind ? { kind: args.kind } : {}),
    });
  },
});

/**
 * Reactive single-page usage snapshot (up to 500 rows per Convex's single-paginate-per-query limit).
 * For multi-page historical totals across >500 rows, call the `getUsageReport` action.
 */
export const getReactiveUsage = query({
  args: {
    from: v.number(),
    to: v.number(),
    tenant: v.optional(v.string()),
    kind: v.optional(vKind),
  },
  handler: async (ctx, args) => {
    const { fleet } = await getFleet(ctx);
    const page = await fleet.usagePage(ctx, {
      from: Math.floor(args.from),
      to: Math.floor(args.to),
      ...(args.tenant ? { tenant: args.tenant } : {}),
      ...(args.kind ? { kind: args.kind } : {}),
    });
    return {
      report: mergeUsage([page]),
      truncated: Boolean(page.cursor),
    };
  },
});

/**
 * Computes live hourly burn rate per native currency from active servers & reserved IPs
 * in a single paginated `fleet.list` call (respecting Convex's 1-paginate-per-query rule).
 */
export const getLiveBurnRate = query({
  args: {},
  handler: async (ctx) => {
    const { fleet } = await getFleet(ctx);
    const all = await fleet.list(ctx, {
      paginationOpts: { numItems: 250, cursor: null },
    });

    const activeStatuses = new Set([
      "requested",
      "creating",
      "unknown",
      "created",
      "booted",
    ]);
    const activeServers = all.page.filter(
      (r) => r.kind === "server" && activeStatuses.has(r.status),
    );
    const activeIps = all.page.filter(
      (r) => r.kind === "reservedIp" && activeStatuses.has(r.status),
    );

    const hourlyByCurrency: Record<string, number> = {};
    let unpricedCount = 0;

    for (const row of [...activeServers, ...activeIps]) {
      const cost = row.costAtCreation;
      if (!cost || cost.source === "unknown" || !cost.currency) {
        unpricedCount += 1;
        continue;
      }
      const hourly = cost.hourly
        ? Number.parseFloat(cost.hourly)
        : cost.monthly
          ? Number.parseFloat(cost.monthly) / 730
          : Number.NaN;
      if (Number.isFinite(hourly)) {
        hourlyByCurrency[cost.currency] =
          (hourlyByCurrency[cost.currency] ?? 0) + hourly;
      } else {
        unpricedCount += 1;
      }
    }

    return {
      runningServers: activeServers.length,
      activeReservedIps: activeIps.length,
      hourlyByCurrency,
      unpricedCount,
      missingCount: [...activeServers, ...activeIps].filter(
        (r) => r.observed?.missing === true,
      ).length,
    };
  },
});
