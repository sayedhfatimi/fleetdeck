/// <reference types="vite/client" />

import { register as registerFleet } from "@sayedhfatimi/convex-fleet/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { sshPublicKeysFor } from "./sshKeys";

const modules = import.meta.glob("./**/*.ts");

const ED = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEd me@laptop";
const RSA = "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQ work@laptop";
const OP = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOnePassword 1password";

const keySets = [
  { name: "personal", publicKeys: [ED] },
  { name: "work", publicKeys: [RSA, OP] },
  { name: "unused", publicKeys: ["ssh-ed25519 AAAAUnused x"] },
];

describe("sshPublicKeysFor", () => {
  it("takes the key sets materialised on the server's account", () => {
    const keys = sshPublicKeysFor(
      { account: "hetzner" },
      {
        inline: false,
        keySets,
        keyRows: [
          { account: "hetzner", group: "work", status: "created" },
          { account: "hetzner", group: "work", status: "created" },
          { account: "aws", group: "personal", status: "created" },
        ],
      },
    );
    expect(keys).toEqual([RSA, OP]);
  });

  it("offers no keys for an adopted server: FleetDeck didn't put its keys on", () => {
    const keys = sshPublicKeysFor(
      { account: "hetzner", adopted: true },
      {
        inline: false,
        keySets,
        keyRows: [{ account: "hetzner", group: "work", status: "created" }],
      },
    );
    expect(keys).toEqual([]);
    expect(
      sshPublicKeysFor(
        { account: "gcp", adopted: true },
        { inline: true, keySets, keyRows: [] },
      ),
    ).toEqual([]);
  });

  it("ignores deleted, failed and ungrouped key rows", () => {
    const keys = sshPublicKeysFor(
      { account: "hetzner" },
      {
        inline: false,
        keySets,
        keyRows: [
          { account: "hetzner", group: "work", status: "deleted" },
          { account: "hetzner", group: "personal", status: "failed" },
          { account: "hetzner", status: "created" },
        ],
      },
    );
    expect(keys).toEqual([]);
  });

  it("uses every declared key where the provider inlines keys", () => {
    const keys = sshPublicKeysFor(
      { account: "gcp" },
      { inline: true, keySets: keySets.slice(0, 2), keyRows: [] },
    );
    expect(keys).toEqual([ED, RSA, OP]);
  });

  it("takes exactly the server's own key sets once convex-fleet returns them", () => {
    const keys = sshPublicKeysFor(
      { account: "hetzner", keySetNames: ["personal"] },
      {
        inline: false,
        keySets,
        // Another create on the account used "work": not this server's.
        keyRows: [{ account: "hetzner", group: "work", status: "created" }],
      },
    );
    expect(keys).toEqual([ED]);
  });

  it("takes exactly the server's own key sets on inline-key providers too", () => {
    const keys = sshPublicKeysFor(
      { account: "gcp", keySetNames: ["work"] },
      { inline: true, keySets, keyRows: [] },
    );
    expect(keys).toEqual([RSA, OP]);
  });

  it("skips a named key set FleetDeck no longer declares", () => {
    const keys = sshPublicKeysFor(
      { account: "hetzner", keySetNames: ["gone", "personal"] },
      {
        inline: false,
        keySets,
        keyRows: [{ account: "hetzner", group: "work", status: "created" }],
      },
    );
    expect(keys).toEqual([ED]);
    expect(
      sshPublicKeysFor(
        { account: "hetzner", keySetNames: ["gone"] },
        {
          inline: false,
          keySets,
          keyRows: [{ account: "hetzner", group: "work", status: "created" }],
        },
      ),
    ).toEqual([]);
  });

  it("still offers no keys for an adopted server, whatever it names", () => {
    expect(
      sshPublicKeysFor(
        { account: "hetzner", adopted: true, keySetNames: ["work"] },
        { inline: false, keySets, keyRows: [] },
      ),
    ).toEqual([]);
  });

  it("drops duplicate keys whatever their comment", () => {
    const keys = sshPublicKeysFor(
      { account: "linode" },
      {
        inline: true,
        keySets: [
          { name: "a", publicKeys: [ED] },
          {
            name: "b",
            publicKeys: ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEd x"],
          },
        ],
        keyRows: [],
      },
    );
    expect(keys).toEqual([ED]);
  });
});

describe("servers.sshPublicKeys", () => {
  it("returns no keys for an unknown server", async () => {
    const t = convexTest(schema, modules);
    registerFleet(t, "fleet");
    await t.mutation(api.settings.ensureInitialized, {});
    const keys = await t.query(api.servers.sshPublicKeys, { id: "nope" });
    expect(keys).toEqual([]);
  });

  it("returns the key sets the server was launched with", async () => {
    const t = convexTest(schema, modules);
    registerFleet(t, "fleet");
    await t.mutation(api.settings.ensureInitialized, {});
    await t.mutation(api.settings.updateDeckSettings, { sandboxMode: true });
    await t.mutation(api.infrastructure.saveKeySet, {
      name: "personal",
      publicKeys: [ED],
    });
    await t.mutation(api.infrastructure.saveKeySet, {
      name: "work",
      publicKeys: [RSA, OP],
    });
    const id = await t.mutation(api.servers.createServer, {
      name: "web-1",
      mode: "direct",
      account: "sandbox",
      location: "fsn1",
      serverType: "cx22",
      imageBase: "ubuntu-24.04",
      keySets: ["work"],
    });
    const keys = await t.query(api.servers.sshPublicKeys, { id });
    expect(keys).toEqual([RSA, OP]);
  });
});
