import type { SweepReport } from "@sayedhfatimi/convex-fleet";
import type { ActivityTab } from "@/lib/navigation";

export const ACTIVITY_TABS: readonly { id: ActivityTab; label: string }[] = [
  { id: "sync", label: "Sync & Reconciliation Runs" },
  { id: "adoption", label: "Resource Adoption Runs" },
  { id: "events", label: "Live Event Stream" },
];

export function parseActivityTab(key: unknown): ActivityTab {
  return ACTIVITY_TABS.some((t) => t.id === key)
    ? (key as ActivityTab)
    : "sync";
}

/** One provider resource a sweep reported (found but may not delete), and why. */
export type DriftFinding = {
  runId: string;
  account: string;
  kind: string;
  providerId: string;
  reason: string;
  at: number;
};

const configured = (reports: readonly SweepReport[]) =>
  reports.filter((r) => !r.notConfigured);

/** The drift a sweep's runs reported, check by check. */
export function driftFindings(reports: readonly SweepReport[]): DriftFinding[] {
  return configured(reports).flatMap((r) =>
    r.findings
      .filter((f) => f.action === "reported")
      .map((f) => ({
        runId: r.runId,
        account: r.account,
        kind: r.kind,
        providerId: f.providerId,
        reason: f.reason,
        at: f.at,
      })),
  );
}

/** The drift badge's hover text: the total, then the count per check. */
export function driftTooltip(reports: readonly SweepReport[]): string {
  const checks = configured(reports).filter((r) => r.reported > 0);
  const total = checks.reduce((sum, r) => sum + r.reported, 0);
  return [
    `${total} reported`,
    ...checks.map((r) => `${r.account}/${r.kind}: ${r.reported}`),
  ].join(" · ");
}

type EventLike = { kind: string; payloadJson: string };

/** Whether a stored fleet event is a drift report of one of these sweep runs. */
export function isDriftEventOf(event: EventLike, runIds: readonly string[]) {
  if (event.kind !== "sweepReported") return false;
  try {
    const payload = JSON.parse(event.payloadJson) as { runId?: unknown };
    return typeof payload.runId === "string" && runIds.includes(payload.runId);
  } catch {
    return false;
  }
}

/** The event stream, narrowed to these sweep runs' drift events when given. */
export function filterEventsForDrift<E extends EventLike>(
  events: E[],
  driftRunIds: readonly string[] | undefined,
): E[] {
  if (!driftRunIds) return events;
  return events.filter((e) => isDriftEventOf(e, driftRunIds));
}
