import { api } from "@convex/_generated/api";
import { MVP_PROVIDERS } from "@convex/constants";
import type { ResourceInfo } from "@sayedhfatimi/convex-fleet";
import {
  Camera01,
  Copy01,
  DownloadCloud02,
  Eye,
  Lock01,
  LockUnlocked01,
  Plus,
  Power01,
  RefreshCw01,
  Server04,
  TerminalBrowser,
  Trash01,
} from "@untitledui/icons";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { Tabs } from "@/components/application/tabs/tabs";
import { Checkbox } from "@/components/base/checkbox/checkbox";
import {
  ContextMenuOverlay,
  Dropdown,
  useContextMenu,
} from "@/components/base/dropdown/context-menu";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import {
  FieldLabel,
  Input,
  Select,
  Textarea,
  Toggle,
} from "@/components/ui/Controls";
import { EmptyState, SlideOver } from "@/components/ui/Overlay";
import { ProviderBadge, StatusBadge } from "@/components/ui/ResourceBadge";
import { useServerSsh } from "@/hooks/useServerSsh";
import { copyText } from "@/lib/clipboard";
import { formatMoney, formatRelativeTime } from "@/lib/currency";
import { runWithToast } from "@/lib/feedback";
import {
  BASE_OS_IMAGES,
  formatLocationName,
  getDefaultLocation,
  getDefaultServerType,
  getLocationOptions,
  getServerTypeOptions,
  getShortProviderLabel,
} from "@/lib/providerCatalog";
import {
  availableActions,
  isGone,
  visibleInRegister,
} from "@/lib/resourceActions";
import { probeTcpPort } from "@/lib/tauri";

