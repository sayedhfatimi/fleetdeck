import { api } from "@convex/_generated/api";
import type { ResourceInfo } from "@sayedhfatimi/convex-fleet";
import {
  Activity,
  AlertTriangle,
  Copy01,
  CurrencyDollarCircle,
  Lock01,
  LockUnlocked01,
  Plus,
  Power01,
  RefreshCcw01,
  RefreshCw01,
  Server04,
  Shield01,
  TerminalBrowser,
  Trash01,
} from "@untitledui/icons";
import { useMutation, useQuery } from "convex/react";
import { useMemo, useState } from "react";
import {
  ContextMenuOverlay,
  Dropdown,
  useContextMenu,
} from "@/components/base/dropdown/context-menu";
import { Tooltip, TooltipTrigger } from "@/components/base/tooltip/tooltip";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, MetricCard } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Overlay";
import { ProviderBadge, StatusBadge } from "@/components/ui/ResourceBadge";
import { useAccountOptions } from "@/hooks/useCredentialStatus";
import { useServerSsh } from "@/hooks/useServerSsh";
import { configuredProvidersLabel } from "@/lib/accounts";
import { copyText } from "@/lib/clipboard";
import {
  formatMultiCurrencyTotals,
  formatRelativeTime,
  parseFxRates,
} from "@/lib/currency";
import { runWithToast } from "@/lib/feedback";
import { formatLocationName } from "@/lib/providerCatalog";
import { canRefresh, refreshWithToast } from "@/lib/refresh";
import { availableActions } from "@/lib/resourceActions";
import { yieldingToSelection } from "@/lib/selection";

