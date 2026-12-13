import type { ProviderName } from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { MVP_PROVIDERS } from "./constants";
import { getFleet } from "./fleet";

const vFirewallRule = v.object({
  protocol: v.union(v.literal("tcp"), v.literal("udp"), v.literal("icmp")),
  ports: v.optional(v.string()),
  sources: v.array(v.string()),
});

const vRegionCandidate = v.object({
  account: v.string(),
  location: v.string(),
  serverType: v.string(),
  image: v.optional(v.string()),
});

// --- Catalog, Accounts, Capabilities, Availability ---

export const listAccountsStatus = query({
  args: {},
  handler: async (ctx) => {
    const { fleet } = await getFleet(ctx);
    return await fleet.accounts(ctx);
  },
});

export const getCapabilitiesMatrix = query({
  args: {},
  handler: async (ctx) => {
    const { fleet } = await getFleet(ctx);
    return MVP_PROVIDERS.map((meta) => ({
      ...meta,
      capabilities: fleet.capabilities(meta.provider as ProviderName),
    }));
  },
});

export const readCatalog = query({
  args: {
    account: v.optional(v.string()),
    location: v.optional(v.string()),
    type: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { fleet, state } = await getFleet(ctx);
    const view = await fleet.catalog(ctx, {
      ...(args.account ? { account: args.account } : {}),
      ...(args.location ? { location: args.location } : {}),
      ...(args.type ? { type: args.type } : {}),
    });
    if (state.settings?.sandboxMode) {
      return view;
    }
    return {
      ...view,
      types: view.types.filter((t) => t.account !== "sandbox"),
      locations: view.locations.filter((l) => l.account !== "sandbox"),
    };
  },
});

export const syncCatalogNow = mutation({
  args: {},
  handler: async (ctx) => {
    const { fleet, state } = await getFleet(ctx);
    await fleet.syncCatalog(ctx);
    if (state.settings) {
      await ctx.db.patch(state.settings._id, { lastCatalogSyncAt: Date.now() });
    }
  },
});

export const getRegionAvailability = query({
  args: { region: v.string() },
  handler: async (ctx, { region }) => {
    const { fleet } = await getFleet(ctx);
    return await fleet.availability(ctx, { region });
  },
});

// --- Failover Regions CRUD ---

export const listRegions = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("regionDecls").collect();
  },
});

export const saveRegion = mutation({
  args: {
    id: v.optional(v.id("regionDecls")),
    name: v.string(),
    description: v.optional(v.string()),
    candidates: v.array(vRegionCandidate),
  },
  handler: async (ctx, args) => {
    const trimmed = args.name.trim();
    if (!trimmed) throw new Error("Region name is required.");
    if (args.candidates.length === 0) {
      throw new Error("A failover region needs at least one candidate.");
    }
    const now = Date.now();
    if (args.id) {
      await ctx.db.patch(args.id, {
        name: trimmed,
        description: args.description,
        candidates: args.candidates,
        updatedAt: now,
      });
      return args.id;
    }
    const dup = await ctx.db
      .query("regionDecls")
      .withIndex("by_name", (q) => q.eq("name", trimmed))
      .unique();
    if (dup) throw new Error(`Region "${trimmed}" already exists.`);
    return await ctx.db.insert("regionDecls", {
      name: trimmed,
      description: args.description,
      candidates: args.candidates,
      updatedAt: now,
    });
  },
});

export const deleteRegion = mutation({
  args: { id: v.id("regionDecls") },
  handler: async (ctx, { id }) => {
    await ctx.db.delete(id);
  },
});

// --- Firewalls CRUD ---

export const listFirewalls = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("firewallDecls").collect();
  },
});

export const saveFirewall = mutation({
  args: {
    id: v.optional(v.id("firewallDecls")),
    name: v.string(),
    description: v.optional(v.string()),
    inbound: v.array(vFirewallRule),
    outbound: v.optional(v.array(vFirewallRule)),
  },
  handler: async (ctx, args) => {
    const trimmed = args.name.trim();
    if (!trimmed) throw new Error("Firewall name is required.");
    const now = Date.now();
    if (args.id) {
      await ctx.db.patch(args.id, {
        name: trimmed,
        description: args.description,
        inbound: args.inbound,
        outbound: args.outbound,
        updatedAt: now,
      });
      return args.id;
    }
    const dup = await ctx.db
      .query("firewallDecls")
      .withIndex("by_name", (q) => q.eq("name", trimmed))
      .unique();
    if (dup) throw new Error(`Firewall "${trimmed}" already exists.`);
    return await ctx.db.insert("firewallDecls", {
      name: trimmed,
      description: args.description,
      inbound: args.inbound,
      outbound: args.outbound,
      updatedAt: now,
    });
  },
});

export const deleteFirewall = mutation({
  args: { id: v.id("firewallDecls") },
  handler: async (ctx, { id }) => {
    await ctx.db.delete(id);
  },
});

// --- SSH Key Sets CRUD ---

export const listKeySets = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("keySetDecls").collect();
  },
});

export const saveKeySet = mutation({
  args: {
    id: v.optional(v.id("keySetDecls")),
    name: v.string(),
    publicKeys: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const trimmed = args.name.trim();
    const cleaned = args.publicKeys.map((k) => k.trim()).filter(Boolean);
    if (!trimmed) throw new Error("Key set name is required.");
    if (cleaned.length === 0) {
      throw new Error("Add at least one SSH public key.");
    }
    const now = Date.now();
    if (args.id) {
      await ctx.db.patch(args.id, {
        name: trimmed,
        publicKeys: cleaned,
        updatedAt: now,
      });
      return args.id;
    }
    const dup = await ctx.db
      .query("keySetDecls")
      .withIndex("by_name", (q) => q.eq("name", trimmed))
      .unique();
    if (dup) throw new Error(`Key set "${trimmed}" already exists.`);
    return await ctx.db.insert("keySetDecls", {
      name: trimmed,
      publicKeys: cleaned,
      updatedAt: now,
    });
  },
});

export const deleteKeySet = mutation({
  args: { id: v.id("keySetDecls") },
  handler: async (ctx, { id }) => {
    await ctx.db.delete(id);
  },
});

// --- Boot Script Templates CRUD ---

export const listBootTemplates = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("bootTemplates").collect();
  },
});

export const saveBootTemplate = mutation({
  args: {
    id: v.optional(v.id("bootTemplates")),
    name: v.string(),
    description: v.optional(v.string()),
    script: v.string(),
    isDefault: v.boolean(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    if (args.isDefault) {
      const all = await ctx.db.query("bootTemplates").collect();
      for (const tpl of all) {
        if (tpl.isDefault && tpl._id !== args.id) {
          await ctx.db.patch(tpl._id, { isDefault: false });
        }
      }
    }
    if (args.id) {
      await ctx.db.patch(args.id, {
        name: args.name.trim(),
        description: args.description,
        script: args.script,
        isDefault: args.isDefault,
        updatedAt: now,
      });
      return args.id;
    }
    return await ctx.db.insert("bootTemplates", {
      name: args.name.trim(),
      description: args.description,
      script: args.script,
      isDefault: args.isDefault,
      updatedAt: now,
    });
  },
});
