import { api } from "@convex/_generated/api";
import type { ResourceInfo } from "@sayedhfatimi/convex-fleet";
import {
  Camera01,
  Copy01,
  DownloadCloud02,
  Globe02,
  Key01,
  Plus,
  RefreshCcw01,
  Shield01,
  Trash01,
} from "@untitledui/icons";
import { useMutation, useQuery } from "convex/react";
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
  useEffect,
  useState,
} from "react";
import { AdoptDialog } from "@/components/adopt/AdoptDialog";
import { Tabs } from "@/components/application/tabs/tabs";
import {
  ContextMenuOverlay,
  Dropdown,
  useContextMenu,
} from "@/components/base/dropdown/context-menu";
import { Tooltip, TooltipTrigger } from "@/components/base/tooltip/tooltip";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { FieldLabel, Input, Select, Textarea } from "@/components/ui/Controls";
import { NoProvidersState } from "@/components/ui/NoProvidersState";
import { EmptyState } from "@/components/ui/Overlay";
import { ProviderBadge, StatusBadge } from "@/components/ui/ResourceBadge";
import { useAccountOptions } from "@/hooks/useCredentialStatus";
import { RESOURCE_ADOPT_KINDS } from "@/lib/adopt";
import {
  formatLocationName,
  getDefaultLocation,
  getLocationOptions,
} from "@/lib/providerCatalog";
import { canRefresh, refreshWithToast } from "@/lib/refresh";
import { canCreateReservedIp } from "@/lib/reservedIp";
import { hasSelectionWithin } from "@/lib/selection";
import { type LocalSshKey, readLocalSshKeys } from "@/lib/tauri";

type InfraTab = "keys" | "firewalls" | "ips" | "images";

type FirewallPreset = {
  id: string;
  label: string;
  summary: string;
  name: string;
  protocol: "tcp" | "udp" | "icmp";
  ports: string;
  sources: string;
};

const FIREWALL_PRESETS: readonly FirewallPreset[] = [
  {
    id: "web-ssh",
    label: "Web + SSH",
    summary: "TCP 22, 80, 443",
    name: "web-ssh",
    protocol: "tcp",
    ports: "22,80,443",
    sources: "0.0.0.0/0, ::/0",
  },
  {
    id: "web-only",
    label: "Web Server",
    summary: "TCP 80, 443",
    name: "web-public",
    protocol: "tcp",
    ports: "80,443",
    sources: "0.0.0.0/0, ::/0",
  },
  {
    id: "ssh-only",
    label: "SSH Only",
    summary: "TCP 22",
    name: "ssh-admin",
    protocol: "tcp",
    ports: "22",
    sources: "0.0.0.0/0, ::/0",
  },
  {
    id: "private-db",
    label: "Private DB",
    summary: "TCP 5432, 6379 (LAN)",
    name: "private-db",
    protocol: "tcp",
    ports: "5432,6379",
    sources: "10.0.0.0/8, 172.16.0.0/12",
  },
  {
    id: "wireguard",
    label: "WireGuard VPN",
    summary: "UDP 51820",
    name: "wireguard-vpn",
    protocol: "udp",
    ports: "51820",
    sources: "0.0.0.0/0, ::/0",
  },
  {
    id: "ping",
    label: "ICMP Ping",
    summary: "ICMP echo",
    name: "icmp-health",
    protocol: "icmp",
    ports: "",
    sources: "0.0.0.0/0, ::/0",
  },
];

/**
 * A resource card's right-click menu: "Refresh from Provider" where
 * convex-fleet would read the row; a plain card otherwise. With text of the
 * card selected, the right-click is left to the app-wide menu, so its Copy
 * stays in reach. The menu's anchor sits inside the wrapper, so the list's
 * spacing sees one child per card.
 */
