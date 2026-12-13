import { DEFAULT_FX_RATES } from "@convex/constants";

export const SUPPORTED_CURRENCIES = [
  "USD",
  "EUR",
  "GBP",
  "CAD",
  "AUD",
  "JPY",
] as const;

export function parseFxRates(json?: string): Record<string, number> {
  if (!json) return { ...DEFAULT_FX_RATES };
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    const rates: Record<string, number> = { ...DEFAULT_FX_RATES };
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number" && Number.isFinite(v) && v > 0) {
        rates[k.toUpperCase()] = v;
      }
    }
    return rates;
  } catch {
    return { ...DEFAULT_FX_RATES };
  }
}

/**
 * Formats an amount in its native currency with clean decimal precision.
 */
export function formatMoney(
  amount: number,
  currency: string,
  maxFractionDigits = 4,
): string {
  const code = currency.toUpperCase();
  const minFractionDigits =
    Math.abs(amount) >= 1 ? 2 : Math.min(4, maxFractionDigits);
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      minimumFractionDigits: minFractionDigits,
      maximumFractionDigits: Math.max(minFractionDigits, maxFractionDigits),
    }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(minFractionDigits)}`;
  }
}

/**
 * Converts an amount from `fromCurrency` to `toCurrency` using USD-pivoted FX rates.
 */
export function convertCurrency(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  fxRates: Record<string, number>,
): number | null {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();
  if (from === to) return amount;
  const fromToUsd = fxRates[from];
  const toToUsd = fxRates[to];
  if (!fromToUsd || !toToUsd) return null;
  return (amount * fromToUsd) / toToUsd;
}

/**
 * Formats a multi-currency map (e.g. { EUR: 0.04, USD: 0.08 }) cleanly as native amounts
 * plus an optional converted rollup in the user's preferred currency.
 */
export function formatMultiCurrencyTotals(
  amountsByCurrency: Record<string, number>,
  options: {
    preferredCurrency: string;
    showConvertedTotals: boolean;
    fxRates: Record<string, number>;
    suffix?: string;
    decimals?: number;
  },
): { native: string; converted: string | null } {
  const entries = Object.entries(amountsByCurrency).filter(
    ([, v]) => Number.isFinite(v) && v > 0,
  );
  const suffix = options.suffix ?? "";
  const decimals = options.decimals ?? 4;

  if (entries.length === 0) {
    return {
      native: `${formatMoney(0, options.preferredCurrency, 2)}${suffix}`,
      converted: null,
    };
  }

  const native = entries
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cur, val]) => `${formatMoney(val, cur, decimals)}${suffix}`)
    .join(" + ");

  if (!options.showConvertedTotals) {
    return { native, converted: null };
  }

  const onlyPreferred =
    entries.length === 1 &&
    entries[0]?.[0].toUpperCase() === options.preferredCurrency.toUpperCase();
  if (onlyPreferred) {
    return { native, converted: null };
  }

  let total = 0;
  for (const [cur, val] of entries) {
    const converted = convertCurrency(
      val,
      cur,
      options.preferredCurrency,
      options.fxRates,
    );
    if (converted === null) return { native, converted: null };
    total += converted;
  }

  return {
    native,
    converted: `≈ ${formatMoney(total, options.preferredCurrency, decimals)}${suffix}`,
  };
}

export function formatRelativeTime(timestampMs?: number): string {
  if (!timestampMs) return "Never";
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 15) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}
