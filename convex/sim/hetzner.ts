import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
  httpAction,
  internalMutation,
  type MutationCtx,
  mutation,
  query,
} from "../_generated/server";

type Json = Record<string, unknown>;
type Reply = { status: number; body: unknown };

const LOCATIONS = [
  {
    id: 1,
    name: "fsn1",
    description: "Falkenstein DC Park 1 (Sandbox)",
    country: "DE",
    city: "Falkenstein",
    latitude: 50.47612,
    longitude: 12.370071,
    network_zone: "eu-central",
  },
  {
    id: 2,
    name: "nbg1",
    description: "Nuremberg DC Park 1 (Sandbox)",
    country: "DE",
    city: "Nuremberg",
    latitude: 49.452102,
    longitude: 11.076665,
    network_zone: "eu-central",
  },
  {
    id: 3,
    name: "hel1",
    description: "Helsinki DC Park 1 (Sandbox)",
    country: "FI",
    city: "Helsinki",
    latitude: 60.169855,
    longitude: 24.938379,
    network_zone: "eu-central",
  },
];

const SERVER_TYPES = [
  {
    id: 1,
    name: "cx22",
    description: "CX22 · Shared x86",
    cores: 2,
    memory: 4,
    disk: 40,
    architecture: "x86",
    cpu_type: "shared",
    hourly: "0.0068",
    monthly: "4.3500",
  },
  {
    id: 2,
    name: "cx32",
    description: "CX32 · Shared x86",
    cores: 4,
    memory: 8,
    disk: 80,
    architecture: "x86",
    cpu_type: "shared",
    hourly: "0.0124",
    monthly: "7.5900",
  },
  {
    id: 3,
    name: "cax11",
    description: "CAX11 · Shared ARM64",
    cores: 2,
    memory: 4,
    disk: 40,
    architecture: "arm",
    cpu_type: "shared",
    hourly: "0.0058",
    monthly: "3.7900",
  },
  {
    id: 4,
    name: "cpx31",
    description: "CPX31 · Shared AMD",
    cores: 4,
    memory: 8,
    disk: 160,
    architecture: "x86",
    cpu_type: "shared",
    hourly: "0.0235",
    monthly: "14.4900",
  },
  {
    id: 5,
    name: "ccx13",
    description: "CCX13 · Dedicated vCPU",
    cores: 2,
    memory: 8,
    disk: 80,
    architecture: "x86",
    cpu_type: "dedicated",
    hourly: "0.0222",
    monthly: "13.9900",
  },
];

const SYSTEM_IMAGES = [
  {
    id: 1001,
    type: "system",
    status: "available",
    name: "ubuntu-24.04",
    description: "Ubuntu 24.04 LTS (Sandbox)",
    os_flavor: "ubuntu",
    os_version: "24.04",
    architecture: "x86",
    labels: {},
    created: "2026-01-01T00:00:00+00:00",
  },
  {
    id: 1002,
    type: "system",
    status: "available",
    name: "debian-12",
    description: "Debian 12 Bookworm (Sandbox)",
    os_flavor: "debian",
    os_version: "12",
    architecture: "x86",
    labels: {},
    created: "2026-01-01T00:00:00+00:00",
  },
  {
    id: 1003,
    type: "system",
    status: "available",
    name: "rocky-9",
    description: "Rocky Linux 9 (Sandbox)",
    os_flavor: "rocky",
    os_version: "9",
    architecture: "x86",
    labels: {},
    created: "2026-01-01T00:00:00+00:00",
  },
];

const ok = (body: unknown, status = 200): Reply => ({ status, body });
const err = (status: number, code: string, message: string): Reply => ({
  status,
  body: { error: { code, message, details: null } },
});
const notFound = (): Reply => err(404, "not_found", "resource not found");
const iso = (ms: number) => new Date(ms).toISOString();

function parseLabels(raw: unknown): Record<string, string> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof val === "string") out[k] = val;
  }
  return out;
}

function storedLabels(row: Doc<"simResources">): Record<string, string> {
  try {
    return JSON.parse(row.labelsJson) as Record<string, string>;
  } catch {
    return {};
  }
}

function matchesSelector(
  labels: Record<string, string>,
  selector: string | undefined,
): boolean {
  if (!selector) return true;
  return selector.split(",").every((term) => {
    const m = /^([^=!]+)==?(.*)$/.exec(term.trim());
    if (!m) return false;
    return labels[m[1] as string] === m[2];
  });
}

