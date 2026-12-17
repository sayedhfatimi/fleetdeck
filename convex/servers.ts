import type { CreateServerInput, ImageInput } from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getFleet } from "./fleet";
import { refreshRefusal } from "./refreshRules";
import { sshPublicKeysFor } from "./sshKeys";

const vKind = v.union(
  v.literal("server"),
  v.literal("reservedIp"),
  v.literal("firewall"),
  v.literal("sshKey"),
  v.literal("image"),
);

const vStatus = v.union(
  v.literal("requested"),
  v.literal("creating"),
  v.literal("unknown"),
  v.literal("created"),
  v.literal("booted"),
  v.literal("deleting"),
  v.literal("deleted"),
  v.literal("failed"),
);

export const listResources = query({
  args: {
    kind: v.optional(vKind),
    account: v.optional(v.string()),
    tenant: v.optional(v.string()),
    status: v.optional(vStatus),
    region: v.optional(v.string()),
    group: v.optional(v.string()),
    numItems: v.optional(v.number()),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const { fleet } = await getFleet(ctx);
    return await fleet.list(ctx, {
      ...(args.kind ? { kind: args.kind } : {}),
      ...(args.account ? { account: args.account } : {}),
      ...(args.tenant ? { tenant: args.tenant } : {}),
      ...(args.status ? { status: args.status } : {}),
      ...(args.region ? { region: args.region } : {}),
      ...(args.group ? { group: args.group } : {}),
      paginationOpts: {
        numItems: args.numItems ?? 100,
        cursor: args.cursor ?? null,
      },
    });
  },
});

export const getResource = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const { fleet } = await getFleet(ctx);
    return await fleet.get(ctx, id);
  },
});

/**
 * The declared SSH public keys to offer when opening SSH to a server (see
 * `sshPublicKeysFor`): its own key sets when convex-fleet names them, else a
 * guess from its account; empty when none are known, so ssh behaves as before.
 */
export const sshPublicKeys = query({
  args: { id: v.string() },
  handler: async (ctx, { id }): Promise<string[]> => {
    const { fleet, state } = await getFleet(ctx);
    const server = await fleet.get(ctx, id);
    if (!server || server.adopted) return [];
    const inline = fleet.capabilities(server.provider).sshKeys === "inline";
    // The account's key rows are only needed to guess, when the server names
    // no key sets.
    const keyRows =
      inline || server.keySetNames
        ? []
        : (
            await fleet.list(ctx, {
              kind: "sshKey",
              account: server.account,
              paginationOpts: { numItems: 200, cursor: null },
            })
          ).page;
    return sshPublicKeysFor(server, {
      inline,
      keySets: state.keySets,
      keyRows,
    });
  },
});

