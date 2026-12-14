import type { AdoptReport } from "@sayedhfatimi/convex-fleet";
import { describe, expect, it, vi } from "vitest";
import {
  createAdoptionWatchStore,
  describeAdoptResult,
  describeAdoptStart,
} from "./adoptionToasts";

function report(over: Partial<AdoptReport>): AdoptReport {
  return {
    runId: "run1",
    account: "hetzner",
    kind: "server",
    startedAt: 1,
    finishedAt: 2,
    adopted: 0,
    noCarrier: 0,
    skipped: 0,
    pending: 0,
    findings: [],
    more: false,
    ...over,
  };
}

const finding = (
  providerId: string,
  action: "adopted" | "noCarrier" | "skipped",
) => ({ providerId, action, reason: action, at: 1 });

describe("describeAdoptStart", () => {
  it("names the kind and account", () => {
    expect(describeAdoptStart({ kind: "sshKey", account: "hetzner" })).toEqual({
      tone: "info",
      title: "Adopting SSH keys on Hetzner Cloud",
      description: "You'll get a notice here when the run finishes.",
    });
  });
});

describe("describeAdoptResult", () => {
  it("is undefined while the run is still going", () => {
    expect(describeAdoptResult(report({ finishedAt: undefined }))).toBe(
      undefined,
    );
  });

  it("reports what was adopted, by provider id", () => {
    const r = report({
      adopted: 4,
      findings: ["11", "12", "13", "14"].map((id) => finding(id, "adopted")),
    });
    expect(describeAdoptResult(r)).toEqual({
      tone: "success",
      title: "Adopted 4 servers on Hetzner Cloud",
      description: "Provider IDs 11, 12, 13 and 1 more",
    });
  });

  it("counts adopted resources it couldn't tag as adopted, with a warning", () => {
    const r = report({
      kind: "firewall",
      adopted: 1,
      noCarrier: 1,
      findings: [finding("a", "adopted"), finding("b", "noCarrier")],
    });
    expect(describeAdoptResult(r)).toEqual({
      tone: "warning",
      title: "Adopted 2 firewalls on Hetzner Cloud",
      description:
        "Provider IDs a, b. 1 couldn't be tagged with your Fleet ID, so FleetDeck won't delete it until it is.",
    });
  });

  it("says when nothing matched", () => {
    expect(describeAdoptResult(report({ kind: "image" }))).toEqual({
      tone: "warning",
      title: "No images matched on Hetzner Cloud",
      description: "Nothing was adopted. Check the name prefix, IDs or label.",
    });
  });

  it("says when matches were all skipped", () => {
    expect(describeAdoptResult(report({ skipped: 2 }))?.description).toBe(
      "2 matched but were skipped (another fleet's, already registered, or gone).",
    );
  });

  it("reports the run's failure", () => {
    expect(
      describeAdoptResult(
        report({ failure: "CREDENTIALS: token refused", finishedAt: 3 }),
      ),
    ).toEqual({
      tone: "error",
      title: "Adoption failed on Hetzner Cloud",
      description: "CREDENTIALS: token refused",
    });
  });

  it("leaves the ids out when the report lists none", () => {
    expect(describeAdoptResult(report({ adopted: 2 }))).toEqual({
      tone: "success",
      title: "Adopted 2 servers on Hetzner Cloud",
    });
  });

  it("singular kind for one", () => {
    const r = report({
      kind: "reservedIp",
      adopted: 1,
      findings: [finding("ip1", "adopted")],
    });
    expect(describeAdoptResult(r)?.title).toBe(
      "Adopted 1 reserved IP on Hetzner Cloud",
    );
  });
});

describe("createAdoptionWatchStore", () => {
  it("adds, lists and removes watched runs and notifies listeners", () => {
    const store = createAdoptionWatchStore();
    const listener = vi.fn();
    const off = store.subscribe(listener);
    store.add("run1");
    store.add("run1");
    store.add("run2");
    expect(store.list()).toEqual(["run1", "run2"]);
    store.remove("run1");
    expect(store.list()).toEqual(["run2"]);
    expect(listener).toHaveBeenCalledTimes(3);
    off();
    store.remove("run2");
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("keeps the same list object until it changes", () => {
    const store = createAdoptionWatchStore();
    store.add("a");
    expect(store.list()).toBe(store.list());
  });
});
