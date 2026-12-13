import { api } from "@convex/_generated/api";
import { AlertTriangle, BarChartSquare02, Download01 } from "@untitledui/icons";
import { useQuery } from "convex/react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, MetricCard } from "@/components/ui/Card";
import { Select } from "@/components/ui/Controls";
import { EmptyState } from "@/components/ui/Overlay";
import {
  convertCurrency,
  formatMoney,
  formatMultiCurrencyTotals,
  parseFxRates,
} from "@/lib/currency";

type WindowPreset = "mtd" | "7d" | "30d" | "24h";

export function UsagePage() {
  const [preset, setPreset] = useState<WindowPreset>("mtd");
  const settingsBundle = useQuery(api.settings.getDeckSettings);
  const burnRate = useQuery(api.usage.getLiveBurnRate);

  const [now] = useState(() => Date.now());
  const from = useMemo(() => {
    const d = new Date(now);
    if (preset === "24h") return now - 24 * 3_600_000;
    if (preset === "7d") return now - 7 * 24 * 3_600_000;
    if (preset === "30d") return now - 30 * 24 * 3_600_000;
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  }, [now, preset]);

  const usage = useQuery(api.usage.getReactiveUsage, { from, to: now });

  const settings = settingsBundle?.settings;
  const preferredCurrency = settings?.preferredCurrency ?? "USD";
  const showConverted = settings?.showConvertedTotals ?? false;
  const fxRates = useMemo(
    () => parseFxRates(settings?.fxRatesJson),
    [settings?.fxRatesJson],
  );

  const lines = usage?.report.lines ?? [];
  const totalsByCurrency = useMemo(() => {
    const map: Record<string, number> = {};
    for (const line of lines) {
      if (line.currency && line.cost) {
        map[line.currency] =
          (map[line.currency] ?? 0) + Number.parseFloat(line.cost);
      }
    }
    return map;
  }, [lines]);

  const totalHours = useMemo(
    () => lines.reduce((acc, l) => acc + l.hours, 0),
    [lines],
  );

  const formattedTotal = formatMultiCurrencyTotals(totalsByCurrency, {
    preferredCurrency,
    showConvertedTotals: showConverted,
    fxRates,
    decimals: 2,
  });

  const projectedMonthly = useMemo(() => {
    const projected: Record<string, number> = {};
    for (const [cur, hr] of Object.entries(burnRate?.hourlyByCurrency ?? {})) {
      projected[cur] = hr * 730;
    }
    return formatMultiCurrencyTotals(projected, {
      preferredCurrency,
      showConvertedTotals: showConverted,
      fxRates,
      suffix: "/mo",
      decimals: 2,
    });
  }, [burnRate, preferredCurrency, showConverted, fxRates]);

  const handleExportCsv = () => {
    const header = [
      "tenant",
      "account",
      "kind",
      "resources",
      "hours",
      "currency",
      "cost",
    ];
    const rows = lines.map((l) => [
      l.tenant ?? "",
      l.account,
      l.kind,
      String(l.resources),
      l.hours.toFixed(4),
      l.currency ?? "",
      l.cost ?? "",
    ]);
    const csv = [header, ...rows].map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fleetdeck-usage-${preset}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
            Usage & Billing Estimates
          </h1>
          <p className="mt-1 text-sm text-text-tertiary">
            Exact resource-hours and creation-time catalog pricing summed via
            convex-fleet’s usagePage & mergeUsage.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Select
            className="w-48"
            value={preset}
            onChange={(e) => setPreset(e.target.value as WindowPreset)}
          >
            <option value="mtd">Month to Date</option>
            <option value="24h">Last 24 Hours</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </Select>
          <Button
            variant="secondary"
            disabled={lines.length === 0}
            onClick={handleExportCsv}
            iconLeading={<Download01 className="size-4" />}
          >
            Export CSV
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <MetricCard
          label="Period Estimated Spend"
          value={formattedTotal.native}
          sublabel={formattedTotal.converted ?? "Native provider currency"}
          icon={<BarChartSquare02 className="size-4" />}
        />
        <MetricCard
          label="Projected Monthly Run-Rate"
          value={projectedMonthly.native}
          sublabel={
            projectedMonthly.converted ?? "Based on active fleet × 730h"
          }
          icon={<BarChartSquare02 className="size-4" />}
        />
        <MetricCard
          label="Total Resource-Hours"
          value={`${totalHours.toFixed(2)}h`}
          sublabel={`${lines.length} line(s) across period`}
          icon={<BarChartSquare02 className="size-4" />}
        />
      </div>

      {(usage?.report.unpriced.length ?? 0) > 0 && (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-bg-warning-primary px-4 py-3 text-xs text-text-warning-primary">
          <AlertTriangle className="size-4 shrink-0" />
          <span>
            <strong>{usage?.report.unpriced.length}</strong> resource(s) had
            unknown catalog pricing at creation and are counted in hours only
            (never silently zeroed).
          </span>
        </div>
      )}

      <Card>
        <CardHeader
          title="Usage Breakdown"
          description="Grouped by project (tenant), provider account, resource kind, and native currency."
        />
        {lines.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<BarChartSquare02 className="size-5" />}
              title="No usage recorded in this window"
              description="Once servers or reserved IPs are provisioned or adopted, resource-hours and billed cost estimates will appear here automatically."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border-secondary bg-bg-secondary text-xs font-medium text-text-tertiary">
                <tr>
                  <th className="px-5 py-3">Account</th>
                  <th className="px-4 py-3">Project / Tenant</th>
                  <th className="px-4 py-3">Kind</th>
                  <th className="px-4 py-3 text-right">Resources</th>
                  <th className="px-4 py-3 text-right">Hours</th>
                  <th className="px-4 py-3 text-right">Native Cost</th>
                  {showConverted && (
                    <th className="px-4 py-3 text-right">
                      Est. ({preferredCurrency})
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border-secondary">
                {lines.map((line) => {
                  const numCost = line.cost
                    ? Number.parseFloat(line.cost)
                    : null;
                  const converted =
                    showConverted && numCost !== null && line.currency
                      ? convertCurrency(
                          numCost,
                          line.currency,
                          preferredCurrency,
                          fxRates,
                        )
                      : null;
                  return (
                    <tr
                      key={`${line.tenant ?? "none"}-${line.account}-${line.kind}-${line.currency ?? "unpriced"}`}
                      className="hover:bg-bg-secondary/60"
                    >
                      <td className="px-5 py-3 font-mono text-xs font-medium text-text-primary">
                        {line.account}
                      </td>
                      <td className="px-4 py-3 text-xs text-text-secondary">
                        {line.tenant ?? (
                          <span className="text-text-quaternary">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone="neutral">{line.kind}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {line.resources}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {line.hours.toFixed(2)}h
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-medium text-text-primary tabular-nums">
                        {numCost !== null && line.currency
                          ? formatMoney(numCost, line.currency, 4)
                          : "Unpriced"}
                      </td>
                      {showConverted && (
                        <td className="px-4 py-3 text-right font-mono text-xs text-text-tertiary tabular-nums">
                          {converted !== null
                            ? formatMoney(converted, preferredCurrency, 4)
                            : "—"}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