export const createServer = mutation({
  args: {
    name: v.string(),
    mode: v.union(v.literal("direct"), v.literal("region")),
    account: v.optional(v.string()),
    location: v.optional(v.string()),
    serverType: v.optional(v.string()),
    region: v.optional(v.string()),
    imageBase: v.optional(v.string()),
    imageId: v.optional(v.string()),
    tenant: v.optional(v.string()),
    reservedIp: v.optional(v.string()),
    firewalls: v.optional(v.array(v.string())),
    keySets: v.optional(v.array(v.string())),
    expiresAt: v.optional(v.number()),
    protected: v.optional(v.boolean()),
    bootTemplateName: v.optional(v.string()),
    customBootScript: v.optional(v.string()),
    cost: v.optional(
      v.object({
        hourly: v.optional(v.string()),
        monthly: v.optional(v.string()),
        currency: v.string(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    if (!/^[a-z0-9-]{1,26}$/.test(args.name)) {
      throw new Error(
        "Server name must be 1–26 lowercase letters, digits, or hyphens ([a-z0-9-]).",
      );
    }

    const { fleet } = await getFleet(ctx);
    const image: ImageInput | undefined = args.imageId
      ? args.imageId
      : args.imageBase
        ? { base: args.imageBase }
        : undefined;

    const bootParams: Record<string, string> | undefined =
      args.bootTemplateName || args.customBootScript
        ? {
            ...(args.bootTemplateName
              ? { templateName: args.bootTemplateName }
              : {}),
            ...(args.customBootScript
              ? { customScript: args.customBootScript }
              : {}),
          }
        : undefined;

    const shared = {
      name: args.name,
      ...(args.tenant ? { tenant: args.tenant } : {}),
      ...(args.reservedIp ? { reservedIp: args.reservedIp } : {}),
      ...(args.firewalls?.length ? { firewalls: args.firewalls } : {}),
      ...(args.keySets?.length ? { keySets: args.keySets } : {}),
      ...(args.expiresAt ? { expiresAt: args.expiresAt } : {}),
      ...(args.protected ? { protected: true } : {}),
      ...(bootParams ? { bootParams } : {}),
      ...(args.cost ? { cost: args.cost } : {}),
    };

    let input: CreateServerInput;
    if (args.mode === "region") {
      if (!args.region) {
        throw new Error("A failover region must be selected in region mode.");
      }
      input = {
        ...shared,
        region: args.region,
        ...(image ? { image } : {}),
      };
    } else {
      if (!args.account || !args.location || !args.serverType || !image) {
        throw new Error(
          "Account, location, server type, and image are required in direct mode.",
        );
      }
      input = {
        ...shared,
        account: args.account,
        location: args.location,
        serverType: args.serverType,
        image,
      };
    }

    return await fleet.createServer(ctx, input);
  },
});

export const powerServer = mutation({
  args: {
    id: v.string(),
    action: v.union(v.literal("on"), v.literal("off"), v.literal("reboot")),
  },
  handler: async (ctx, { id, action }) => {
    const { fleet } = await getFleet(ctx);
    await fleet.power(ctx, id, action);
  },
});

export const setProtected = mutation({
  args: {
    id: v.string(),
    protected: v.boolean(),
  },
  handler: async (ctx, { id, protected: isProtected }) => {
    const { fleet } = await getFleet(ctx);
    if (isProtected) {
      await fleet.protect(ctx, id);
    } else {
      await fleet.unprotect(ctx, id);
    }
  },
});

export const deleteResource = mutation({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const { fleet } = await getFleet(ctx);
    await fleet.delete(ctx, id);
  },
});

/**
 * "Refresh from provider": queues convex-fleet's provider read of one row
 * and returns at once (`fleet.get` shows the result when it lands). A row
 * with nothing to read is not sent, and the reason comes back for the toast.
 */
export const refreshResource = mutation({
  args: { id: v.string() },
  returns: v.union(
    v.object({ queued: v.literal(true) }),
    v.object({ queued: v.literal(false), reason: v.string() }),
  ),
  handler: async (
    ctx,
    { id },
  ): Promise<{ queued: true } | { queued: false; reason: string }> => {
    const { fleet, state } = await getFleet(ctx);
    const info = await fleet.get(ctx, id);
    if (!info)
      return { queued: false, reason: "FleetDeck has no such resource" };
    const reason = refreshRefusal(info, state.settings?.fleetId ?? "");
    if (reason) return { queued: false, reason };
    await fleet.refresh(ctx, id);
    return { queued: true };
  },
});

export const createReservedIp = mutation({
  args: {
    account: v.string(),
    location: v.string(),
    name: v.optional(v.string()),
    tenant: v.optional(v.string()),
    protected: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { fleet } = await getFleet(ctx);
    return await fleet.createReservedIp(ctx, args);
  },
});

export const snapshotServer = mutation({
  args: {
    server: v.string(),
    name: v.string(),
    noReboot: v.optional(v.boolean()),
    tenant: v.optional(v.string()),
    protected: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { fleet } = await getFleet(ctx);
    return await fleet.snapshot(ctx, args);
  },
});

export const copyImage = mutation({
  args: {
    image: v.string(),
    location: v.string(),
  },
  handler: async (ctx, args) => {
    const { fleet } = await getFleet(ctx);
    return await fleet.copy(ctx, args);
  },
});
