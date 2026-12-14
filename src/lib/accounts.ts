import { MVP_PROVIDERS } from "@convex/constants";
import {
  type AccountOption,
  getShortProviderLabel,
} from "@/lib/providerCatalog";
import type { CredentialStatus } from "@/lib/tauri";

/**
 * The provider accounts the app offers: those with credentials in the OS
 * keyring (`list_credential_status`), in provider order, with the simulated
 * sandbox account first in Sandbox Mode. `undefined` while the credential
 * status is loading. Settings → Providers lists every provider regardless.
 */
export function configuredAccounts(
  statuses: readonly CredentialStatus[] | undefined,
  sandboxMode: boolean,
): AccountOption[] | undefined {
  if (!statuses) return undefined;
  const configured = new Set(
    statuses.filter((s) => s.configured).map((s) => s.account),
  );
  return [
    ...(sandboxMode
      ? [{ id: "sandbox", label: getShortProviderLabel("sandbox") }]
      : []),
    ...MVP_PROVIDERS.filter((p) => configured.has(p.id)).map((p) => ({
      id: p.id,
      label: getShortProviderLabel(p.id),
    })),
  ];
}

/** Rows (catalog types, locations…) of configured accounts only. */
export function onlyConfigured<T extends { account: string }>(
  rows: readonly T[],
  accounts: readonly AccountOption[],
): T[] {
  const ids = new Set(accounts.map((a) => a.id));
  return rows.filter((r) => ids.has(r.account));
}

/** The providers behind these accounts (the sandbox simulates Hetzner). */
export function providersOf(accounts: readonly AccountOption[]): Set<string> {
  const byId = new Map<string, string>(
    MVP_PROVIDERS.map((p) => [p.id, p.provider]),
  );
  byId.set("sandbox", "hetzner");
  return new Set(
    accounts.flatMap((a) => {
      const provider = byId.get(a.id);
      return provider ? [provider] : [];
    }),
  );
}

export function configuredProvidersLabel(count: number): string {
  return `${count} configured`;
}

/** Whether a provider picker is still loading, has nothing to offer, or is ready. */
export function accountsState(
  accounts: readonly AccountOption[] | undefined,
): "loading" | "none" | "ready" {
  if (accounts === undefined) return "loading";
  return accounts.length === 0 ? "none" : "ready";
}

/**
 * The capabilities matrix rows for the configured accounts' providers. When
 * the Hetzner row is there only because of the sandbox (Hetzner itself has
 * no key), it is labelled as the sandbox so it doesn't read as configured.
 */
export function matrixRows<R extends { provider: string; label: string }>(
  rows: readonly R[],
  accounts: readonly AccountOption[],
): R[] {
  const providers = providersOf(accounts);
  const sandboxOnly =
    accounts.some((a) => a.id === "sandbox") &&
    !accounts.some((a) => a.id === "hetzner");
  return rows
    .filter((row) => providers.has(row.provider))
    .map((row) =>
      sandboxOnly && row.provider === "hetzner"
        ? { ...row, label: "Sandbox (simulates Hetzner)" }
        : row,
    );
}