function ResourceCardMenu({
  resource,
  label,
  onRefresh,
  children,
}: {
  resource: ResourceInfo;
  label: string;
  onRefresh: () => void;
  children: ReactNode;
}) {
  const menu = useContextMenu<undefined>();
  if (!canRefresh(resource)) return <>{children}</>;
  const trigger = menu.getTriggerProps(undefined);
  // The open menu renders in a portal, whose events still bubble here
  // through React: only events from the card itself open it.
  const fromCard = (event: SyntheticEvent<HTMLElement>) =>
    event.currentTarget.contains(event.target as Node);
  const props = {
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      if (!fromCard(event)) return;
      if (hasSelectionWithin(window.getSelection(), event.currentTarget)) {
        return;
      }
      trigger.onContextMenu(event);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (fromCard(event)) trigger.onKeyDown(event);
    },
  };
  return (
    <div {...props}>
      {children}
      <ContextMenuOverlay
        isOpen={menu.isOpen}
        onOpenChange={menu.setOpen}
        point={menu.point}
        anchorRef={menu.anchorRef}
        ariaLabel={`Context menu for ${label}`}
        onAction={(key) => {
          if (key === "refresh") onRefresh();
        }}
      >
        <Dropdown.Item id="refresh" icon={RefreshCcw01}>
          Refresh from Provider
        </Dropdown.Item>
      </ContextMenuOverlay>
    </div>
  );
}

/** The card's own Refresh button, shown where the menu offers it. */
function RefreshButton({
  resource,
  label,
  onRefresh,
}: {
  resource: ResourceInfo;
  label: string;
  onRefresh: () => void;
}) {
  if (!canRefresh(resource)) return null;
  return (
    <Tooltip title="Refresh from Provider">
      <TooltipTrigger
        aria-label={`Refresh ${label} from provider`}
        onPress={onRefresh}
        className="cursor-pointer rounded p-1 text-text-quaternary hover:bg-bg-tertiary hover:text-text-primary"
      >
        <RefreshCcw01 className="size-4" />
      </TooltipTrigger>
    </Tooltip>
  );
}

