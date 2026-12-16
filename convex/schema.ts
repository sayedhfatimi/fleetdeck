import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { vColorThemeId } from "./constants";

const vProviderName = v.union(
  v.literal("hetzner"),
  v.literal("aws"),
  v.literal("vultr"),
  v.literal("linode"),
  v.literal("digitalocean"),
  v.literal("gcp"),
);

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

export default defineSchema({
  deckSettings: defineTable({
    singleton: v.literal("default"),
    /** Must match convex-fleet regex: [a-z0-9]{1,16} */
    fleetId: v.string(),
    /** Display currency for optional converted rollups (e.g. "USD", "EUR", "GBP"). */
    preferredCurrency: v.string(),
    showConvertedTotals: v.boolean(),
    /** JSON map of currency -> USD rate for local display conversion. */
    fxRatesJson: v.string(),
    /** Theme preference synced for backup/cross-window consistency. */
    theme: v.union(v.literal("system"), v.literal("light"), v.literal("dark")),
    /** Colour theme synced like `theme`; absent means the default Valeon theme. */
    colorTheme: v.optional(vColorThemeId),
    /** Opt-in Sandbox / Demo mode using convex-fleet simulated accounts. */
    sandboxMode: v.boolean(),
    /** Keep FleetDeck alive in system tray when window closes. */
    closeToTray: v.boolean(),
    /** Automatically run tick + dry-run sweep on app launch and OS wake. */
    autoReconcileOnWake: v.boolean(),
    /** convex-fleet sweep configuration. */
    sweepDryRun: v.boolean(),
    sweepGrace: v.string(),
    /** convex-fleet retention configuration (empty string = disabled). */
    retentionRows: v.optional(v.string()),
    retentionSweep: v.optional(v.string()),
    /** convex-fleet boot deadline duration. */
    bootDeadline: v.string(),
    /** Optional public tunnel URL for Tier-2 bootedHandler() callbacks. */
    bootCallbackUrl: v.optional(v.string()),
    /** Optional hourly spend alert threshold in preferred currency. */
    burnRateAlertHourly: v.optional(v.number()),
    lastReconciledAt: v.optional(v.number()),
    lastCatalogSyncAt: v.optional(v.number()),
  }).index("by_singleton", ["singleton"]),

  providerConfigs: defineTable({
    accountId: v.string(),
    provider: vProviderName,
    enabled: v.boolean(),
    fingerprint: v.optional(v.string()),
    catalogTypes: v.optional(v.array(v.string())),
    catalogLocations: v.optional(v.array(v.string())),
    concurrency: v.optional(v.number()),
    gcpNetwork: v.optional(v.string()),
    gcpSubnetworksJson: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_accountId", ["accountId"]),

  regionDecls: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    candidates: v.array(vRegionCandidate),
    updatedAt: v.number(),
  }).index("by_name", ["name"]),

  firewallDecls: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    inbound: v.array(vFirewallRule),
    outbound: v.optional(v.array(vFirewallRule)),
    updatedAt: v.number(),
  }).index("by_name", ["name"]),

  keySetDecls: defineTable({
    name: v.string(),
    publicKeys: v.array(v.string()),
    updatedAt: v.number(),
  }).index("by_name", ["name"]),

  bootTemplates: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    script: v.string(),
    isDefault: v.boolean(),
    updatedAt: v.number(),
  }).index("by_name", ["name"]),

  fleetEvents: defineTable({
    kind: v.string(),
    resourceId: v.optional(v.string()),
    account: v.optional(v.string()),
    provider: v.optional(v.string()),
    summary: v.string(),
    title: v.optional(v.string()),
    tone: v.optional(
      v.union(
        v.literal("success"),
        v.literal("error"),
        v.literal("warning"),
        v.literal("info"),
      ),
    ),
    notify: v.optional(v.boolean()),
    payloadJson: v.string(),
    createdAt: v.number(),
  }).index("by_createdAt", ["createdAt"]),

  reconciliationRuns: defineTable({
    trigger: v.union(
      v.literal("launch"),
      v.literal("wake"),
      v.literal("manual"),
      v.literal("cron"),
    ),
    dryRun: v.boolean(),
    sweepRunIds: v.array(v.string()),
    startedAt: v.number(),
    note: v.optional(v.string()),
  }).index("by_startedAt", ["startedAt"]),

  adoptRecords: defineTable({
    runId: v.string(),
    account: v.string(),
    kind: v.union(
      v.literal("server"),
      v.literal("reservedIp"),
      v.literal("firewall"),
      v.literal("sshKey"),
      v.literal("image"),
    ),
    matchSummary: v.string(),
    tenant: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_createdAt", ["createdAt"]),

  /** Self-contained Sandbox / Demo Mode simulated Hetzner state. */
  simCounters: defineTable({
    key: v.literal("nextId"),
    value: v.number(),
  }).index("by_key", ["key"]),

  simResources: defineTable({
    simId: v.number(),
    kind: v.union(
      v.literal("server"),
      v.literal("primary_ip"),
      v.literal("firewall"),
      v.literal("ssh_key"),
      v.literal("image"),
    ),
    name: v.string(),
    location: v.optional(v.string()),
    serverType: v.optional(v.string()),
    status: v.string(),
    ipv4: v.optional(v.string()),
    publicKey: v.optional(v.string()),
    assigneeId: v.optional(v.number()),
    labelsJson: v.string(),
    rulesJson: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_kind", ["kind"])
    .index("by_kind_simId", ["kind", "simId"]),
});
