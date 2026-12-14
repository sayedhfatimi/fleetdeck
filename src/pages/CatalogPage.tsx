import { api } from "@convex/_generated/api";
import { CpuChip01, RefreshCw01 } from "@untitledui/icons";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { Tabs } from "@/components/application/tabs/tabs";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Controls";
import { NoProvidersState } from "@/components/ui/NoProvidersState";
import { EmptyState } from "@/components/ui/Overlay";
import { ProviderBadge } from "@/components/ui/ResourceBadge";
import { useAccountOptions } from "@/hooks/useCredentialStatus";
import { onlyConfigured, providersOf } from "@/lib/accounts";
import {
  CATALOG_TABS,
  type CatalogTab,
  catalogFilterOptions,
} from "@/lib/catalog";
import { formatMoney } from "@/lib/currency";

export function CatalogPage() {
  const configured = useAccountOptions();
  const noProviders = configured !== undefined && configured.length === 0;
  const [accountFilter, setAccountFilter] = useState("");
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<CatalogTab>("types");
  const filterOptions = useMemo(
    () => catalogFilterOptions(configured ?? []),
    [configured],
  );

  // A filter on an account that is no longer configured falls back to all.
  const filterOffered =
    accountFilter === "" ||
    (configured?.some((a) => a.id === accountFilter) ?? true);
  useEffect(() => {
    if (!filterOffered) setAccountFilter("");
  }, [filterOffered]);

  const catalog = useQuery(api.infrastructure.readCatalog, {
    ...(accountFilter ? { account: accountFilter } : {}),
  });
  const capabilitiesMatrix = useQuery(api.infrastructure.getCapabilitiesMatrix);
  const syncCatalogNow = useMutation(api.infrastructure.syncCatalogNow);
  const [syncing, setSyncing] = useState(false);

  const types = useMemo(
    () => onlyConfigured(catalog?.types ?? [], configured ?? []),
    [catalog, configured],
  );
  const matrix = useMemo(() => {
    const providers = providersOf(configured ?? []);
    return (capabilitiesMatrix ?? []).filter((row) =>
      providers.has(row.provider),
    );
  }, [capabilitiesMatrix, configured]);

  const filteredTypes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = types;
    if (!q) return list.slice(0, 100);
    return list
      .filter(
        (t) =>
          t.type.toLowerCase().includes(q) ||
          t.account.toLowerCase().includes(q),
      )
      .slice(0, 100);
  }, [types, search]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await syncCatalogNow();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
            Catalog & Capabilities
          </h1>
          <p className="mt-1 text-sm text-text-tertiary">
            Synced specs, locations, pricing, and adapter capability matrix for
            your configured providers.
          </p>
        </div>
        <Button
          variant="secondary"
          disabled={syncing}
          onClick={() => void handleSync()}
          iconLeading={
            <RefreshCw01
              className={`size-4 ${syncing ? "animate-spin" : ""}`}
            />
          }
        >
          Sync Catalog Now
        </Button>
      </div>

      <Tabs
        selectedKey={tab}
        onSelectionChange={(key) => setTab(String(key) as CatalogTab)}
        className="space-y-6"
      >
        <Tabs.List aria-label="Catalog sections" type="underline" size="sm">
          {CATALOG_TABS.map((t) => (
            <Tabs.Item
              key={t.id}
              id={t.id}
              badge={t.id === "types" ? types.length : matrix.length}
            >
              {t.label}
            </Tabs.Item>
          ))}
        </Tabs.List>

        <Tabs.Panel id="types">
          {/* Synced Server Types */}
          {noProviders ? (
            <NoProvidersState what="sync and browse its server types" />
          ) : (
            <Card>
              <CardHeader
                title={`Synced Server Types (${types.length})`}
                description="Populated hourly by syncCatalog for every configured provider account."
                actions={
                  <div className="flex items-center gap-2">
                    <Select
                      aria-label="Provider"
                      className="h-8 w-52 text-xs"
                      value={accountFilter}
                      options={filterOptions}
                      onValueChange={setAccountFilter}
                    />
                    <Input
                      className="h-8 w-48 text-xs"
                      placeholder="Filter type (e.g. cx22)…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                }
              />
              {filteredTypes.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    icon={<CpuChip01 className="size-5" />}
                    title="No synced catalog types yet"
                    description="Add an API key in Settings and run Sync Catalog to populate live server types, locations, stock signals, and pricing."
                    action={
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void handleSync()}
                      >
                        Sync Catalog
                      </Button>
                    }
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border-secondary bg-bg-secondary text-xs font-medium text-text-tertiary">
                      <tr>
                        <th className="px-5 py-3">Type</th>
                        <th className="px-4 py-3">Provider</th>
                        <th className="px-4 py-3">Specs</th>
                        <th className="px-4 py-3">Locations</th>
                        <th className="px-4 py-3 text-right">From Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-secondary">
                      {filteredTypes.map((t) => {
                        const sampleLoc = t.locations[0];
                        return (
                          <tr
                            key={`${t.account}-${t.type}`}
                            className="hover:bg-bg-secondary/60"
                          >
                            <td className="px-5 py-3 font-mono text-xs font-semibold text-text-primary">
                              {t.type}
                            </td>
                            <td className="px-4 py-3">
                              <ProviderBadge provider={t.account} />
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-text-secondary tabular-nums">
                              {t.cpus} vCPU · {(t.memoryMb / 1024).toFixed(1)}{" "}
                              GB · {t.diskGb} GB {t.arch ?? ""}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-text-tertiary">
                              {t.locations
                                .slice(0, 4)
                                .map((l) => l.code)
                                .join(", ")}
                              {t.locations.length > 4
                                ? ` +${t.locations.length - 4}`
                                : ""}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs text-text-primary tabular-nums">
                              {sampleLoc?.hourly && t.currency
                                ? `${formatMoney(Number(sampleLoc.hourly), t.currency, 4)}/hr`
                                : sampleLoc?.monthly && t.currency
                                  ? `${formatMoney(Number(sampleLoc.monthly), t.currency, 2)}/mo`
                                  : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </Tabs.Panel>

        <Tabs.Panel id="capabilities">
          {/* Provider Capabilities Matrix */}
          {noProviders ? (
            <NoProvidersState what="see what it supports" />
          ) : (
            <Card>
              <CardHeader
                title="Provider Capabilities Matrix"
                description="Read directly from convex-fleet's fleet.capabilities(provider)—nothing is flattened or guessed."
              />
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border-secondary bg-bg-secondary font-medium text-text-tertiary">
                    <tr>
                      <th className="px-5 py-3">Provider</th>
                      <th className="px-3 py-3">Reserved IPs</th>
                      <th className="px-3 py-3">Firewalls</th>
                      <th className="px-3 py-3">SSH Keys</th>
                      <th className="px-3 py-3">Images / Copy</th>
                      <th className="px-3 py-3">Stock / Quotas</th>
                      <th className="px-3 py-3">Pricing</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-secondary">
                    {matrix.map((row) => {
                      const c = row.capabilities;
                      return (
                        <tr key={row.id}>
                          <td className="px-5 py-3 font-medium text-text-primary">
                            {row.label}
                          </td>
                          <td className="px-3 py-3">
                            {c.reservedIps ? (
                              <Badge tone="success">
                                {c.reservedIps.attach}
                              </Badge>
                            ) : (
                              <Badge tone="neutral">No</Badge>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            {c.firewalls ? (
                              <Badge tone="success">
                                {c.firewalls.attach}
                                {c.firewalls.outbound ? " +out" : ""}
                              </Badge>
                            ) : (
                              <Badge tone="neutral">No</Badge>
                            )}
                          </td>
                          <td className="px-3 py-3 font-mono text-text-secondary">
                            {c.sshKeys || "none"} ({c.scope.sshKey})
                          </td>
                          <td className="px-3 py-3 font-mono text-text-secondary">
                            {c.images
                              ? `${c.images.regional ? "regional" : "global"} / ${c.images.copy || "no-copy"}`
                              : "none"}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex gap-1">
                              {c.stock && <Badge tone="brand">stock</Badge>}
                              {c.quotas && <Badge tone="brand">quotas</Badge>}
                              {!c.stock && !c.quotas && (
                                <span className="text-text-quaternary">—</span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <Badge
                              tone={
                                c.prices === "complete"
                                  ? "success"
                                  : c.prices === "bestEffort"
                                    ? "warning"
                                    : "neutral"
                              }
                            >
                              {c.prices || "none"}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