function paginate<T>(
  key: string,
  items: T[],
  queryParams: Record<string, string>,
): Reply {
  const per = Math.min(Math.max(Number(queryParams.per_page) || 25, 1), 50);
  const pageNum = Math.max(Number(queryParams.page) || 1, 1);
  const last = Math.max(Math.ceil(items.length / per), 1);
  return ok({
    [key]: items.slice((pageNum - 1) * per, pageNum * per),
    meta: {
      pagination: {
        page: pageNum,
        per_page: per,
        previous_page: pageNum > 1 ? pageNum - 1 : null,
        next_page: pageNum < last ? pageNum + 1 : null,
        last_page: last,
        total_entries: items.length,
      },
    },
  });
}

function makeAction(id: number, command: string, now: number) {
  return {
    id,
    command,
    status: "success",
    progress: 100,
    started: iso(now),
    finished: iso(now),
    resources: [],
    error: null,
  };
}

function ipv4For(simId: number): string {
  return `100.${64 + ((simId >> 16) & 63)}.${(simId >> 8) & 255}.${simId & 255 || 1}`;
}

async function nextSimId(ctx: MutationCtx): Promise<number> {
  const row = await ctx.db
    .query("simCounters")
    .withIndex("by_key", (q) => q.eq("key", "nextId"))
    .unique();
  if (!row) {
    await ctx.db.insert("simCounters", { key: "nextId", value: 101 });
    return 100;
  }
  await ctx.db.patch(row._id, { value: row.value + 1 });
  return row.value;
}

function renderServer(row: Doc<"simResources">) {
  const loc = LOCATIONS.find((l) => l.name === row.location) ?? LOCATIONS[0];
  const st =
    SERVER_TYPES.find((t) => t.name === row.serverType) ?? SERVER_TYPES[0];
  return {
    id: row.simId,
    name: row.name,
    status: row.status,
    created: iso(row.createdAt),
    labels: storedLabels(row),
    location: loc,
    datacenter: { id: loc.id, name: `${loc.name}-dc14`, location: loc },
    server_type: {
      id: st.id,
      name: st.name,
      description: st.description,
      cores: st.cores,
      memory: st.memory,
      disk: st.disk,
      architecture: st.architecture,
      cpu_type: st.cpu_type,
    },
    public_net: {
      ipv4: row.ipv4
        ? { id: row.simId + 5000, ip: row.ipv4, blocked: false }
        : null,
      ipv6: {
        id: row.simId + 6000,
        ip: `2001:db8:${row.simId}::/64`,
        blocked: false,
      },
    },
  };
}

function renderPrimaryIp(row: Doc<"simResources">) {
  const loc = LOCATIONS.find((l) => l.name === row.location) ?? LOCATIONS[0];
  return {
    id: row.simId,
    name: row.name,
    ip: row.ipv4 ?? ipv4For(row.simId),
    type: "ipv4",
    assignee_id: row.assigneeId ?? null,
    assignee_type: "server",
    auto_delete: false,
    blocked: false,
    created: iso(row.createdAt),
    datacenter: { id: loc.id, name: `${loc.name}-dc14`, location: loc },
    location: loc,
    labels: storedLabels(row),
  };
}

function renderFirewall(row: Doc<"simResources">) {
  let rules: unknown[] = [];
  if (row.rulesJson) {
    try {
      rules = JSON.parse(row.rulesJson) as unknown[];
    } catch {
      rules = [];
    }
  }
  return {
    id: row.simId,
    name: row.name,
    labels: storedLabels(row),
    created: iso(row.createdAt),
    rules,
    applied_to: [],
  };
}

function renderSshKey(row: Doc<"simResources">) {
  return {
    id: row.simId,
    name: row.name,
    fingerprint: `sim:${row.simId.toString(16).padStart(8, "0")}`,
    public_key: row.publicKey ?? "",
    labels: storedLabels(row),
    created: iso(row.createdAt),
  };
}

function renderImage(row: Doc<"simResources">) {
  return {
    id: row.simId,
    type: "snapshot",
    status: row.status,
    name: row.name,
    description: row.name,
    os_flavor: "ubuntu",
    os_version: "24.04",
    architecture: "x86",
    labels: storedLabels(row),
    created: iso(row.createdAt),
  };
}

