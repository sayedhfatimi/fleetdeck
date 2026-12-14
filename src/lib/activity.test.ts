import type { SweepReport } from "@sayedhfatimi/convex-fleet";
import { describe, expect, it } from "vitest";
import {
  driftFindings,
  driftTooltip,
  filterEventsForDrift,
  isDriftEventOf,
  parseActivityTab,
} from "./activity";

function sweep(over: Partial<SweepReport>): SweepReport {
  return {
    runId: "r1",
    account: "hetzner",
    kind: "server",
    dryRun: false,
    startedAt: 1,
    finishedAt: 2,
    deleted: 0,
    wouldDelete: 0,
    reported: 0,
    findings: [],
    more: false,
    ...over,
  };
}

const reported = (providerId: string, reason: string) => ({
  providerId,
  action: "reported" as const,
  reason,
  at: 5,
});

const reports = [
  sweep({
    runId: "r1",
    reported: 2,
    findings: [
      reported("100", "unlabelled: it carries no fleet id"),
      { providerId: "7", action: "deleted", reason: "orphan", at: 4 },
      reported("101", "protected"),
    ],
  }),
  sweep({ runId: "r2", kind: "firewall", reported: 0 }),
  sweep({
    runId: "r3",
    account: "aws",
    kind: "image",
    reported: 1,
    findings: [reported("ami-1", "otherFleet: fleet abc")],
  }),
  sweep({ runId: "r4", account: "gcp", notConfigured: true, reported: 3 }),
];

describe("parseActivityTab", () => {
  it("accepts the three tabs and falls back to sync", () => {
    expect(parseActivityTab("sync")).toBe("sync");
    expect(parseActivityTab("adoption")).toBe("adoption");
    expect(parseActivityTab("events")).toBe("events");
    expect(parseActivityTab("bogus")).toBe("sync");
    expect(parseActivityTab(undefined)).toBe("sync");
  });
});

describe("driftFindings", () => {
  it("lists only reported findings of configured checks, with their check", () => {
    expect(driftFindings(reports)).toEqual([
      {
        runId: "r1",
        account: "hetzner",
        kind: "server",
        providerId: "100",
        reason: "unlabelled: it carries no fleet id",
        at: 5,
      },
      {
        runId: "r1",
        account: "hetzner",
        kind: "server",
        providerId: "101",
        reason: "protected",
        at: 5,
      },
      {
        runId: "r3",
        account: "aws",
        kind: "image",
        providerId: "ami-1",
        reason: "otherFleet: fleet abc",
        at: 5,
      },
    ]);
  });
});

describe("driftTooltip", () => {
  it("counts drift per check", () => {
    expect(driftTooltip(reports)).toBe(
      "3 reported · hetzner/server: 2 · aws/image: 1",
    );
  });
});

describe("isDriftEventOf", () => {
  const ev = (kind: string, payload: unknown) => ({
    kind,
    payloadJson: JSON.stringify(payload),
  });

  it("matches sweepReported events of the given runs", () => {
    expect(
      isDriftEventOf(ev("sweepReported", { runId: "r1" }), ["r1", "r3"]),
    ).toBe(true);
    expect(isDriftEventOf(ev("sweepReported", { runId: "r9" }), ["r1"])).toBe(
      false,
    );
    expect(isDriftEventOf(ev("sweepDeleted", { runId: "r1" }), ["r1"])).toBe(
      false,
    );
  });

  it("ignores a payload that isn't JSON", () => {
    expect(
      isDriftEventOf({ kind: "sweepReported", payloadJson: "{" }, ["r1"]),
    ).toBe(false);
  });
});

describe("filterEventsForDrift", () => {
  const events = [
    { kind: "status", payloadJson: "{}" },
    { kind: "sweepReported", payloadJson: '{"runId":"r1"}' },
  ];

  it("keeps every event without a drift filter", () => {
    expect(filterEventsForDrift(events, undefined)).toBe(events);
  });

  it("keeps only the runs' drift events with one", () => {
    expect(filterEventsForDrift(events, ["r1"])).toEqual([events[1]]);
  });
});
