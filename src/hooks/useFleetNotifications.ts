import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { useEffect, useRef } from "react";
import { toast } from "@/components/ui/Toast";
import { convertCurrency, formatMoney, parseFxRates } from "@/lib/currency";
import { notifyDesktop } from "@/lib/notifications";

/**
 * Watches real-time convex-fleet `onEvent` records and optional burn-rate thresholds,
 * sending native OS notifications via `tauri-plugin-notification`.
 */
export function useFleetNotifications() {
  const events = useQuery(api.reconciliation.listEvents, { limit: 10 });
  const settingsBundle = useQuery(api.settings.getDeckSettings);
  const burnRate = useQuery(api.usage.getLiveBurnRate);

  const mountedAtRef = useRef(Date.now());
  const seenIdsRef = useRef(new Set<string>());
  const lastBurnAlertAtRef = useRef<number>(0);

  // Lifecycle event notifications
  useEffect(() => {
    if (!events) return;
    for (const ev of events) {
      if (seenIdsRef.current.has(ev._id)) continue;
      seenIdsRef.current.add(ev._id);
      if (ev.createdAt < mountedAtRef.current) continue;
      if (!ev.notify || !ev.title) continue;
      toast[ev.tone ?? "info"](ev.title, {
        description: ev.summary || undefined,
      });
      if (!document.hasFocus()) void notifyDesktop(ev.title, ev.summary);
    }
  }, [events]);

  // Optional hourly burn-rate threshold alert (at most once per 30 minutes)
  useEffect(() => {
    const settings = settingsBundle?.settings;
    const threshold = settings?.burnRateAlertHourly;
    if (!threshold || threshold <= 0 || !burnRate || !settings) return;

    const fxRates = parseFxRates(settings.fxRatesJson);
    let totalInPreferred = 0;
    for (const [cur, hourly] of Object.entries(burnRate.hourlyByCurrency)) {
      const converted = convertCurrency(
        hourly,
        cur,
        settings.preferredCurrency,
        fxRates,
      );
      if (converted !== null) totalInPreferred += converted;
    }

    const now = Date.now();
    if (
      totalInPreferred >= threshold &&
      now - lastBurnAlertAtRef.current > 30 * 60_000
    ) {
      lastBurnAlertAtRef.current = now;
      void notifyDesktop(
        "FleetDeck · Burn Rate Alert",
        `Active compute is running at ${formatMoney(totalInPreferred, settings.preferredCurrency, 3)}/hr (threshold: ${formatMoney(threshold, settings.preferredCurrency, 2)}/hr).`,
      );
    }
  }, [burnRate, settingsBundle]);
}
