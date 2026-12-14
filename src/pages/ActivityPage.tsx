import { api } from "@convex/_generated/api";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  RefreshCw01,
  Shield01,
} from "@untitledui/icons";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Overlay";
import { cn } from "@/lib/cn";
import { formatRelativeTime } from "@/lib/currency";
import type { ActivityRoute } from "@/lib/navigation";

function SweepRunDetails({ runIds }: { runIds: string[] }) {
  const reports = useQuery(api.reconciliation.getSweepReports, { runIds });
  const [expanded, setExpanded] = useState(false);

  if (!reports || reports.length === 0) return null;

  const activeReports = reports.filter((r) => !r.notConfigured);
  const unconfiguredCount = reports.length - activeReports.length;
  const totalWouldDelete = activeReports.reduce(
    (sum, r) => sum + r.wouldDelete,
    0,
  );
  const totalDeleted = activeReports.reduce((sum, r) => sum + r.deleted, 0);
  const totalReported = activeReports.reduce((sum, r) => sum + r.reported, 0);
  const failures = activeReports.filter((r) => Boolean(r.failure));

  const visibleReports = expanded ? reports : activeReports;

  return (
    <div className="mt-2.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-tertiary">
        <div className="flex flex-wrap items-center gap-2">
          <span>
            {activeReports.length} active check
            {activeReports.length === 1 ? "" : "s"}
          </span>
          {totalWouldDelete > 0 && (
            <Badge tone="warning" dot>
              {totalWouldDelete} wouldDelete
            </Badge>
          )}
          {totalDeleted > 0 && (
            <Badge tone="brand" dot>
              {totalDeleted} deleted
            </Badge>
          )}
          {totalReported > 0 && (
            <Badge tone="warning" dot>
              {totalReported} drift reported
            </Badge>
          )}
          {failures.length > 0 && (
            <Badge tone="error" dot>
              {failures.length} failed
            </Badge>
          )}
          {activeReports.length > 0 &&
            totalWouldDelete === 0 &&
            totalDeleted === 0 &&
            totalReported === 0 &&
            failures.length === 0 && (
              <Badge tone="success" dot>
                All clean
              </Badge>
            )}
          {unconfiguredCount > 0 && (
            <span className="text-text-quaternary">
              · {unconfiguredCount} unconfigured skipped
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-text-tertiary transition-colors hover:text-text-primary"
        >
          <span>
            {expanded
              ? "Hide full breakdown"
              : `Show all ${reports.length} checks`}
          </span>
          {expanded ? (
            <ChevronUp className="size-3.5" />
          ) : (
            <ChevronDown className="size-3.5" />
          )}
        </button>
      </div>

      {visibleReports.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {visibleReports.map((r) => {
            const label = r.failure
              ? `failed: ${r.failure}`
              : r.notConfigured
                ? "not configured"
                : r.finishedAt
                  ? r.wouldDelete === 0 && r.deleted === 0 && r.reported === 0
                    ? "clean"
                    : `${r.wouldDelete} wouldDelete · ${r.deleted} deleted · ${r.reported} reported`
                  : "running…";
            const tone = r.failure
              ? "error"
              : r.wouldDelete > 0 || r.reported > 0
                ? "warning"
                : r.notConfigured
                  ? "neutral"
                  : "success";
            return (
              <Badge key={r.runId} tone={tone}>
                {r.account}/{r.kind}: {label}
              </Badge>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AdoptRunResult({ runId }: { runId: string }) {
  const report = useQuery(api.adopt.getAdoptReport, { runId });
  if (report === undefined) return null;
  if (report === null) {
    return <span className="text-text-quaternary">Run no longer kept</span>;
  }
  if (report.failure) {
    return (
      <Badge tone="error" dot>
        Failed: {report.failure}
      </Badge>
    );
  }
  if (report.finishedAt === undefined) {
    return (
      <Badge tone="brand" dot>
        Running
      </Badge>
    );
  }
  const written = report.adopted + report.noCarrier;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {written === 0 ? (
        <Badge tone="warning" dot>
          Nothing matched
        </Badge>
      ) : (
        <Badge tone="success" dot>
          {written} adopted
        </Badge>
      )}
      {report.noCarrier > 0 && (
        <Badge tone="warning" dot>
          {report.noCarrier} untagged
        </Badge>
      )}
      {report.skipped > 0 && (
        <Badge tone="neutral">{report.skipped} skipped</Badge>
      )}
    </span>
  );
}

export function ActivityPage({
  route,
}: {
  route: ActivityRoute;
  onRouteChange: (route: ActivityRoute) => void;
}) {
  const focusRunId = route.runId;
  const events = useQuery(api.reconciliation.listEvents, { limit: 100 });
  const runs = useQuery(api.reconciliation.listReconciliationRuns);
  const adoptRecords = useQuery(api.adopt.listAdoptRecords);

  // Scroll a linked adoption run into view once, when its row first renders.
  const scrolledTo = useRef<string | null>(null);
  const focusLoaded = Boolean(
    focusRunId && adoptRecords?.some((r) => r.runId === focusRunId),
  );
  useEffect(() => {
    if (!focusRunId || !focusLoaded || scrolledTo.current === focusRunId) {
      return;
    }
    scrolledTo.current = focusRunId;
    document
      .getElementById(`adopt-run-${focusRunId}`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusRunId, focusLoaded]);
  const reconcileNow = useMutation(api.reconciliation.reconcileNow);
  const [busy, setBusy] = useState(false);

  const runSync = async (dryRun: boolean) => {
    setBusy(true);
    try {
      await reconcileNow({
        trigger: "manual",
        overrideDryRun: dryRun,
        note: dryRun
          ? "Manual dry-run inspection sweep"
          : "Manual live orphan-pruning sweep",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
            Activity & Sync
          </h1>
          <p className="mt-1 text-sm text-text-tertiary">
            Catch-up tick & sweep reports for offline/sleep reconciliation,
            adoption logs, and live convex-fleet events.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void runSync(true)}
            iconLeading={
              <RefreshCw01 className={`size-4 ${busy ? "animate-spin" : ""}`} />
            }
          >
            Dry-Run Sync
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => void runSync(false)}
            iconLeading={<Shield01 className="size-4" />}
          >
            Live Sweep (Prune Orphans)
          </Button>
        </div>
      </div>

      {/* Sync & Reconciliation History */}
      <Card>
        <CardHeader
          title="Sync & Reconciliation Runs"
          description="Triggered on launch, wake-from-sleep, daily schedule, or manually."
        />
        <div className="divide-y divide-border-secondary">
          {(runs ?? []).length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={<RefreshCw01 className="size-5" />}
                title="No sync runs recorded yet"
                description="Run a Dry-Run Sync to verify live cloud state against your local Convex register."
              />
            </div>
          ) : (
            (runs ?? []).map((run) => (
              <div key={run._id} className="px-5 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge tone={run.dryRun ? "brand" : "warning"}>
                      {run.dryRun ? "Dry Run" : "Live Sweep"}
                    </Badge>
                    <Badge tone="neutral">{run.trigger}</Badge>
                    {run.note && (
                      <span className="text-xs text-text-secondary">
                        {run.note}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-text-quaternary">
                    {formatRelativeTime(run.startedAt)}
                  </span>
                </div>
                {run.sweepRunIds.length > 0 && (
                  <SweepRunDetails runIds={run.sweepRunIds} />
                )}
              </div>
            ))
          )}
        </div>
      </Card>

      {/* Adopt Runs */}
      {(adoptRecords ?? []).length > 0 && (
        <Card>
          <CardHeader
            title="Resource Adoption Runs"
            description="Existing cloud resources imported into FleetDeck."
          />
          <div className="divide-y divide-border-secondary">
            {(adoptRecords ?? []).map((rec) => (
              <div
                key={rec._id}
                id={`adopt-run-${rec.runId}`}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs",
                  rec.runId === focusRunId && "bg-bg-brand-primary",
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="brand">{rec.kind}</Badge>
                  <span className="font-mono text-text-primary">
                    {rec.account}
                  </span>
                  <span className="text-text-tertiary">{rec.matchSummary}</span>
                  <AdoptRunResult runId={rec.runId} />
                </div>
                <span className="text-text-quaternary">
                  {formatRelativeTime(rec.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* onEvent Stream */}
      <Card>
        <CardHeader
          title="Live Event Stream"
          description="Lifecycle, boot, and drift events emitted through convex-fleet's onEvent callback."
        />
        <div className="divide-y divide-border-secondary">
          {(events ?? []).length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={<Activity className="size-5" />}
                title="No events recorded yet"
                description="Provision, adopt, or reconcile instances to see real-time lifecycle events here."
              />
            </div>
          ) : (
            (events ?? []).map((ev) => (
              <div key={ev._id} className="px-5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge tone="neutral">{ev.kind}</Badge>
                    {ev.account && (
                      <span className="font-mono text-xs text-text-secondary">
                        {ev.account}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-text-quaternary">
                    {formatRelativeTime(ev.createdAt)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-text-secondary">
                  {ev.title ?? ev.summary}
                </p>
                {ev.title && ev.summary && ev.summary !== ev.title && (
                  <p className="mt-0.5 text-xs text-text-tertiary">
                    {ev.summary}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