function serverTypeJson(t: (typeof SERVER_TYPES)[number]) {
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    cores: t.cores,
    memory: t.memory,
    disk: t.disk,
    architecture: t.architecture,
    cpu_type: t.cpu_type,
    deprecated: false,
    locations: LOCATIONS.map((l) => ({
      id: l.id,
      name: l.name,
      deprecation: null,
    })),
    prices: LOCATIONS.map((l) => ({
      location: l.name,
      price_hourly: { net: t.hourly, gross: t.hourly },
      price_monthly: { net: t.monthly, gross: t.monthly },
    })),
  };
}

function parseId(seg: string | undefined): number | null {
  if (!seg || !/^[1-9]\d{0,15}$/.test(seg)) return null;
  const n = Number(seg);
  return Number.isSafeInteger(n) ? n : null;
}

export const handleRequest = internalMutation({
  args: {
    method: v.string(),
    path: v.array(v.string()),
    query: v.record(v.string(), v.string()),
    body: v.any(),
  },
  returns: v.object({ status: v.number(), body: v.any() }),
  handler: async (ctx, { method, path, query: q, body }) => {
    const now = Date.now();
    const [collection, seg1, seg2, seg3] = path;
    const b = (typeof body === "object" && body !== null ? body : {}) as Json;

    // Catalog & metadata
    if (method === "GET" && collection === "locations") {
      return paginate("locations", LOCATIONS, q);
    }
    if (method === "GET" && collection === "server_types") {
      return paginate("server_types", SERVER_TYPES.map(serverTypeJson), q);
    }
    if (method === "GET" && collection === "pricing") {
      return ok({
        pricing: {
          currency: "EUR",
          vat_rate: "0.00",
          server_types: SERVER_TYPES.map((t) => ({
            id: t.id,
            name: t.name,
            prices: serverTypeJson(t).prices,
          })),
        },
      });
    }

    // Images (system + user snapshots)
    if (collection === "images") {
      if (method === "GET" && !seg1) {
        if (q.type === "system") {
          const filtered = SYSTEM_IMAGES.filter(
            (img) => !q.name || img.name === q.name,
          );
          return paginate("images", filtered, q);
        }
        const snaps = await ctx.db
          .query("simResources")
          .withIndex("by_kind", (idx) => idx.eq("kind", "image"))
          .collect();
        const filtered = snaps
          .filter((r) => matchesSelector(storedLabels(r), q.label_selector))
          .map(renderImage);
        return paginate("images", filtered, q);
      }
      const id = parseId(seg1);
      if (id === null) return notFound();
      const row = await ctx.db
        .query("simResources")
        .withIndex("by_kind_simId", (idx) =>
          idx.eq("kind", "image").eq("simId", id),
        )
        .unique();
      if (!row) return notFound();
      if (method === "GET") return ok({ image: renderImage(row) });
      if (method === "PUT") {
        const nextLabels = b.labels ? parseLabels(b.labels) : storedLabels(row);
        await ctx.db.patch(row._id, {
          labelsJson: JSON.stringify(nextLabels),
          ...(typeof b.description === "string" ? { name: b.description } : {}),
        });
        const updated = await ctx.db.get(row._id);
        return ok({ image: renderImage(updated ?? row) });
      }
      if (method === "DELETE") {
        await ctx.db.delete(row._id);
        return ok(null, 204);
      }
    }

    // Servers
    if (collection === "servers") {
      if (method === "GET" && !seg1) {
        const rows = await ctx.db
          .query("simResources")
          .withIndex("by_kind", (idx) => idx.eq("kind", "server"))
          .collect();
        const filtered = rows
          .filter((r) => matchesSelector(storedLabels(r), q.label_selector))
          .filter((r) => !q.name || r.name === q.name)
          .map(renderServer);
        return paginate("servers", filtered, q);
      }
      if (method === "POST" && !seg1) {
        const name = typeof b.name === "string" ? b.name : "sandbox-srv";
        const existing = await ctx.db
          .query("simResources")
          .withIndex("by_kind", (idx) => idx.eq("kind", "server"))
          .collect();
        if (existing.some((r) => r.name === name)) {
          return err(409, "uniqueness_error", "server name already exists");
        }
        const simId = await nextSimId(ctx);
        const location = typeof b.location === "string" ? b.location : "fsn1";
        const serverType =
          typeof b.server_type === "string" ? b.server_type : "cx22";
        let ipv4 = ipv4For(simId);
        const pubNet =
          typeof b.public_net === "object" && b.public_net !== null
            ? (b.public_net as Json)
            : null;
        if (pubNet && typeof pubNet.ipv4 === "number") {
          const ipRow = await ctx.db
            .query("simResources")
            .withIndex("by_kind_simId", (idx) =>
              idx.eq("kind", "primary_ip").eq("simId", pubNet.ipv4 as number),
            )
            .unique();
          if (ipRow?.ipv4) {
            ipv4 = ipRow.ipv4;
            await ctx.db.patch(ipRow._id, { assigneeId: simId });
          }
        }
        const docId = await ctx.db.insert("simResources", {
          simId,
          kind: "server",
          name,
          location,
          serverType,
          status: "running",
          ipv4,
          labelsJson: JSON.stringify(parseLabels(b.labels)),
          createdAt: now,
        });
        const created = await ctx.db.get(docId);
        return ok(
          {
            server: renderServer(created as Doc<"simResources">),
            action: makeAction(simId, "create_server", now),
          },
          201,
        );
      }
      const id = parseId(seg1);
      if (id === null) return notFound();
      const row = await ctx.db
        .query("simResources")
        .withIndex("by_kind_simId", (idx) =>
          idx.eq("kind", "server").eq("simId", id),
        )
        .unique();
      if (!row) return notFound();

      if (method === "GET" && !seg2) return ok({ server: renderServer(row) });
      if (method === "PUT" && !seg2) {
        const nextLabels = b.labels ? parseLabels(b.labels) : storedLabels(row);
        await ctx.db.patch(row._id, {
          labelsJson: JSON.stringify(nextLabels),
          ...(typeof b.name === "string" ? { name: b.name } : {}),
        });
        const updated = await ctx.db.get(row._id);
        return ok({ server: renderServer(updated ?? row) });
      }
      if (method === "DELETE" && !seg2) {
        await ctx.db.delete(row._id);
        return ok({ action: makeAction(id, "delete_server", now) });
      }
      if (method === "POST" && seg2 === "actions") {
        if (seg3 === "poweron") {
          await ctx.db.patch(row._id, { status: "running" });
          return ok({ action: makeAction(id, "start_server", now) }, 201);
        }
        if (seg3 === "shutdown" || seg3 === "poweroff") {
          await ctx.db.patch(row._id, { status: "off" });
          return ok({ action: makeAction(id, "stop_server", now) }, 201);
        }
        if (seg3 === "reboot") {
          await ctx.db.patch(row._id, { status: "running" });
          return ok({ action: makeAction(id, "reboot_server", now) }, 201);
        }
        if (seg3 === "create_image") {
          const imgSimId = await nextSimId(ctx);
          const desc =
            typeof b.description === "string"
              ? b.description
              : `${row.name}-snapshot`;
          const docId = await ctx.db.insert("simResources", {
            simId: imgSimId,
            kind: "image",
            name: desc,
            location: row.location,
            status: "available",
            labelsJson: JSON.stringify(parseLabels(b.labels)),
            createdAt: now,
          });
          const img = await ctx.db.get(docId);
          return ok(
            {
              image: renderImage(img as Doc<"simResources">),
              action: makeAction(imgSimId, "create_image", now),
            },
            201,
          );
        }
      }
    }

    // Primary IPs
    if (collection === "primary_ips") {
      if (method === "GET" && !seg1) {
        const rows = await ctx.db
          .query("simResources")
          .withIndex("by_kind", (idx) => idx.eq("kind", "primary_ip"))
          .collect();
        const filtered = rows
          .filter((r) => matchesSelector(storedLabels(r), q.label_selector))
          .map(renderPrimaryIp);
        return paginate("primary_ips", filtered, q);
      }
      if (method === "POST" && !seg1) {
        const simId = await nextSimId(ctx);
        const name = typeof b.name === "string" ? b.name : `sim-ip-${simId}`;
        const location =
          typeof b.location === "string"
            ? b.location
            : typeof b.datacenter === "string"
              ? b.datacenter.split("-")[0] || "fsn1"
              : "fsn1";
        const docId = await ctx.db.insert("simResources", {
          simId,
          kind: "primary_ip",
          name,
          location,
          status: "available",
          ipv4: ipv4For(simId),
          labelsJson: JSON.stringify(parseLabels(b.labels)),
          createdAt: now,
        });
        const created = await ctx.db.get(docId);
        return ok(
          {
            primary_ip: renderPrimaryIp(created as Doc<"simResources">),
            action: makeAction(simId, "create_primary_ip", now),
          },
          201,
        );
      }
      const id = parseId(seg1);
      if (id === null) return notFound();
      const row = await ctx.db
        .query("simResources")
        .withIndex("by_kind_simId", (idx) =>
          idx.eq("kind", "primary_ip").eq("simId", id),
        )
        .unique();
      if (!row) return notFound();
      if (method === "GET" && !seg2)
        return ok({ primary_ip: renderPrimaryIp(row) });
      if (method === "PUT" && !seg2) {
        const nextLabels = b.labels ? parseLabels(b.labels) : storedLabels(row);
        await ctx.db.patch(row._id, { labelsJson: JSON.stringify(nextLabels) });
        const updated = await ctx.db.get(row._id);
        return ok({ primary_ip: renderPrimaryIp(updated ?? row) });
      }
      if (method === "DELETE" && !seg2) {
        await ctx.db.delete(row._id);
        return ok(null, 204);
      }
      if (method === "POST" && seg2 === "actions") {
        if (seg3 === "assign" && typeof b.assignee_id === "number") {
          await ctx.db.patch(row._id, { assigneeId: b.assignee_id });
          return ok({ action: makeAction(id, "assign_primary_ip", now) }, 201);
        }
        if (seg3 === "unassign") {
          await ctx.db.patch(row._id, { assigneeId: undefined });
          return ok(
            { action: makeAction(id, "unassign_primary_ip", now) },
            201,
          );
        }
      }
    }

    // Firewalls
    if (collection === "firewalls") {
      if (method === "GET" && !seg1) {
        const rows = await ctx.db
          .query("simResources")
          .withIndex("by_kind", (idx) => idx.eq("kind", "firewall"))
          .collect();
        const filtered = rows
          .filter((r) => matchesSelector(storedLabels(r), q.label_selector))
          .map(renderFirewall);
        return paginate("firewalls", filtered, q);
      }
      if (method === "POST" && !seg1) {
        const simId = await nextSimId(ctx);
        const name = typeof b.name === "string" ? b.name : `sim-fw-${simId}`;
        const docId = await ctx.db.insert("simResources", {
          simId,
          kind: "firewall",
          name,
          status: "present",
          labelsJson: JSON.stringify(parseLabels(b.labels)),
          rulesJson: JSON.stringify(Array.isArray(b.rules) ? b.rules : []),
          createdAt: now,
        });
        const created = await ctx.db.get(docId);
        return ok(
          {
            firewall: renderFirewall(created as Doc<"simResources">),
            actions: [makeAction(simId, "create_firewall", now)],
          },
          201,
        );
      }
      const id = parseId(seg1);
      if (id === null) return notFound();
      const row = await ctx.db
        .query("simResources")
        .withIndex("by_kind_simId", (idx) =>
          idx.eq("kind", "firewall").eq("simId", id),
        )
        .unique();
      if (!row) return notFound();
      if (method === "GET" && !seg2)
        return ok({ firewall: renderFirewall(row) });
      if (method === "PUT" && !seg2) {
        const nextLabels = b.labels ? parseLabels(b.labels) : storedLabels(row);
        await ctx.db.patch(row._id, { labelsJson: JSON.stringify(nextLabels) });
        const updated = await ctx.db.get(row._id);
        return ok({ firewall: renderFirewall(updated ?? row) });
      }
      if (method === "DELETE" && !seg2) {
        await ctx.db.delete(row._id);
        return ok(null, 204);
      }
      if (method === "POST" && seg2 === "actions" && seg3 === "set_rules") {
        await ctx.db.patch(row._id, {
          rulesJson: JSON.stringify(Array.isArray(b.rules) ? b.rules : []),
        });
        return ok(
          { actions: [makeAction(id, "set_firewall_rules", now)] },
          201,
        );
      }
    }

    // SSH Keys
    if (collection === "ssh_keys") {
      if (method === "GET" && !seg1) {
        const rows = await ctx.db
          .query("simResources")
          .withIndex("by_kind", (idx) => idx.eq("kind", "ssh_key"))
          .collect();
        const filtered = rows
          .filter((r) => matchesSelector(storedLabels(r), q.label_selector))
          .map(renderSshKey);
        return paginate("ssh_keys", filtered, q);
      }
      if (method === "POST" && !seg1) {
        const simId = await nextSimId(ctx);
        const name = typeof b.name === "string" ? b.name : `sim-key-${simId}`;
        const docId = await ctx.db.insert("simResources", {
          simId,
          kind: "ssh_key",
          name,
          status: "present",
          publicKey: typeof b.public_key === "string" ? b.public_key : "",
          labelsJson: JSON.stringify(parseLabels(b.labels)),
          createdAt: now,
        });
        const created = await ctx.db.get(docId);
        return ok(
          { ssh_key: renderSshKey(created as Doc<"simResources">) },
          201,
        );
      }
      const id = parseId(seg1);
      if (id === null) return notFound();
      const row = await ctx.db
        .query("simResources")
        .withIndex("by_kind_simId", (idx) =>
          idx.eq("kind", "ssh_key").eq("simId", id),
        )
        .unique();
      if (!row) return notFound();
      if (method === "GET") return ok({ ssh_key: renderSshKey(row) });
      if (method === "PUT") {
        const nextLabels = b.labels ? parseLabels(b.labels) : storedLabels(row);
        await ctx.db.patch(row._id, { labelsJson: JSON.stringify(nextLabels) });
        const updated = await ctx.db.get(row._id);
        return ok({ ssh_key: renderSshKey(updated ?? row) });
      }
      if (method === "DELETE") {
        await ctx.db.delete(row._id);
        return ok(null, 204);
      }
    }

    return notFound();
  },
});

