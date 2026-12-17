/// <reference types="vite/client" />

import { register as registerFleet } from "@sayedhfatimi/convex-fleet/test";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./_generated/api";
import { routeFetchToSandbox, runUntil } from "./sandboxFetch.testing";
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
  it("takes exactly the server's own key sets", () => {
    expect(sshPublicKeysFor({ keySetNames: ["personal"] }, keySets)).toEqual([
      ED,
    ]);
    expect(sshPublicKeysFor({ keySetNames: ["work"] }, keySets)).toEqual([
      RSA,
      OP,
    ]);
  });

  it("offers no keys for a server launched with no key sets", () => {
    expect(sshPublicKeysFor({}, keySets)).toEqual([]);
  });

  it("offers no keys for an adopted server: FleetDeck didn't put its keys on", () => {
    expect(sshPublicKeysFor({ adopted: true }, keySets)).toEqual([]);
    expect(
      sshPublicKeysFor({ adopted: true, keySetNames: ["work"] }, keySets),
    ).toEqual([]);
  });

  it("skips a named key set FleetDeck no longer declares", () => {
    expect(
      sshPublicKeysFor({ keySetNames: ["gone", "personal"] }, keySets),
    ).toEqual([ED]);
    expect(sshPublicKeysFor({ keySetNames: ["gone"] }, keySets)).toEqual([]);
  });

  it("drops duplicate keys whatever their comment", () => {
    const keys = sshPublicKeysFor({ keySetNames: ["a", "b"] }, [
      { name: "a", publicKeys: [ED] },
      { name: "b", publicKeys: ["ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEd x"] },
    ]);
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

  describe("with the sandbox provider running", () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it("offers no keys for a server launched with no key sets, even with another launch's key set on its account", async () => {
      vi.useFakeTimers();
      const t = convexTest(schema, modules);
      registerFleet(t, "fleet");
      const stop = routeFetchToSandbox(t);
      try {
        await t.mutation(api.settings.ensureInitialized, {});
        await t.mutation(api.settings.updateDeckSettings, {
          sandboxMode: true,
        });
        await t.mutation(api.infrastructure.saveKeySet, {
          name: "work",
          publicKeys: [RSA, OP],
        });
        const launch = (name: string, keySets?: string[]) =>
          t.mutation(api.servers.createServer, {
            name,
            mode: "direct",
            account: "sandbox",
            location: "fsn1",
            serverType: "cx22",
            imageBase: "ubuntu-24.04",
            ...(keySets ? { keySets } : {}),
          });
        // A launch with "work" puts that key set on the sandbox account.
        const keyed = await launch("keyed", ["work"]);
        const bare = await launch("bare");
        for (const id of [keyed, bare]) {
          const r = await runUntil(t, id, (x) => x?.status === "created");
          expect(r?.status).toBe("created");
        }
        expect(await t.query(api.servers.sshPublicKeys, { id: keyed })).toEqual(
          [RSA, OP],
        );
        expect(await t.query(api.servers.sshPublicKeys, { id: bare })).toEqual(
          [],
        );
      } finally {
        await stop();
      }
    });
  });
});
