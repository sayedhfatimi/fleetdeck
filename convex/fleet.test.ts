/// <reference types="vite/client" />

import { register as registerFleet } from "@sayedhfatimi/convex-fleet/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import { fleetOptionsFromState, type HydratedDeckState } from "./fleet";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

function stateWith(
  settings: Partial<NonNullable<HydratedDeckState["settings"]>>,
): HydratedDeckState {
  return {
    settings: {
      fleetId: "fd123456",
      bootDeadline: "20m",
      ...settings,
    } as NonNullable<HydratedDeckState["settings"]>,
    providers: [],
    regions: [],
    firewalls: [],
    keySets: [],
  };
}

describe("fleetOptionsFromState: the booted signal", () => {
  it("declares no bootUrlBase without a public callback URL, so no boot token or deadline is made", () => {
    expect(fleetOptionsFromState(stateWith({})).bootUrlBase).toBeUndefined();
    expect(
      fleetOptionsFromState(stateWith({ bootCallbackUrl: "  " })).bootUrlBase,
    ).toBeUndefined();
    expect(
      fleetOptionsFromState({ ...stateWith({}), settings: null }).bootUrlBase,
    ).toBeUndefined();
  });

  it("declares the public callback URL as bootUrlBase when one is set", () => {
    expect(
      fleetOptionsFromState(stateWith({ bootCallbackUrl: "https://h.ts.net/" }))
        .bootUrlBase,
    ).toBe("https://h.ts.net/fleet/booted");
    expect(
      fleetOptionsFromState(
        stateWith({ bootCallbackUrl: "https://h.ts.net/fleet/booted" }),
      ).bootUrlBase,
    ).toBe("https://h.ts.net/fleet/booted");
  });

  it("keeps the boot deadline setting, which servers armed earlier still use", () => {
    expect(fleetOptionsFromState(stateWith({})).bootDeadline).toBe("20m");
  });
});

describe("renderBootScript", () => {
  const nullArgs = {
    id: "row1",
    tenant: null,
    bootedUrl: null,
    bootToken: null,
    params: {},
  };

  async function backend(bootCallbackUrl: string | null) {
    const t = convexTest(schema, modules);
    registerFleet(t, "fleet");
    await t.mutation(api.settings.ensureInitialized, {});
    await t.mutation(api.settings.updateDeckSettings, { bootCallbackUrl });
    return t;
  }

  it("renders the template with no phone-home for the null boot args sent without a bootUrlBase", async () => {
    const t = await backend(null);
    const script = await t.query(internal.fleet.renderBootScript, nullArgs);
    expect(script).toBe("#cloud-config\npackage_update: false\n");
  });

  it("never writes a phone-home to a null URL, even with a callback URL set", async () => {
    const t = await backend("https://h.ts.net");
    const script = await t.query(internal.fleet.renderBootScript, nullArgs);
    expect(script).not.toContain("curl");
    expect(script).not.toContain("null");
  });

  it("appends the phone-home when a public callback URL and a token are given", async () => {
    const t = await backend("https://h.ts.net");
    const script = await t.query(internal.fleet.renderBootScript, {
      ...nullArgs,
      bootedUrl: "https://h.ts.net/fleet/booted",
      bootToken: "tok",
    });
    expect(script).toContain(
      'curl -fsS -X POST \\"https://h.ts.net/fleet/booted\\" -H \\"Authorization: Bearer tok\\"',
    );
  });
});