export const route = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const prefix = "/sim/hetzner/v1/";
  if (!url.pathname.startsWith(prefix)) {
    return new Response(null, { status: 404 });
  }
  const rest = url.pathname.slice(prefix.length).split("/").filter(Boolean);

  let body: unknown = {};
  if (request.method === "POST" || request.method === "PUT") {
    const text = await request.text();
    if (text.trim()) {
      try {
        body = JSON.parse(text);
      } catch {
        return Response.json(
          { error: { code: "json_error", message: "invalid JSON" } },
          { status: 400 },
        );
      }
    }
  }

  const reply = await ctx.runMutation(internal.sim.hetzner.handleRequest, {
    method: request.method,
    path: rest,
    query: Object.fromEntries(url.searchParams),
    body,
  });

  if (reply.status === 204 || reply.body === null) {
    return new Response(null, { status: reply.status });
  }
  return Response.json(reply.body, { status: reply.status });
});

/**
 * Seeds a realistic unmanaged server in the local Sandbox cloud so users can test
 * `convex-fleet`'s `adopt()` workflow immediately without real cloud accounts.
 */
export const seedUnmanagedServer = mutation({
  args: {
    name: v.optional(v.string()),
    location: v.optional(v.string()),
    serverType: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const simId = await nextSimId(ctx);
    const name = args.name?.trim() || `legacy-worker-${simId}`;
    await ctx.db.insert("simResources", {
      simId,
      kind: "server",
      name,
      location: args.location ?? "fsn1",
      serverType: args.serverType ?? "cx22",
      status: "running",
      ipv4: ipv4For(simId),
      labelsJson: JSON.stringify({ env: "sandbox-legacy" }),
      createdAt: Date.now(),
    });
    return { simId, name };
  },
});

/**
 * Simulates an out-of-band console deletion in the Sandbox cloud so users can test
 * wake-time reconciliation and `Observed.missingSince` drift detection.
 */
export const simulateExternalDelete = mutation({
  args: { simId: v.number() },
  handler: async (ctx, { simId }) => {
    const row = await ctx.db
      .query("simResources")
      .withIndex("by_kind_simId", (idx) =>
        idx.eq("kind", "server").eq("simId", simId),
      )
      .unique();
    if (row) {
      await ctx.db.delete(row._id);
      return true;
    }
    return false;
  },
});

export const listSandboxCloudResources = query({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("simResources").collect();
  },
});

export const resetSandbox = mutation({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("simResources").collect();
    for (const r of rows) {
      await ctx.db.delete(r._id);
    }
  },
});
