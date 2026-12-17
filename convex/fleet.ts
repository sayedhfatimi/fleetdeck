import {
  type AccountDecl,
  bootScriptArgs,
  credentialsArgs,
  Fleet,
  type FleetOptions,
  onEventArgs,
  type ProviderCredentials,
  type ResourceKind,
} from "@sayedhfatimi/convex-fleet";
import type {
  GenericActionCtx,
  GenericMutationCtx,
  GenericQueryCtx,
} from "convex/server";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { DataModel, Doc } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { MVP_PROVIDERS } from "./constants";
import { describeFleetEvent } from "./fleetEventText";

type AnyCtx =
  | GenericQueryCtx<DataModel>
  | GenericMutationCtx<DataModel>
  | GenericActionCtx<DataModel>;

export type HydratedDeckState = {
  settings: Doc<"deckSettings"> | null;
  providers: Doc<"providerConfigs">[];
  regions: Doc<"regionDecls">[];
  firewalls: Doc<"firewallDecls">[];
  keySets: Doc<"keySetDecls">[];
};

export const readHydratedState = internalQuery({
  args: {},
  handler: async (ctx): Promise<HydratedDeckState> => {
    const settings = await ctx.db
      .query("deckSettings")
      .withIndex("by_singleton", (q) => q.eq("singleton", "default"))
      .unique();
    const providers = await ctx.db.query("providerConfigs").collect();
    const regions = await ctx.db.query("regionDecls").collect();
    const firewalls = await ctx.db.query("firewallDecls").collect();
    const keySets = await ctx.db.query("keySetDecls").collect();
    return { settings, providers, regions, firewalls, keySets };
  },
});

export const readFleetId = internalQuery({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const settings = await ctx.db
      .query("deckSettings")
      .withIndex("by_singleton", (q) => q.eq("singleton", "default"))
      .unique();
    return settings?.fleetId ?? "";
  },
});

/**
 * The `Fleet` options FleetDeck's live tables declare. Exported for tests.
 */
export function fleetOptionsFromState(state: HydratedDeckState): FleetOptions {
  const settings = state.settings;
  const providerById = new Map(state.providers.map((p) => [p.accountId, p]));

  const accounts: AccountDecl[] = MVP_PROVIDERS.map((meta) => {
    const cfg = providerById.get(meta.id);
    const catalog =
      cfg?.catalogTypes?.length || cfg?.catalogLocations?.length
        ? {
            ...(cfg.catalogTypes?.length ? { types: cfg.catalogTypes } : {}),
            ...(cfg.catalogLocations?.length
              ? { locations: cfg.catalogLocations }
              : {}),
          }
        : undefined;

    let gcp: AccountDecl["gcp"];
    if (meta.provider === "gcp" && cfg?.gcpNetwork) {
      let subnetworks: Record<string, string> | undefined;
      if (cfg.gcpSubnetworksJson) {
        try {
          subnetworks = JSON.parse(cfg.gcpSubnetworksJson) as Record<
            string,
            string
          >;
        } catch {
          subnetworks = undefined;
        }
      }
      gcp = {
        network: cfg.gcpNetwork,
        ...(subnetworks ? { subnetworks } : {}),
      };
    }

    return {
      id: meta.id,
      provider: meta.provider,
      ...(catalog ? { catalog } : {}),
      ...(cfg?.concurrency ? { concurrency: cfg.concurrency } : {}),
      ...(gcp ? { gcp } : {}),
    };
  });

  const localSiteBase = (
    process.env.CONVEX_SITE_URL || "http://127.0.0.1:3211"
  ).replace(/\/+$/, "");

  if (settings?.sandboxMode) {
    accounts.push({
      id: "sandbox",
      provider: "hetzner",
      simulated: true,
      endpoint: `${localSiteBase}/sim/hetzner/v1`,
    });
  }

  // The booted signal needs a URL the servers can reach: only a public
  // callback URL (a tunnel) is one. Without it no `bootUrlBase` is declared,
  // so convex-fleet makes no boot token or deadline and never raises
  // `bootMissed`; readiness is checked by SSH probe or a refresh instead.
  const publicBase = settings?.bootCallbackUrl?.trim().replace(/\/+$/, "");
  const bootUrlBase = publicBase
    ? publicBase.endsWith("/fleet/booted")
      ? publicBase
      : `${publicBase}/fleet/booted`
    : undefined;

  const retention =
    settings?.retentionRows || settings?.retentionSweep
      ? {
          ...(settings.retentionRows ? { rows: settings.retentionRows } : {}),
          ...(settings.retentionSweep
            ? { sweep: settings.retentionSweep }
            : {}),
        }
      : undefined;

  return {
    fleetId: settings?.fleetId ?? "",
    accounts,
    regions: state.regions.map((r) => ({
      name: r.name,
      candidates: r.candidates,
    })),
    firewalls: state.firewalls.map((f) => ({
      name: f.name,
      inbound: f.inbound,
      ...(f.outbound !== undefined ? { outbound: f.outbound } : {}),
    })),
    keySets: state.keySets.map((k) => ({
      name: k.name,
      publicKeys: k.publicKeys,
    })),
    credentials: { action: internal.fleet.vaultCredentials },
    bootScript: { query: internal.fleet.renderBootScript },
    onEvent: internal.fleet.onEvent,
    sweep: {
      dryRun: settings?.sweepDryRun ?? true,
      grace: settings?.sweepGrace ?? "1h",
    },
    ...(retention ? { retention } : {}),
    // Kept without a callback URL: a server given a token while one was
    // declared is armed with the current setting once it becomes `created`.
    bootDeadline: settings?.bootDeadline ?? "15m",
    ...(bootUrlBase ? { bootUrlBase } : {}),
  };
}