export function InfrastructurePage() {
  const [tab, setTab] = useState<InfraTab>("keys");
  const [adoptOpen, setAdoptOpen] = useState(false);

  const keySets = useQuery(api.infrastructure.listKeySets);
  const configured = useAccountOptions();
  const accountOptions = configured ?? [];
  const noProviders = configured !== undefined && configured.length === 0;
  const firewalls = useQuery(api.infrastructure.listFirewalls);
  const ipsPage = useQuery(api.servers.listResources, {
    kind: "reservedIp",
    numItems: 100,
  });
  const imagesPage = useQuery(api.servers.listResources, {
    kind: "image",
    numItems: 100,
  });

  const saveKeySet = useMutation(api.infrastructure.saveKeySet);
  const deleteKeySet = useMutation(api.infrastructure.deleteKeySet);
  const saveFirewall = useMutation(api.infrastructure.saveFirewall);
  const deleteFirewall = useMutation(api.infrastructure.deleteFirewall);
  const createReservedIp = useMutation(api.servers.createReservedIp);
  const deleteResource = useMutation(api.servers.deleteResource);
  const copyImage = useMutation(api.servers.copyImage);
  const refreshResource = useMutation(api.servers.refreshResource);
  const refresh = (r: ResourceInfo, label: string) => () =>
    void refreshWithToast(() => refreshResource({ id: r.id }), label);

  // Key Set state
  const [ksName, setKsName] = useState("");
  const [ksKeys, setKsKeys] = useState("");
  const [localKeys, setLocalKeys] = useState<LocalSshKey[]>([]);

  // Firewall state
  const [fwName, setFwName] = useState("");
  const [fwPorts, setFwPorts] = useState("22,80,443");
  const [fwProtocol, setFwProtocol] = useState<"tcp" | "udp" | "icmp">("tcp");
  const [fwSources, setFwSources] = useState("0.0.0.0/0, ::/0");

  // Reserved IP state
  const [ipAccount, setIpAccount] = useState("");
  const [ipLocation, setIpLocation] = useState("");
  // The first configured account until the user picks one, and again if
  // theirs stops being configured.
  const firstAccount = configured?.[0]?.id;
  const ipAccountOffered = configured?.some((a) => a.id === ipAccount) ?? true;
  useEffect(() => {
    if (ipAccountOffered || firstAccount === undefined) return;
    setIpAccount(firstAccount);
    setIpLocation(getDefaultLocation(firstAccount));
  }, [ipAccountOffered, firstAccount]);
  const [ipName, setIpName] = useState("");
  const ipCatalog = useQuery(api.infrastructure.readCatalog, {
    account: ipAccount,
  });
  const ipLocationOptions = getLocationOptions(ipAccount, ipCatalog?.locations);

  // Image copy target
  const [copyTarget, setCopyTarget] = useState<Record<string, string>>({});

  const handleScanLocalKeys = async () => {
    const found = await readLocalSshKeys();
    setLocalKeys(found);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
            Infrastructure
          </h1>
          <p className="mt-1 text-sm text-text-tertiary">
            Manage declarative SSH Key Sets and Firewalls (provisioned on-demand
            by convex-fleet), plus Reserved IPs and Snapshots/Images.
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => setAdoptOpen(true)}
          iconLeading={<DownloadCloud02 className="size-4" />}
        >
          Adopt Resources
        </Button>
      </div>

      <AdoptDialog
        open={adoptOpen}
        onClose={() => setAdoptOpen(false)}
        kinds={RESOURCE_ADOPT_KINDS}
        accounts={configured}
        title="Adopt Existing Resources"
        description="Brings existing reserved IPs, firewalls, SSH keys and images into FleetDeck without replacing them—auto-protected and tagged with your Fleet ID where supported."
      />

      {/* Official Untitled UI React Aria Tabs */}
      <Tabs
        selectedKey={tab}
        onSelectionChange={(key) => setTab(String(key) as InfraTab)}
        className="space-y-6"
      >
        <Tabs.List
          aria-label="Infrastructure sections"
          type="underline"
          size="sm"
        >
          {(
            [
              {
                id: "keys",
                label: "SSH Key Sets",
                count: keySets?.length ?? 0,
              },
              {
                id: "firewalls",
                label: "Firewalls",
                count: firewalls?.length ?? 0,
              },
              {
                id: "ips",
                label: "Reserved IPs",
                count: ipsPage?.page.length ?? 0,
              },
              {
                id: "images",
                label: "Images & Snapshots",
                count: imagesPage?.page.length ?? 0,
              },
            ] as const
          ).map((t) => (
            <Tabs.Item key={t.id} id={t.id} badge={t.count}>
              {t.label}
            </Tabs.Item>
          ))}
        </Tabs.List>

        {/* SSH KEY SETS */}
        <Tabs.Panel id="keys">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
            <Card className="lg:col-span-2">
              <CardHeader
                title="New SSH Key Set"
                description="Imported keys are registered across providers automatically on first server create."
                actions={
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => void handleScanLocalKeys()}
                  >
                    Scan ~/.ssh
                  </Button>
                }
              />
              <div className="space-y-4 p-5">
                {localKeys.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-border-secondary bg-bg-secondary p-3">
                    <div className="text-[11px] font-medium text-text-tertiary">
                      Found in ~/.ssh (click to append):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {localKeys.map((k) => (
                        <button
                          key={k.path}
                          type="button"
                          onClick={() =>
                            setKsKeys((prev) =>
                              prev.trim()
                                ? `${prev.trim()}\n${k.publicKey}`
                                : k.publicKey,
                            )
                          }
                          className="cursor-pointer rounded-md border border-border-primary bg-bg-primary px-2 py-1 font-mono text-[11px] text-text-secondary hover:border-brand-500"
                        >
                          + {k.filename}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div>
                  <FieldLabel label="Key Set Name" />
                  <Input
                    className="font-mono"
                    placeholder="e.g. ops"
                    value={ksName}
                    onChange={(e) => setKsName(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel
                    label="SSH Public Keys"
                    hint="One public key per line"
                  />
                  <Textarea
                    rows={4}
                    className="font-mono text-xs"
                    placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA... user@host"
                    value={ksKeys}
                    onChange={(e) => setKsKeys(e.target.value)}
                  />
                </div>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!ksName.trim() || !ksKeys.trim()}
                  onClick={async () => {
                    await saveKeySet({
                      name: ksName,
                      publicKeys: ksKeys.split("\n"),
                    });
                    setKsName("");
                    setKsKeys("");
                  }}
                >
                  Save Key Set
                </Button>
              </div>
            </Card>

            <div className="space-y-3 lg:col-span-3">
              {(keySets ?? []).length === 0 ? (
                <EmptyState
                  icon={<Key01 className="size-5" />}
                  title="No SSH Key Sets yet"
                  description="Scan ~/.ssh or paste your SSH public key so newly launched instances are immediately accessible."
                />
              ) : (
                (keySets ?? []).map((ks) => (
                  <Card key={ks._id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-text-primary">
                            {ks.name}
                          </span>
                          <Badge tone="neutral">
                            {ks.publicKeys.length} key(s)
                          </Badge>
                        </div>
                        <div className="mt-2 space-y-1">
                          {ks.publicKeys.map((pk) => (
                            <div
                              key={pk}
                              className="truncate font-mono text-[11px] text-text-tertiary max-w-md"
                            >
                              {pk}
                            </div>
                          ))}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => void deleteKeySet({ id: ks._id })}
                      >
                        <Trash01 className="size-4 text-text-error-primary" />
                      </Button>
                    </div>
                  </Card>
                ))
              )}
            </div>
          </div>
        </Tabs.Panel>

        {/* FIREWALLS */}
        <Tabs.Panel id="firewalls">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
            <Card className="lg:col-span-2">
              <CardHeader
                title="New Declarative Firewall"
                description="Pick a preset or define custom inbound rules. Materialised automatically on first use."
              />
              <div className="space-y-4 p-5">
                <div>
                  <FieldLabel
                    label="Quick Presets"
                    tooltip="One-click starting points for common workloads. You can edit any field below before saving."
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    {FIREWALL_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setFwName(preset.name);
                          setFwProtocol(preset.protocol);
                          setFwPorts(preset.ports);
                          setFwSources(preset.sources);
                        }}
                        className="flex cursor-pointer flex-col items-start rounded-lg border border-border-secondary bg-bg-secondary px-2.5 py-2 text-left transition-colors hover:border-ring/60 hover:bg-primary_hover"
                      >
                        <span className="text-xs font-medium text-text-primary">
                          {preset.label}
                        </span>
                        <span className="mt-0.5 font-mono text-[10px] text-text-tertiary">
                          {preset.summary}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <FieldLabel label="Firewall Name" />
                  <Input
                    className="font-mono"
                    placeholder="e.g. web-ssh"
                    value={fwName}
                    onChange={(e) => setFwName(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <FieldLabel label="Protocol" />
                    <Select
                      value={fwProtocol}
                      onChange={(e) =>
                        setFwProtocol(e.target.value as typeof fwProtocol)
                      }
                    >
                      <option value="tcp">TCP</option>
                      <option value="udp">UDP</option>
                      <option value="icmp">ICMP</option>
                    </Select>
                  </div>
                  <div>
                    <FieldLabel label="Ports" />
                    <Input
                      className="font-mono"
                      tooltip="Comma-separated ports or ranges (e.g. 22,80,443 or 8000-8080)."
                      value={fwPorts}
                      onChange={(e) => setFwPorts(e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <FieldLabel label="Allowed Source CIDRs" />
                  <Input
                    className="font-mono"
                    tooltip="Comma-separated IPv4/IPv6 CIDR blocks permitted to reach these ports."
                    value={fwSources}
                    onChange={(e) => setFwSources(e.target.value)}
                  />
                </div>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!fwName.trim()}
                  onClick={async () => {
                    const sources = fwSources
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean);
                    const portList = fwPorts
                      .split(",")
                      .map((p) => p.trim())
                      .filter(Boolean);
                    const inbound =
                      fwProtocol === "icmp" || portList.length === 0
                        ? [{ protocol: fwProtocol, sources }]
                        : portList.map((ports) => ({
                            protocol: fwProtocol,
                            ports,
                            sources,
                          }));
                    await saveFirewall({ name: fwName, inbound });
                    setFwName("");
                  }}
                >
                  Save Firewall
                </Button>
              </div>
            </Card>

            <div className="space-y-3 lg:col-span-3">
              {(firewalls ?? []).length === 0 ? (
                <EmptyState
                  icon={<Shield01 className="size-5" />}
                  title="No Firewalls declared"
                  description="Define reusable inbound rule sets once and attach them across any supported cloud provider."
                />
              ) : (
                (firewalls ?? []).map((fw) => (
                  <Card key={fw._id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="font-mono text-sm font-semibold text-text-primary">
                          {fw.name}
                        </span>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {fw.inbound.map((r) => (
                            <Badge
                              key={`${r.protocol}-${r.ports ?? "all"}-${r.sources.join(",")}`}
                              tone="neutral"
                            >
                              {r.protocol.toUpperCase()} {r.ports ?? "ALL"} ←{" "}
                              {r.sources.join(", ")}
                            </Badge>
                          ))}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => void deleteFirewall({ id: fw._id })}
                      >
                        <Trash01 className="size-4 text-text-error-primary" />
                      </Button>
                    </div>
                  </Card>
                ))
              )}
            </div>
          </div>
        </Tabs.Panel>

        {/* RESERVED IPS */}
        <Tabs.Panel id="ips">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
            <Card className="lg:col-span-2">
              <CardHeader
                title="Allocate Reserved IP"
                description="Outlives individual servers and can be pinned at launch."
              />
              {noProviders ? (
                <div className="p-5">
                  <NoProvidersState what="allocate a reserved IP" />
                </div>
              ) : (
                <div className="space-y-4 p-5">
                  <div>
                    <FieldLabel label="Provider Account" />
                    <Select
                      value={ipAccount}
                      options={accountOptions.map((a) => ({
                        value: a.id,
                        label: a.label,
                      }))}
                      onValueChange={(next) => {
                        setIpAccount(next);
                        setIpLocation(getDefaultLocation(next));
                      }}
                    />
                  </div>
                  <div>
                    <FieldLabel
                      label="Location"
                      tooltip="Only locations offered by the selected cloud provider are shown."
                    />
                    <Select
                      value={ipLocation}
                      onChange={(e) => setIpLocation(e.target.value)}
                    >
                      {ipLocationOptions.map((loc) => (
                        <option key={loc.value} value={loc.value}>
                          {loc.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <FieldLabel label="Label Name" />
                    <Input
                      className="font-mono"
                      placeholder="ingress-ip-1"
                      tooltip="Optional friendly name for identifying this reserved IP when launching servers."
                      value={ipName}
                      onChange={(e) => setIpName(e.target.value)}
                    />
                  </div>
                  <Button
                    disabled={
                      !canCreateReservedIp({
                        account: ipAccount,
                        location: ipLocation,
                      })
                    }
                    variant="primary"
                    className="w-full"
                    onClick={async () => {
                      await createReservedIp({
                        account: ipAccount,
                        location: ipLocation.trim(),
                        name: ipName.trim() || undefined,
                      });
                      setIpName("");
                    }}
                    iconLeading={<Plus className="size-4" />}
                  >
                    Create Reserved IP
                  </Button>
                </div>
              )}
            </Card>

            <div className="space-y-3 lg:col-span-3">
              {(ipsPage?.page ?? []).length === 0 ? (
                <EmptyState
                  icon={<Globe02 className="size-5" />}
                  title="No Reserved IPs allocated"
                  description="Allocate a static IP address and bind it when launching new servers."
                />
              ) : (
                (ipsPage?.page ?? []).map((ip) => (
                  <ResourceCardMenu
                    key={ip.id}
                    resource={ip}
                    label={ip.ip ?? ip.name}
                    onRefresh={refresh(ip, ip.ip ?? ip.name)}
                  >
                    <Card className="p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-semibold text-text-primary select-text">
                              {ip.ip ?? ip.name}
                            </span>
                            <ProviderBadge provider={ip.provider} />
                            <StatusBadge status={ip.status} />
                          </div>
                          <div className="mt-1 text-xs text-text-tertiary">
                            {formatLocationName(ip.provider, ip.location)} ·{" "}
                            <span className="font-mono">{ip.name}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <RefreshButton
                            resource={ip}
                            label={ip.ip ?? ip.name}
                            onRefresh={refresh(ip, ip.ip ?? ip.name)}
                          />
                          <Button
                            variant="ghost"
                            size="xs"
                            disabled={ip.protected}
                            onClick={() => void deleteResource({ id: ip.id })}
                          >
                            <Trash01 className="size-4 text-text-error-primary" />
                          </Button>
                        </div>
                      </div>
                    </Card>
                  </ResourceCardMenu>
                ))
              )}
            </div>
          </div>
        </Tabs.Panel>

        {/* IMAGES & SNAPSHOTS */}
        <Tabs.Panel id="images">
          <div className="space-y-3">
            {(imagesPage?.page ?? []).length === 0 ? (
              <EmptyState
                icon={<Camera01 className="size-5" />}
                title="No Snapshots or Images yet"
                description="Take a snapshot from any server's detail slide-over, then copy it across locations or launch new instances from it."
              />
            ) : (
              (imagesPage?.page ?? []).map((img) => (
                <ResourceCardMenu
                  key={img.id}
                  resource={img}
                  label={img.name}
                  onRefresh={refresh(img, img.name)}
                >
                  <Card className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-text-primary">
                            {img.name}
                          </span>
                          <ProviderBadge provider={img.provider} />
                          <StatusBadge status={img.status} />
                        </div>
                        <div className="mt-1 text-xs text-text-tertiary">
                          Location:{" "}
                          {img.location
                            ? formatLocationName(img.provider, img.location)
                            : "Global"}{" "}
                          ·{" "}
                          <span className="font-mono select-text">
                            {img.id}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Select
                          aria-label={`Copy target location for ${img.name}`}
                          className="h-8 w-56"
                          placeholder="Target location…"
                          value={copyTarget[img.id] ?? ""}
                          onChange={(e) =>
                            setCopyTarget({
                              ...copyTarget,
                              [img.id]: e.target.value,
                            })
                          }
                        >
                          <option value="">Select destination…</option>
                          {getLocationOptions(img.provider).map((loc) => (
                            <option key={loc.value} value={loc.value}>
                              {loc.label}
                            </option>
                          ))}
                        </Select>
                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={!copyTarget[img.id]?.trim()}
                          onClick={() => {
                            const loc = copyTarget[img.id]?.trim();
                            if (loc) {
                              void copyImage({ image: img.id, location: loc });
                            }
                          }}
                          iconLeading={<Copy01 className="size-3.5" />}
                        >
                          Copy
                        </Button>
                        <RefreshButton
                          resource={img}
                          label={img.name}
                          onRefresh={refresh(img, img.name)}
                        />
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={img.protected}
                          onClick={() => void deleteResource({ id: img.id })}
                        >
                          <Trash01 className="size-4 text-text-error-primary" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                </ResourceCardMenu>
              ))
            )}
          </div>
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
