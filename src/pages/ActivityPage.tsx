import { api } from "@convex/_generated/api";
import type { SweepReport } from "@sayedhfatimi/convex-fleet";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  DownloadCloud02,
  RefreshCw01,
  Shield01,
} from "@untitledui/icons";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { Tabs } from "@/components/application/tabs/tabs";
import { Tooltip, TooltipTrigger } from "@/components/base/tooltip/tooltip";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState, ModalDialog } from "@/components/ui/Overlay";
import {
  ACTIVITY_TABS,
  driftFindings,
  driftTooltip,
  filterEventsForDrift,
  parseActivityTab,
} from "@/lib/activity";
import { cn } from "@/lib/cn";
import { formatRelativeTime } from "@/lib/currency";
import type { ActivityRoute } from "@/lib/navigation";

function SweepRunDetails({
  runIds,
  onShowDriftEvents,
}: {
  runIds: string[];
  onShowDriftEvents: (runIds: string[]) => void;
}) {
  const reports = useQuery(api.reconciliation.getSweepReports, { runIds });
  const [expanded, setExpanded] = useState(false);
  const [driftOpen, setDriftOpen] = useState(false);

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
            <Tooltip
              title="Drift reported"
              description={driftTooltip(reports)}
              arrow
              delay={180}
            >
              <TooltipTrigger
                aria-label={`${totalReported} drift reported: show details`}
                onPress={() => setDriftOpen(true)}
                className="cursor-pointer rounded-full outline-focus-ring focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <Badge tone="warning" dot>
                  {totalReported} drift reported
                </Badge>
              </TooltipTrigger>
            </Tooltip>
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

      <DriftDetails
        open={driftOpen}
        onClose={() => setDriftOpen(false)}
        reports={reports}
        onShowEvents={() => {
          setDriftOpen(false);
          onShowDriftEvents(runIds);
        }}
      />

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

function DriftDetails({
  open,
  onClose,
  reports,
  onShowEvents,
}: {
  open: boolean;
  onClose: () => void;
  reports: SweepReport[];
  onShowEvents: () => void;
}) {
  const findings = driftFindings(reports);
  const truncated = reports.some((r) => r.more);
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Drift reported by this sweep"
      description="Provider resources the sweep found but may not delete, and why."
      footer={
        <>
          <span className="text-xs text-text-tertiary">
            {truncated
              ? "Showing the first findings each check kept."
              : `${findings.length} finding${findings.length === 1 ? "" : "s"}`}
          </span>
          <Button variant="secondary" size="sm" onClick={onShowEvents}>
            Show in Live Event Stream
          </Button>
        </>
      }
    >
      {findings.length === 0 ? (
        <p className="text-sm text-text-tertiary">
          This sweep's reports no longer list their findings.
        </p>
      ) : (
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border-secondary text-text-tertiary">
            <tr>
              <th className="py-2 pr-3 font-medium">Check</th>
              <th className="py-2 pr-3 font-medium">Provider ID</th>
              <th className="py-2 pr-3 font-medium">Why it was reported</th>
              <th className="py-2 text-right font-medium">When</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-secondary">
            {findings.map((f) => (
              <tr key={`${f.runId}-${f.providerId}-${f.at}`}>
                <td className="py-2 pr-3 font-mono text-text-secondary">
                  {f.account}/{f.kind}
                </td>
                <td className="py-2 pr-3 font-mono text-text-primary select-text">
                  {f.providerId}
                </td>
                <td className="py-2 pr-3 text-text-secondary">{f.reason}</td>
                <td className="py-2 text-right text-text-quaternary">
                  {formatRelativeTime(f.at)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ModalDialog>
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
  onRouteChange,
}: {
  route: ActivityRoute;
  onRouteChange: (route: ActivityRoute) => void;
}) {
  const focusRunId = route.runId;
  const events = useQuery(api.reconciliation.listEvents, { limit: 100 });
  const runs = useQuery(api.reconciliation.listReconciliationRuns);
  const adoptRecords = useQuery(api.adopt.listAdoptRecords);
  const visibleEvents = filterEventsForDrift(events ?? [], route.driftRunIds);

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

      <Tabs
        selectedKey={route.tab}
        onSelectionChange={(key) =>
          onRouteChange({ tab: parseActivityTab(String(key)) })
        }
        className="space-y-6"
      >
        <Tabs.List aria-label="Activity sections" type="underline" size="sm">
          {ACTIVITY_TABS.map((t) => (
            <Tabs.Item
              key={t.id}
              id={t.id}
              badge={
                t.id === "sync"
                  ? (runs ?? []).length
                  : t.id === "adoption"
                    ? (adoptRecords ?? []).length
                    : (events ?? []).length
              }
            >
              {t.label}
            </Tabs.Item>
          ))}
        </Tabs.List>

        <Tabs.Panel id="sync">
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
                      <SweepRunDetails
                        runIds={run.sweepRunIds}
                        onShowDriftEvents={(driftRunIds) =>
                          onRouteChange({ tab: "events", driftRunIds })
                        }
                      />
                    )}
                  </div>
                ))
              )}
            </div>
          </Card>
        </Tabs.Panel>

        <Tabs.Panel id="adoption">
          <Card>
            <CardHeader
              title="Resource Adoption Runs"
              description="Existing cloud resources imported into FleetDeck."
            />
            <div className="divide-y divide-border-secondary">
              {(adoptRecords ?? []).length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    icon={<DownloadCloud02 className="size-5" />}
                    title="No adoption runs yet"
                    description="Adopt existing servers from Instances, or reserved IPs, firewalls, SSH keys and images from Infrastructure."
                  />
                </div>
              ) : (
                (adoptRecords ?? []).map((rec) => (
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
                      <span className="text-text-tertiary">
                        {rec.matchSummary}
                      </span>
                      <AdoptRunResult runId={rec.runId} />
                    </div>
                    <span className="text-text-quaternary">
                      {formatRelativeTime(rec.createdAt)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </Tabs.Panel>

        <Tabs.Panel id="events">
          <Card>
            <CardHeader
              title="Live Event Stream"
              description="Lifecycle, boot, and drift events emitted through convex-fleet's onEvent callback."
            />
            {route.driftRunIds && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-secondary bg-bg-secondary px-5 py-2.5 text-xs text-text-secondary">
                <span>
                  Showing the drift events of one sweep ({visibleEvents.length}{" "}
                  of the latest {(events ?? []).length} events).
                </span>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => onRouteChange({ tab: "events" })}
                >
                  Show all events
                </Button>
              </div>
            )}
            <div className="divide-y divide-border-secondary">
              {visibleEvents.length === 0 ? (
                <div className="p-5">
                  {route.driftRunIds ? (
                    <EmptyState
                      icon={<Activity className="size-5" />}
                      title="This sweep's drift events aren't in the stream"
                      description="The stream keeps the latest 100 events; older ones are not shown. The drift details still list what was reported."
                    />
                  ) : (
                    <EmptyState
                      icon={<Activity className="size-5" />}
                      title="No events recorded yet"
                      description="Provision, adopt, or reconcile instances to see real-time lifecycle events here."
                    />
                  )}
                </div>
              ) : (
                visibleEvents.map((ev) => (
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
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