export function InstancesPage({
  launchOpen,
  onLaunchOpenChange,
}: {
  launchOpen: boolean;
  onLaunchOpenChange: (open: boolean) => void;
}) {
  const settingsBundle = useQuery(api.settings.getDeckSettings);
  const serversPage = useQuery(api.servers.listResources, {
    kind: "server",
    numItems: 100,
  });
  const ipsPage = useQuery(api.servers.listResources, {
    kind: "reservedIp",
    numItems: 50,
  });
  const regions = useQuery(api.infrastructure.listRegions);
  const firewalls = useQuery(api.infrastructure.listFirewalls);
  const keySets = useQuery(api.infrastructure.listKeySets);
  const bootTemplates = useQuery(api.infrastructure.listBootTemplates);

  const sandboxMode = settingsBundle?.settings?.sandboxMode ?? false;
  const selectableAccounts = useMemo(
    () => [
      ...(sandboxMode
        ? [{ id: "sandbox", label: getShortProviderLabel("sandbox") }]
        : []),
      ...MVP_PROVIDERS.map((p) => ({
        id: p.id,
        label: getShortProviderLabel(p.id),
      })),
    ],
    [sandboxMode],
  );

  const createServer = useMutation(api.servers.createServer);
  const powerServer = useMutation(api.servers.powerServer);
  const setProtected = useMutation(api.servers.setProtected);
  const deleteResource = useMutation(api.servers.deleteResource);
  const snapshotServer = useMutation(api.servers.snapshotServer);
  const startAdopt = useMutation(api.adopt.startAdopt);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showDestroyed, setShowDestroyed] = useState(false);
  const [adoptOpen, setAdoptOpen] = useState(false);
  const [sshReachable, setSshReachable] = useState<boolean | null>(null);
  const [probing, setProbing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const rowMenu = useContextMenu<ResourceInfo>();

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

  const snapshotWithToast = (srv: Pick<ResourceInfo, "id" | "name">) =>
    runWithToast(
      () =>
        snapshotServer({
          server: srv.id,
          name: `${srv.name}-snap-${Date.now().toString(36).slice(-4)}`,
        }),
      {
        success: `Snapshotting ${srv.name}`,
        error: `Couldn't snapshot ${srv.name}`,
      },
    );

  const protectWithToast = (
    srv: Pick<ResourceInfo, "id" | "name" | "protected">,
  ) =>
    runWithToast(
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

  const destroyWithToast = (srv: Pick<ResourceInfo, "id" | "name">) =>
    runWithToast(() => deleteResource({ id: srv.id }), {
      success: `Destroying ${srv.name}`,
      error: `Couldn't destroy ${srv.name}`,
    });

  const handleServerMenuAction = (srv: ResourceInfo, key: string | number) => {
    const allowed = availableActions(srv);
    const action = String(key);
    if (action === "inspect") {
      setSelectedId(srv.id);
      setSshReachable(null);
      return;
    }
    if (!allowed.has(action as never)) return;
    switch (action) {
      case "copy-ip":
        if (srv.ip) void copyText(srv.ip, "IP address");
        break;
      case "copy-ssh":
        if (srv.ip) void ssh.copy({ id: srv.id, name: srv.name, ip: srv.ip });
        break;
      case "open-ssh":
        if (srv.ip) void ssh.open({ id: srv.id, name: srv.name, ip: srv.ip });
        break;
      case "snapshot":
        void snapshotWithToast(srv);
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
        void protectWithToast(srv);
        break;
      case "delete":
        if (!srv.protected) void destroyWithToast(srv);
        break;
    }
  };

  const rowItems = (srv: ResourceInfo, verbose: boolean) => {
    const allowed = availableActions(srv);
    const hasLifecycle =
      allowed.has("snapshot") ||
      allowed.has("reboot") ||
      allowed.has("power-on") ||
      allowed.has("power-off") ||
      allowed.has("protect-toggle");
    return (
      <>
        {allowed.has("copy-ip") && (
          <Dropdown.Item id="copy-ip" icon={Copy01}>
            {verbose ? `Copy IPv4 (${srv.ip})` : "Copy IPv4"}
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
        {allowed.has("snapshot") && (
          <Dropdown.Item id="snapshot" icon={Camera01}>
            Snapshot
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

  // Launch form state
  const [mode, setMode] = useState<"direct" | "region">("direct");
  const [name, setName] = useState("");
  const [account, setAccount] = useState("hetzner");
  const [location, setLocation] = useState("fsn1");
  const [serverType, setServerType] = useState("cx22");
  const [regionName, setRegionName] = useState("");
  const [imageBase, setImageBase] = useState("ubuntu-24.04");
  const [tenant, setTenant] = useState("");
  const [reservedIp, setReservedIp] = useState("");
  const [selectedFirewalls, setSelectedFirewalls] = useState<string[]>([]);
  const [selectedKeySets, setSelectedKeySets] = useState<string[]>([]);
  const [bootTemplateName, setBootTemplateName] = useState("");
  const [ttlHours, setTtlHours] = useState("");
  const [isProtected, setIsProtected] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Adopt form state
  const [adoptAccount, setAdoptAccount] = useState("hetzner");

  useEffect(() => {
    if (sandboxMode) {
      setAccount((prev) => (prev === "hetzner" ? "sandbox" : prev));
      setAdoptAccount((prev) => (prev === "hetzner" ? "sandbox" : prev));
    }
  }, [sandboxMode]);

  const accountCatalog = useQuery(api.infrastructure.readCatalog, { account });
  const catalogTypes = accountCatalog?.types ?? [];
  const catalogLocations = accountCatalog?.locations ?? [];
  const locationOptions = useMemo(
    () => getLocationOptions(account, catalogLocations),
    [account, catalogLocations],
  );
  const serverTypeOptions = useMemo(
    () => getServerTypeOptions(account, catalogTypes, location),
    [account, catalogTypes, location],
  );
  const selectedCatalogType = catalogTypes.find((t) => t.type === serverType);
  const selectedPrice = selectedCatalogType?.locations.find(
    (l) => l.code === location,
  );
  const [adoptKind, setAdoptKind] = useState<
    "server" | "reservedIp" | "firewall" | "sshKey" | "image"
  >("server");
  const [adoptPrefix, setAdoptPrefix] = useState("");
  const [adoptIds, setAdoptIds] = useState("");
  const [adoptLabelKey, setAdoptLabelKey] = useState("");
  const [adoptLabelValue, setAdoptLabelValue] = useState("");
  const [adoptTenant, setAdoptTenant] = useState("");

  const allServers = serversPage?.page ?? [];
  const servers = visibleInRegister(allServers, showDestroyed);
  const destroyedCount = allServers.filter(
    (x) => x.status === "deleted",
  ).length;
  const selected = allServers.find((x) => x.id === selectedId) ?? null;
  const selectedActions = selected ? availableActions(selected) : null;
  const nameValid = name === "" || /^[a-z0-9-]{1,26}$/.test(name);

  const handleLaunch = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const expiresAt =
        ttlHours.trim() && Number(ttlHours) > 0
          ? Date.now() + Number(ttlHours) * 3_600_000
          : undefined;
      await createServer({
        name: name.trim(),
        mode,
        ...(mode === "direct"
          ? {
              account,
              location: location.trim(),
              serverType: serverType.trim(),
            }
          : { region: regionName }),
        imageBase: imageBase.trim() || undefined,
        tenant: tenant.trim() || undefined,
        reservedIp: reservedIp || undefined,
        firewalls: selectedFirewalls.length ? selectedFirewalls : undefined,
        keySets: selectedKeySets.length ? selectedKeySets : undefined,
        bootTemplateName: bootTemplateName || undefined,
        expiresAt,
        protected: isProtected,
      });
      setName("");
      onLaunchOpenChange(false);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdopt = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const ids = adoptIds
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await startAdopt({
        account: adoptAccount,
        kind: adoptKind,
        ids: ids.length ? ids : undefined,
        namePrefix: adoptPrefix.trim() || undefined,
        labelKey: adoptLabelKey.trim() || undefined,
        labelValue: adoptLabelValue.trim() || undefined,
        tenant: adoptTenant.trim() || undefined,
      });
      setAdoptOpen(false);
      setAdoptPrefix("");
      setAdoptIds("");
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleProbeSsh = async (ip: string) => {
    setProbing(true);
    try {
      const ok = await probeTcpPort(ip, 22);
      setSshReachable(ok);
    } finally {
      setProbing(false);
    }
  };

  const toggleItem = (
    list: string[],
    value: string,
    setter: (next: string[]) => void,
  ) => {
    setter(
      list.includes(value) ? list.filter((v) => v !== value) : [...list, value],
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
            Instances
          </h1>
          <p className="mt-1 text-sm text-text-tertiary">
            Provision new compute directly or via failover regions, or adopt
            existing cloud resources into FleetDeck.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button
            variant="secondary"
            onClick={() => {
              setErrorMsg(null);
              setAdoptOpen(true);
            }}
            iconLeading={<DownloadCloud02 className="size-4" />}
          >
            Adopt Existing
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              setErrorMsg(null);
              onLaunchOpenChange(true);
            }}
            iconLeading={<Plus className="size-4" />}
          >
            Launch Instance
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader
          title={`Server Register (${servers.length})`}
          actions={
            destroyedCount > 0 || showDestroyed ? (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => setShowDestroyed((v) => !v)}
              >
                {showDestroyed
                  ? `Hide destroyed (${destroyedCount})`
                  : `Show destroyed (${destroyedCount})`}
              </Button>
            ) : undefined
          }
          description="Click to inspect, or right-click any instance row for quick actions."
        />
        {servers.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<Server04 className="size-5" />}
              title="No instances in register"
              description="Launch your first multi-cloud server or adopt existing servers from any connected provider account."
              action={
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setAdoptOpen(true)}
                  >
                    Adopt Existing
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onLaunchOpenChange(true)}
                  >
                    Launch Instance
                  </Button>
                </div>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border-secondary bg-bg-secondary text-xs font-medium text-text-tertiary">
                <tr>
                  <th className="px-5 py-3">Name</th>
                  <th className="px-4 py-3">Provider & Location</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">IP</th>
                  <th className="px-4 py-3">Rate</th>
                  <th className="px-4 py-3 text-right">Created</th>
                  <th className="w-10 px-3 py-3 text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border-secondary">
                {servers.map((srv) => (
                  <tr
                    key={srv.id}
                    {...rowMenu.getTriggerProps(srv)}
                    onClick={() => {
                      setSelectedId(srv.id);
                      setSshReachable(null);
                    }}
                    className="cursor-pointer transition-colors hover:bg-bg-secondary/70"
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
                        {srv.region && (
                          <Badge tone="neutral">Region: {srv.region}</Badge>
                        )}
                      </div>
                      {srv.tenant && (
                        <div className="mt-0.5 text-xs text-text-tertiary">
                          Project: {srv.tenant}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <ProviderBadge provider={srv.provider} />
                        <span className="text-xs text-text-tertiary">
                          {formatLocationName(srv.provider, srv.location)}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={srv.status} />
                        {srv.observed?.missing && (
                          <Badge tone="warning">Missing</Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-text-secondary tabular-nums select-text">
                      {srv.ip ?? "—"}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-text-secondary tabular-nums">
                      {srv.costAtCreation?.hourly && srv.costAtCreation.currency
                        ? `${formatMoney(Number(srv.costAtCreation.hourly), srv.costAtCreation.currency, 4)}/hr`
                        : srv.costAtCreation?.monthly &&
                            srv.costAtCreation.currency
                          ? `${formatMoney(Number(srv.costAtCreation.monthly), srv.costAtCreation.currency, 2)}/mo`
                          : "Unpriced"}
                    </td>
                    <td className="px-4 py-3.5 text-right text-xs text-text-tertiary">
                      {formatRelativeTime(srv.createdAt)}
                    </td>
                    <td
                      className="px-3 py-3.5 text-right"
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <Dropdown.Root>
                        <Dropdown.DotsButton
                          aria-label={`Actions for ${srv.name}`}
                        />
                        <Dropdown.Popover className="w-56">
                          <Dropdown.Menu
                            aria-label={`Actions for ${srv.name}`}
                            onAction={(key) => handleServerMenuAction(srv, key)}
                          >
                            <Dropdown.Item id="inspect" icon={Eye}>
                              Inspect Details
                            </Dropdown.Item>
                            {rowItems(srv, false)}
                          </Dropdown.Menu>
                        </Dropdown.Popover>
                      </Dropdown.Root>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Right-click Untitled UI Server Context Menu */}
      {rowMenu.data && (
        <ContextMenuOverlay
          isOpen={rowMenu.isOpen}
          onOpenChange={rowMenu.setOpen}
          point={rowMenu.point}
          anchorRef={rowMenu.anchorRef}
          ariaLabel={`Context menu for ${rowMenu.data.name}`}
          onAction={(key) => {
            if (rowMenu.data) handleServerMenuAction(rowMenu.data, key);
          }}
        >
          <Dropdown.Item id="inspect" icon={Eye}>
            Inspect {rowMenu.data.name}
          </Dropdown.Item>
          {rowItems(rowMenu.data, true)}
        </ContextMenuOverlay>
      )}

      {/* Launch Instance Slide-over */}
      <SlideOver
        open={launchOpen}
        onClose={() => onLaunchOpenChange(false)}
        title="Launch Compute Instance"
        description="Registered in local Convex before any provider API call is executed."
        footer={
          <>
            <span className="font-mono text-xs text-text-tertiary tabular-nums">
              {mode === "region"
                ? "Automatic failover on capacity/quota refusal"
                : selectedPrice?.hourly && selectedCatalogType?.currency
                  ? `Est. ${formatMoney(Number(selectedPrice.hourly), selectedCatalogType.currency, 4)}/hr${selectedPrice.monthly ? ` · ${formatMoney(Number(selectedPrice.monthly), selectedCatalogType.currency, 2)}/mo` : ""}`
                  : `Direct create on ${account}`}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onLaunchOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={submitting || !name.trim() || !nameValid}
                onClick={() => void handleLaunch()}
              >
                {submitting ? "Queuing…" : "Launch Instance"}
              </Button>
            </div>
          </>
        }
      >
        <div className="space-y-5">
          {errorMsg && (
            <div className="rounded-lg border border-border-error bg-bg-error-primary px-3.5 py-2.5 text-xs text-text-error-primary">
              {errorMsg}
            </div>
          )}

          {/* Official Untitled UI segmented mode switch */}
          <Tabs
            selectedKey={mode}
            onSelectionChange={(key) =>
              setMode(String(key) as "direct" | "region")
            }
          >
            <Tabs.List
              aria-label="Provisioning mode"
              type="button-border"
              size="sm"
              fullWidth
            >
              <Tabs.Item id="direct">Direct Provider</Tabs.Item>
              <Tabs.Item id="region">Failover Region</Tabs.Item>
            </Tabs.List>
          </Tabs>

          <div>
            <FieldLabel label="Server Name" />
            <Input
              className="font-mono"
              placeholder="e.g. dev-box-1"
              tooltip="1–26 characters: lowercase letters a–z, numbers 0–9, and hyphens."
              isInvalid={!nameValid}
              value={name}
              onChange={(e) => setName(e.target.value.toLowerCase())}
            />
            {!nameValid && (
              <p className="mt-1 text-xs text-text-error-primary">
                Must match [a-z0-9-] and be at most 26 characters.
              </p>
            )}
          </div>

          {mode === "direct" ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <FieldLabel label="Provider Account" />
                <Select
                  value={account}
                  onChange={(e) => {
                    const next = e.target.value;
                    setAccount(next);
                    setLocation(getDefaultLocation(next));
                    setServerType(getDefaultServerType(next));
                  }}
                >
                  {selectableAccounts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <FieldLabel label="Location" />
                <Select
                  value={location}
                  options={locationOptions}
                  onValueChange={setLocation}
                />
              </div>
              <div>
                <FieldLabel label="Instance Size" />
                <Select
                  value={serverType}
                  options={serverTypeOptions}
                  onValueChange={setServerType}
                />
              </div>
            </div>
          ) : (
            <div>
              <FieldLabel label="Declared Failover Region" />
              <Select
                value={regionName}
                onChange={(e) => setRegionName(e.target.value)}
              >
                <option value="">Select a region…</option>
                {(regions ?? []).map((r) => (
                  <option key={r._id} value={r.name}>
                    {r.name} ({r.candidates.length} candidates)
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <FieldLabel label="Operating System" />
              <Select
                value={imageBase}
                onChange={(e) => setImageBase(e.target.value)}
              >
                {BASE_OS_IMAGES.map((img) => (
                  <option key={img.code} value={img.code}>
                    {img.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <FieldLabel label="Project / Tenant" />
              <Input
                placeholder="e.g. experiments"
                tooltip="Optional tag used to group costs and usage reports by project."
                value={tenant}
                onChange={(e) => setTenant(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <FieldLabel label="Reserved IP" />
              <Select
                value={reservedIp}
                onChange={(e) => setReservedIp(e.target.value)}
              >
                <option value="">Ephemeral public IP</option>
                {(ipsPage?.page ?? [])
                  .filter((ip) => ip.status === "created")
                  .map((ip) => (
                    <option key={ip.id} value={ip.id}>
                      {ip.name} ({ip.ip ?? ip.location})
                    </option>
                  ))}
              </Select>
            </div>
            <div>
              <FieldLabel label="Auto-Expire TTL (Hours)" />
              <Input
                type="number"
                min="1"
                placeholder="Never"
                tooltip="Optional lifetime in hours. Expired instances are flagged or pruned during sweeps."
                value={ttlHours}
                onChange={(e) => setTtlHours(e.target.value)}
              />
            </div>
          </div>

          <div>
            <FieldLabel label="Cloud-Init Boot Template" />
            <Select
              value={bootTemplateName}
              onChange={(e) => setBootTemplateName(e.target.value)}
            >
              <option value="">Default minimal cloud-init</option>
              {(bootTemplates ?? []).map((t) => (
                <option key={t._id} value={t.name}>
                  {t.name}
                </option>
              ))}
            </Select>
          </div>

          {(keySets ?? []).length > 0 && (
            <div>
              <FieldLabel label="SSH Key Sets" />
              <div className="flex flex-wrap gap-3">
                {(keySets ?? []).map((ks) => (
                  <Checkbox
                    key={ks._id}
                    size="sm"
                    isSelected={selectedKeySets.includes(ks.name)}
                    onChange={() =>
                      toggleItem(selectedKeySets, ks.name, setSelectedKeySets)
                    }
                    label={`${ks.name} (${ks.publicKeys.length})`}
                  />
                ))}
              </div>
            </div>
          )}

          {(firewalls ?? []).length > 0 && (
            <div>
              <FieldLabel label="Firewalls" />
              <div className="flex flex-wrap gap-3">
                {(firewalls ?? []).map((fw) => (
                  <Checkbox
                    key={fw._id}
                    size="sm"
                    isSelected={selectedFirewalls.includes(fw.name)}
                    onChange={() =>
                      toggleItem(
                        selectedFirewalls,
                        fw.name,
                        setSelectedFirewalls,
                      )
                    }
                    label={`${fw.name} (${fw.inbound.length} rules)`}
                  />
                ))}
              </div>
            </div>
          )}

          <Toggle
            checked={isProtected}
            onChange={setIsProtected}
            label="Enable Delete Protection"
            description="Prevents accidental deletion and automated sweeps until explicitly unprotected."
          />
        </div>
      </SlideOver>

      {/* Adopt Existing Resources Slide-over */}
      <SlideOver
        open={adoptOpen}
        onClose={() => setAdoptOpen(false)}
        title="Adopt Existing Cloud Resources"
        description="Brings existing resources into FleetDeck without replacing them—auto-protected and tagged with your Fleet ID where supported."
        footer={
          <>
            <span className="text-xs text-text-tertiary">
              Other fleets’ resources are never touched.
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setAdoptOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={submitting}
                onClick={() => void handleAdopt()}
              >
                {submitting ? "Starting…" : "Start Adoption"}
              </Button>
            </div>
          </>
        }
      >
        <div className="space-y-4">
          {errorMsg && (
            <div className="rounded-lg border border-border-error bg-bg-error-primary px-3.5 py-2.5 text-xs text-text-error-primary">
              {errorMsg}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel label="Provider Account" />
              <Select
                value={adoptAccount}
                onChange={(e) => setAdoptAccount(e.target.value)}
              >
                {selectableAccounts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <FieldLabel label="Resource Kind" />
              <Select
                value={adoptKind}
                onChange={(e) =>
                  setAdoptKind(e.target.value as typeof adoptKind)
                }
              >
                <option value="server">Server</option>
                <option value="reservedIp">Reserved IP</option>
                <option value="firewall">Firewall</option>
                <option value="sshKey">SSH Key</option>
                <option value="image">Image</option>
              </Select>
            </div>
          </div>

          <div>
            <FieldLabel label="Match by Name Prefix" />
            <Input
              placeholder="e.g. prod-worker-"
              tooltip="Matches resources whose provider name starts with this prefix (not supported for Reserved IPs)."
              value={adoptPrefix}
              onChange={(e) => setAdoptPrefix(e.target.value)}
            />
          </div>

          <div>
            <FieldLabel
              label="Match by Provider IDs"
              tooltip="Comma or newline-separated provider resource IDs."
            />
            <Textarea
              rows={2}
              className="font-mono text-xs"
              placeholder="e.g. 48291032, i-0abc123def"
              value={adoptIds}
              onChange={(e) => setAdoptIds(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel label="Label / Tag Key" />
              <Input
                placeholder="e.g. env"
                value={adoptLabelKey}
                onChange={(e) => setAdoptLabelKey(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel label="Label / Tag Value" />
              <Input
                placeholder="e.g. staging"
                value={adoptLabelValue}
                onChange={(e) => setAdoptLabelValue(e.target.value)}
              />
            </div>
          </div>

          <div>
            <FieldLabel label="Assign Project / Tenant" />
            <Input
              placeholder="e.g. legacy-infra"
              tooltip="Optional project label applied to adopted resources for cost grouping."
              value={adoptTenant}
              onChange={(e) => setAdoptTenant(e.target.value)}
            />
          </div>
        </div>
      </SlideOver>

      {/* Instance Detail Slide-over */}
      <SlideOver
        open={selected !== null}
        onClose={() => setSelectedId(null)}
        title={selected?.name ?? "Instance"}
        description={
          selected
            ? `${selected.provider} · ${selected.location ?? "—"} · ${selected.id}`
            : undefined
        }
      >
        {selected && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={selected.status} />
              <ProviderBadge provider={selected.provider} />
              {selected.protected && <Badge tone="neutral">Protected</Badge>}
              {selected.adopted && <Badge tone="brand">Adopted</Badge>}
              {sshReachable === true && (
                <Badge tone="success" dot>
                  SSH Port 22 Ready
                </Badge>
              )}
              {sshReachable === false && (
                <Badge tone="warning">SSH Unreachable</Badge>
              )}
            </div>

            {selected.ip &&
              selectedActions?.has("copy-ip") &&
              (() => {
                const selectedIp = selected.ip;
                return (
                  <Card className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs text-text-tertiary">
                          Public IPv4
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-text-primary tabular-nums select-text">
                          {selectedIp}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={probing}
                          onClick={() => void handleProbeSsh(selectedIp)}
                          iconLeading={<RefreshCw01 className="size-3.5" />}
                        >
                          Probe SSH
                        </Button>
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() =>
                            void ssh.copy({
                              id: selected.id,
                              name: selected.name,
                              ip: selectedIp,
                            })
                          }
                          iconLeading={<Copy01 className="size-3.5" />}
                        >
                          Copy
                        </Button>
                        <Button
                          variant="primary"
                          size="xs"
                          onClick={() =>
                            void ssh.open({
                              id: selected.id,
                              name: selected.name,
                              ip: selectedIp,
                            })
                          }
                          iconLeading={<TerminalBrowser className="size-3.5" />}
                        >
                          SSH
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })()}

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-border-secondary bg-bg-secondary p-3">
                <div className="text-text-tertiary">Provider ID</div>
                <div className="mt-1 truncate font-mono text-text-primary">
                  {selected.providerId ?? "Pending…"}
                </div>
              </div>
              <div className="rounded-lg border border-border-secondary bg-bg-secondary p-3">
                <div className="text-text-tertiary">Fleet ID</div>
                <div className="mt-1 font-mono text-text-primary">
                  {selected.fleetId}
                </div>
              </div>
              <div className="rounded-lg border border-border-secondary bg-bg-secondary p-3">
                <div className="text-text-tertiary">Observed State</div>
                <div className="mt-1 font-mono text-text-primary">
                  {selected.observed?.state ?? "—"}
                </div>
              </div>
              <div className="rounded-lg border border-border-secondary bg-bg-secondary p-3">
                <div className="text-text-tertiary">Cost Source</div>
                <div className="mt-1 font-mono text-text-primary">
                  {selected.costAtCreation?.source ?? "unknown"}
                </div>
              </div>
            </div>

            <div className="space-y-2 border-t border-border-secondary pt-4">
              {isGone(selected.status) || !selectedActions ? (
                <div className="text-sm text-text-tertiary">
                  {selected.status === "deleting"
                    ? "This server is being destroyed."
                    : "This server was destroyed."}
                </div>
              ) : (
                <>
                  <div className="text-xs font-semibold text-text-secondary">
                    Lifecycle Controls
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {selectedActions.has("power-on") && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void powerWithToast(selected, "on")}
                        iconLeading={<Power01 className="size-3.5" />}
                      >
                        Power On
                      </Button>
                    )}
                    {selectedActions.has("power-off") && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void powerWithToast(selected, "off")}
                      >
                        Power Off
                      </Button>
                    )}
                    {selectedActions.has("reboot") && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void powerWithToast(selected, "reboot")}
                      >
                        Reboot
                      </Button>
                    )}
                    {selectedActions.has("snapshot") && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void snapshotWithToast(selected)}
                        iconLeading={<Camera01 className="size-3.5" />}
                      >
                        Snapshot
                      </Button>
                    )}
                    {selectedActions.has("protect-toggle") && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void protectWithToast(selected)}
                        iconLeading={
                          selected.protected ? (
                            <LockUnlocked01 className="size-3.5" />
                          ) : (
                            <Lock01 className="size-3.5" />
                          )
                        }
                      >
                        {selected.protected ? "Unprotect" : "Protect"}
                      </Button>
                    )}
                    {selectedActions.has("delete") && (
                      <Button
                        variant="destructive"
                        size="sm"
                        disabled={selected.protected}
                        onClick={() => void destroyWithToast(selected)}
                        iconLeading={<Trash01 className="size-3.5" />}
                      >
                        Destroy
                      </Button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </SlideOver>
    </div>
  );
}