export function DashboardPage({
  onNavigate,
  onOpenLaunch,
  onReconcile,
  reconciling,
}: {
  onNavigate: (
    section: "instances" | "settings" | "activity" | "usage",
  ) => void;
  onOpenLaunch: () => void;
  onReconcile: () => void;
  reconciling: boolean;
}) {
  const settingsBundle = useQuery(api.settings.getDeckSettings);
  const burnRate = useQuery(api.usage.getLiveBurnRate);
  const serversPage = useQuery(api.servers.listResources, {
    kind: "server",
    numItems: 50,
  });
  const events = useQuery(api.reconciliation.listEvents, { limit: 10 });
  const configured = useAccountOptions();

  const now = useMemo(() => Date.now(), []);
  const monthStart = useMemo(() => {
    const d = new Date(now);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  }, [now]);

  const mtdUsage = useQuery(api.usage.getReactiveUsage, {
    from: monthStart,
    to: now,
  });

  const powerServer = useMutation(api.servers.powerServer);
  const setProtected = useMutation(api.servers.setProtected);
  const deleteResource = useMutation(api.servers.deleteResource);
  const refreshResource = useMutation(api.servers.refreshResource);
  const updateDeckSettings = useMutation(api.settings.updateDeckSettings);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const rowMenu = useContextMenu<ResourceInfo>();
  // With text of a row selected, a right-click goes to the app-wide menu
  // (Copy) instead of the row's own.
  const rowTrigger = (srv: ResourceInfo) => {
    const props = rowMenu.getTriggerProps(srv);
    return {
      ...props,
      onContextMenu: yieldingToSelection(props.onContextMenu),
    };
  };

  const ssh = useServerSsh();

  const powerWithToast = (
    srv: Pick<ResourceInfo, "id" | "name">,
    action: "on" | "off" | "reboot",
  ) => {
    const verb = {
      on: ["Powering on", "power on"],
      off: ["Powering off", "power off"],
      reboot: ["Rebooting", "reboot"],
    }[action];
    return runWithToast(() => powerServer({ id: srv.id, action }), {
      success: `${verb[0]} ${srv.name}`,
      error: `Couldn't ${verb[1]} ${srv.name}`,
    });
  };

  const handleRowMenuAction = (srv: ResourceInfo, key: string | number) => {
    const action = String(key);
    if (action === "refresh") {
      if (canRefresh(srv))
        void refreshWithToast(() => refreshResource({ id: srv.id }), srv.name);
      return;
    }
    if (!availableActions(srv).has(action as never)) return;
    switch (action) {
      case "copy-ip":
        if (srv.ip) void copyText(srv.ip, "IP address");
        break;
      case "copy-ssh":
        if (srv.ip) void handleCopySsh(srv, srv.ip);
        break;
      case "open-ssh":
        if (srv.ip) void ssh.open({ id: srv.id, name: srv.name, ip: srv.ip });
        break;
      case "reboot":
        void powerWithToast(srv, "reboot");
        break;
      case "power-on":
        void powerWithToast(srv, "on");
        break;
      case "power-off":
        void powerWithToast(srv, "off");
        break;
      case "protect-toggle":
        void runWithToast(
          () => setProtected({ id: srv.id, protected: !srv.protected }),
          {
            success: srv.protected
              ? `Protection off for ${srv.name}`
              : `Protection on for ${srv.name}`,
            error: srv.protected
              ? `Couldn't turn protection off for ${srv.name}`
              : `Couldn't turn protection on for ${srv.name}`,
          },
        );
        break;
      case "delete":
        if (!srv.protected)
          void runWithToast(() => deleteResource({ id: srv.id }), {
            success: `Destroying ${srv.name}`,
            error: `Couldn't destroy ${srv.name}`,
          });
        break;
    }
  };

  const dashboardItems = (srv: ResourceInfo) => {
    const allowed = availableActions(srv);
    const refreshable = canRefresh(srv);
    const hasLifecycle =
      refreshable ||
      allowed.has("reboot") ||
      allowed.has("power-on") ||
      allowed.has("power-off") ||
      allowed.has("protect-toggle");
    return (
      <>
        {allowed.has("copy-ip") && (
          <Dropdown.Item id="copy-ip" icon={Copy01}>
            Copy IPv4 ({srv.ip})
          </Dropdown.Item>
        )}
        {allowed.has("copy-ssh") && (
          <Dropdown.Item id="copy-ssh" icon={Copy01}>
            Copy SSH Command
          </Dropdown.Item>
        )}
        {allowed.has("open-ssh") && (
          <Dropdown.Item id="open-ssh" icon={TerminalBrowser}>
            Open SSH Terminal
          </Dropdown.Item>
        )}
        {allowed.has("open-ssh") && hasLifecycle && <Dropdown.Separator />}
        {refreshable && (
          <Dropdown.Item id="refresh" icon={RefreshCcw01}>
            Refresh from Provider
          </Dropdown.Item>
        )}
        {allowed.has("reboot") && (
          <Dropdown.Item id="reboot" icon={RefreshCw01}>
            Soft Reboot
          </Dropdown.Item>
        )}
        {allowed.has("power-on") && (
          <Dropdown.Item id="power-on" icon={Power01}>
            Power On
          </Dropdown.Item>
        )}
        {allowed.has("power-off") && (
          <Dropdown.Item id="power-off" icon={Power01}>
            Power Off
          </Dropdown.Item>
        )}
        {allowed.has("protect-toggle") && (
          <Dropdown.Item
            id="protect-toggle"
            icon={srv.protected ? LockUnlocked01 : Lock01}
          >
            {srv.protected ? "Disable Protection" : "Enable Protection"}
          </Dropdown.Item>
        )}
        {allowed.has("delete") && <Dropdown.Separator />}
        {allowed.has("delete") && (
          <Dropdown.Item
            id="delete"
            icon={Trash01}
            destructive
            isDisabled={srv.protected}
          >
            Delete Instance
          </Dropdown.Item>
        )}
      </>
    );
  };

  const settings = settingsBundle?.settings;
  const fxRates = useMemo(
    () => parseFxRates(settings?.fxRatesJson),
    [settings?.fxRatesJson],
  );
  const currencyOpts = {
    preferredCurrency: settings?.preferredCurrency ?? "USD",
    showConvertedTotals: settings?.showConvertedTotals ?? false,
    fxRates,
  };

  const burnFormatted = formatMultiCurrencyTotals(
    burnRate?.hourlyByCurrency ?? {},
    { ...currencyOpts, suffix: "/hr", decimals: 4 },
  );

  const mtdByCurrency = useMemo(() => {
    const map: Record<string, number> = {};
    for (const line of mtdUsage?.report.lines ?? []) {
      if (line.currency && line.cost) {
        map[line.currency] =
          (map[line.currency] ?? 0) + Number.parseFloat(line.cost);
      }
    }
    return map;
  }, [mtdUsage]);

  const mtdFormatted = formatMultiCurrencyTotals(mtdByCurrency, {
    ...currencyOpts,
    decimals: 2,
  });

  const activeServers = (serversPage?.page ?? []).filter(
    (s) => s.status !== "deleted" && s.status !== "failed",
  );
  // Configured accounts, the simulated one included in Sandbox Mode.
  const configuredCount = configured?.length ?? 0;

  const handleCopySsh = async (
    srv: Pick<ResourceInfo, "id" | "name">,
    ip: string,
  ) => {
    const id = srv.id;
    if (!(await ssh.copy({ id, name: srv.name, ip }))) return;
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
            Fleet Overview
          </h1>
          <p className="mt-1 text-sm text-text-tertiary">
            Live multi-cloud compute register, burn rate, and reconciliation
            status.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button
            variant="secondary"
            onClick={onReconcile}
            disabled={reconciling}
            iconLeading={
              <RefreshCw01
                className={`size-4 ${reconciling ? "animate-spin" : ""}`}
              />
            }
          >
            Reconcile Now
          </Button>
          <Button
            variant="primary"
            onClick={onOpenLaunch}
            iconLeading={<Plus className="size-4" />}
          >
            Launch Instance
          </Button>
        </div>
      </div>

      {/* Onboarding prompt if no cloud accounts configured yet */}
      {configured !== undefined && configuredCount === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border-brand/50 bg-bg-brand-primary px-5 py-4">
          <div className="flex items-start gap-3">
            <Shield01 className="mt-0.5 size-5 shrink-0 text-text-brand-primary" />
            <div>
              <div className="text-sm font-semibold text-text-primary">
                Connect your first cloud provider (stored in your OS Keyring)
              </div>
              <p className="mt-0.5 text-xs text-text-secondary">
                Add a Hetzner, AWS, GCP, Vultr, Linode, or DigitalOcean API key
                in Settings—or try Sandbox Mode locally (exit anytime from the
                top bar).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void updateDeckSettings({ sandboxMode: true })}
            >
              Try Sandbox Mode
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => onNavigate("settings")}
            >
              Open Settings
            </Button>
          </div>
        </div>
      )}

      {/* Drift alert banner */}
      {(burnRate?.missingCount ?? 0) > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-500/40 bg-bg-warning-primary px-5 py-3.5">
          <div className="flex items-center gap-2.5 text-sm text-text-warning-primary">
            <AlertTriangle className="size-4.5 shrink-0" />
            <span>
              <strong>{burnRate?.missingCount}</strong> tracked resource(s) were
              reported missing by the cloud provider during reconciliation.
            </span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate("activity")}
          >
            Review Drift
          </Button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Active Instances"
          value={String(burnRate?.runningServers ?? 0)}
          sublabel={`${burnRate?.activeReservedIps ?? 0} reserved IP(s) · ${configuredProvidersLabel(configuredCount)}`}
          icon={<Server04 className="size-4" />}
        />
        <MetricCard
          label="Live Burn Rate"
          value={burnFormatted.native}
          sublabel={
            burnFormatted.converted ??
            (burnRate?.unpricedCount
              ? `${burnRate.unpricedCount} unpriced resource(s)`
              : "Creation-time catalog pricing")
          }
          icon={<CurrencyDollarCircle className="size-4" />}
        />
        <MetricCard
          label="Est. Month-to-Date"
          value={mtdFormatted.native}
          sublabel={
            mtdFormatted.converted ??
            `${mtdUsage?.report.lines.length ?? 0} billing line(s) this month`
          }
          icon={<Activity className="size-4" />}
          action={
            <Button
              variant="tertiary"
              size="xs"
              onClick={() => onNavigate("usage")}
            >
              Details
            </Button>
          }
        />
        <MetricCard
          label="Last Reconciled"
          value={formatRelativeTime(settings?.lastReconciledAt)}
          sublabel={`Fleet ${settings?.fleetId ?? "…"} · ${settings?.sweepDryRun ? "Dry-run" : "Auto-prune"}`}
          icon={<RefreshCw01 className="size-4" />}
        />
      </div>

      {/* Main Split: Running Instances Table + Recent onEvent Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Running Instances"
            description="Live register rows synced through convex-fleet."
            actions={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onNavigate("instances")}
              >
                View All
              </Button>
            }
          />
          {activeServers.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={<Server04 className="size-5" />}
                title="No active instances yet"
                description="Provision a server on one of your configured providers—or adopt existing cloud instances into FleetDeck."
                action={
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={onOpenLaunch}
                    iconLeading={<Plus className="size-4" />}
                  >
                    Launch Instance
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border-secondary bg-bg-secondary text-xs font-medium text-text-tertiary">
                  <tr>
                    <th className="px-5 py-3">Instance</th>
                    <th className="px-4 py-3">Provider</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">IP Address</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-secondary">
                  {activeServers.slice(0, 8).map((srv) => (
                    <tr
                      key={srv.id}
                      {...rowTrigger(srv)}
                      className="hover:bg-bg-secondary/60 transition-colors"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-text-primary">
                            {srv.name}
                          </span>
                          {srv.protected && (
                            <Badge tone="neutral">Protected</Badge>
                          )}
                          {srv.adopted && <Badge tone="brand">Adopted</Badge>}
                        </div>
                        <div className="mt-0.5 text-xs text-text-tertiary">
                          {formatLocationName(srv.provider, srv.location)}
                          {srv.tenant ? ` · ${srv.tenant}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <ProviderBadge provider={srv.provider} />
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={srv.status} />
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-text-secondary tabular-nums">
                        {srv.ip
                          ? (() => {
                              const ip = srv.ip;
                              const allowed = availableActions(srv);
                              return (
                                <div className="flex items-center gap-1.5">
                                  <span className="select-text">{ip}</span>
                                  {allowed.has("copy-ssh") && (
                                    <Tooltip title="Copy SSH command">
                                      <TooltipTrigger
                                        onPress={() =>
                                          void handleCopySsh(srv, ip)
                                        }
                                        className="cursor-pointer rounded p-1 text-text-quaternary hover:bg-bg-tertiary hover:text-text-primary"
                                      >
                                        <Copy01 className="size-3.5" />
                                      </TooltipTrigger>
                                    </Tooltip>
                                  )}
                                  {allowed.has("open-ssh") && (
                                    <Tooltip title="Open SSH in terminal">
                                      <TooltipTrigger
                                        onPress={() =>
                                          void ssh.open({
                                            id: srv.id,
                                            name: srv.name,
                                            ip,
                                          })
                                        }
                                        className="cursor-pointer rounded p-1 text-text-quaternary hover:bg-bg-tertiary hover:text-text-primary"
                                      >
                                        <TerminalBrowser className="size-3.5" />
                                      </TooltipTrigger>
                                    </Tooltip>
                                  )}
                                  {copiedId === srv.id && (
                                    <span className="text-[11px] text-text-success-primary">
                                      Copied
                                    </span>
                                  )}
                                </div>
                              );
                            })()
                          : "—"}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        {availableActions(srv).has("reboot") && (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => void powerWithToast(srv, "reboot")}
                          >
                            Reboot
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {rowMenu.data && availableActions(rowMenu.data).size > 0 && (
          <ContextMenuOverlay
            isOpen={rowMenu.isOpen}
            onOpenChange={rowMenu.setOpen}
            point={rowMenu.point}
            anchorRef={rowMenu.anchorRef}
            ariaLabel={`Context menu for ${rowMenu.data.name}`}
            onAction={(key) => {
              if (rowMenu.data) handleRowMenuAction(rowMenu.data, key);
            }}
          >
            {dashboardItems(rowMenu.data)}
          </ContextMenuOverlay>
        )}

        {/* Live onEvent Stream */}
        <Card>
          <CardHeader
            title="Live Fleet Activity"
            description="Real-time onEvent lifecycle feed."
            actions={
              <Button
                variant="tertiary"
                size="xs"
                onClick={() => onNavigate("activity")}
              >
                All
              </Button>
            }
          />
          <div className="divide-y divide-border-secondary">
            {(events ?? []).length === 0 ? (
              <p className="px-5 py-8 text-center text-xs text-text-tertiary">
                No lifecycle events recorded yet. Events stream here
                automatically as convex-fleet provisions, syncs, and reconciles
                resources.
              </p>
            ) : (
              (events ?? []).map((ev) => (
                <div key={ev._id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="neutral">{ev.kind}</Badge>
                    <span className="text-[11px] text-text-quaternary">
                      {formatRelativeTime(ev.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-text-secondary line-clamp-2">
                    {ev.title ?? ev.summary}
                  </p>
                  {ev.title && ev.summary && ev.summary !== ev.title && (
                    <p className="mt-0.5 text-[11px] text-text-tertiary line-clamp-2">
                      {ev.summary}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