function buildFleetFromState(state: HydratedDeckState): Fleet {
  return new Fleet(components.fleet, fleetOptionsFromState(state));
}

/**
 * Hydrates a fresh `Fleet` instance from FleetDeck's live Convex tables.
 * Safe per-call because `convex-fleet` hashes & passes `config` on every call.
 */
export async function getFleet(ctx: AnyCtx): Promise<{
  fleet: Fleet;
  state: HydratedDeckState;
}> {
  const state =
    "db" in ctx
      ? {
          settings: await ctx.db
            .query("deckSettings")
            .withIndex("by_singleton", (q) => q.eq("singleton", "default"))
            .unique(),
          providers: await ctx.db.query("providerConfigs").collect(),
          regions: await ctx.db.query("regionDecls").collect(),
          firewalls: await ctx.db.query("firewallDecls").collect(),
          keySets: await ctx.db.query("keySetDecls").collect(),
        }
      : await ctx.runQuery(internal.fleet.readHydratedState, {});

  return { fleet: buildFleetFromState(state), state };
}

/**
 * Zero-persistence credential handle backed by Tauri's loopback OS Keyring broker.
 */
export const vaultCredentials = internalAction({
  args: credentialsArgs,
  handler: async (ctx, args): Promise<ProviderCredentials | null> => {
    const ownFleetId = await ctx.runQuery(internal.fleet.readFleetId, {});
    if (!ownFleetId || args.fleetId !== ownFleetId) {
      return null;
    }

    const secretsUrl = process.env.SECRETS_URL;
    const brokerToken = process.env.SECRET_BROKER_TOKEN;
    if (!secretsUrl || !brokerToken) {
      return null;
    }

    const response = await fetch(
      `${secretsUrl.replace(/\/+$/, "")}/credentials/${encodeURIComponent(args.account)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${brokerToken}`,
        },
      },
    );

    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new Error(`secret broker refused credentials (${response.status})`);
    }
    return (await response.json()) as ProviderCredentials;
  },
});

/**
 * Renders the user-selected cloud-init template and optionally appends the
 * single-use bootToken callback when a public Tier-2 bootCallbackUrl is set.
 * Without one convex-fleet passes `null` boot args (no `bootUrlBase`), and
 * nothing is appended.
 */
export const renderBootScript = internalQuery({
  args: bootScriptArgs,
  returns: v.string(),
  handler: async (ctx, args) => {
    const settings = await ctx.db
      .query("deckSettings")
      .withIndex("by_singleton", (q) => q.eq("singleton", "default"))
      .unique();

    const templateName =
      typeof args.params.templateName === "string"
        ? args.params.templateName
        : undefined;
    const customScript =
      typeof args.params.customScript === "string"
        ? args.params.customScript
        : undefined;

    let script = customScript ?? "";
    if (!script && templateName) {
      const tpl = await ctx.db
        .query("bootTemplates")
        .withIndex("by_name", (q) => q.eq("name", templateName))
        .unique();
      script = tpl?.script ?? "";
    }
    if (!script) {
      script = "#cloud-config\npackage_update: false\n";
    }

    // Only emit a callback when the user configured a reachable public tunnel
    // URL and the server was given somewhere to send its token.
    if (
      settings?.bootCallbackUrl?.trim() &&
      args.bootedUrl !== null &&
      args.bootToken !== null
    ) {
      const callbackCmd = `curl -fsS -X POST "${args.bootedUrl}" -H "Authorization: Bearer ${args.bootToken}" -H "Content-Type: application/json" -d '{}'`;
      if (script.trimStart().startsWith("#cloud-config")) {
        if (/\bruncmd:\s*/.test(script)) {
          script = `${script.trimEnd()}\n  - ${JSON.stringify(callbackCmd)}\n`;
        } else {
          script = `${script.trimEnd()}\nruncmd:\n  - ${JSON.stringify(callbackCmd)}\n`;
        }
      } else {
        script = `${script.trimEnd()}\n${callbackCmd}\n`;
      }
    }

    return script;
  },
});

/**
 * Answers `/fleet/booted`. Its handler only checks a token and raises
 * `booted`, so it declares no `bootUrlBase` of its own.
 */
export const bootedFleet = new Fleet(components.fleet, {
  fleetId: "",
  accounts: MVP_PROVIDERS.map((p) => ({ id: p.id, provider: p.provider })),
  credentials: { action: internal.fleet.vaultCredentials },
  onEvent: internal.fleet.onEvent,
});

/**
 * Persists every convex-fleet lifecycle event into `fleetEvents` for the
 * real-time Activity feed and native desktop notifications.
 */
export const onEvent = internalMutation({
  args: onEventArgs,
  returns: v.null(),
  handler: async (ctx, { event }) => {
    const record = event as Record<string, unknown>;
    const kind = typeof record.type === "string" ? record.type : "event";
    const resourceId = typeof record.id === "string" ? record.id : undefined;
    const account =
      typeof record.account === "string" ? record.account : undefined;
    const provider =
      typeof record.provider === "string" ? record.provider : undefined;

    // Failover attempts carry their own id; the held server is `attemptOf`.
    const heldId =
      typeof record.attemptOf === "string" ? record.attemptOf : resourceId;
    let name: string | undefined;
    let resourceKind: ResourceKind | undefined;
    let publicBootCallback = false;
    try {
      const { fleet, state } = await getFleet(ctx);
      publicBootCallback = Boolean(state.settings?.bootCallbackUrl?.trim());
      if (heldId) {
        const info = await fleet.get(ctx, heldId);
        name = info?.name || undefined;
        resourceKind = info?.kind;
      }
    } catch {
      // An unknown or purged id must never fail convex-fleet's callback.
    }

    const text = describeFleetEvent(
      event,
      { name, kind: resourceKind },
      { publicBootCallback },
    );

    await ctx.db.insert("fleetEvents", {
      kind,
      resourceId,
      account,
      provider,
      summary: text.body,
      title: text.title,
      tone: text.tone,
      notify: text.notify,
      payloadJson: JSON.stringify(event),
      createdAt: Date.now(),
    });
    return null;
  },
});

export const runCronTick = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const { fleet, state } = await getFleet(ctx);
    if (!state.settings?.fleetId) return null;
    await fleet.tick(ctx);
    return null;
  },
});

export const runCronSyncCatalog = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const { fleet, state } = await getFleet(ctx);
    if (!state.settings?.fleetId) return null;
    await fleet.syncCatalog(ctx);
    await ctx.db.patch(state.settings._id, { lastCatalogSyncAt: Date.now() });
    return null;
  },
});

export const runCronSweep = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const { fleet, state } = await getFleet(ctx);
    if (!state.settings?.fleetId) return null;
    const sweepRunIds = await fleet.sweep(ctx);
    const now = Date.now();
    await ctx.db.insert("reconciliationRuns", {
      trigger: "cron",
      dryRun: state.settings.sweepDryRun,
      sweepRunIds,
      startedAt: now,
      note: "Scheduled background sweep",
    });
    await ctx.db.patch(state.settings._id, { lastReconciledAt: now });
    return null;
  },
});
