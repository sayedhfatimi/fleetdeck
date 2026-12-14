import type { CredentialStatus, ProviderCredentialPayload } from "@/lib/tauri";

type ConfigUpdate = {
  accountId: string;
  enabled: boolean;
  fingerprint: string | null;
};

/**
 * Saves a provider key in the keyring and records it, re-reading the keyring
 * status whatever happens.
 */
export async function storeCredential(
  deps: {
    set(
      account: string,
      payload: ProviderCredentialPayload,
    ): Promise<CredentialStatus>;
    updateConfig(update: ConfigUpdate): Promise<unknown>;
    refresh(): Promise<void>;
  },
  accountId: string,
  payload: ProviderCredentialPayload,
): Promise<void> {
  try {
    const status = await deps.set(accountId, payload);
    await deps.updateConfig({
      accountId,
      enabled: true,
      fingerprint: status.fingerprint,
    });
  } finally {
    await deps.refresh();
  }
}

/** Removes a provider key and records it, re-reading the status whatever happens. */
export async function removeCredential(
  deps: {
    remove(account: string): Promise<void>;
    updateConfig(update: ConfigUpdate): Promise<unknown>;
    refresh(): Promise<void>;
  },
  accountId: string,
): Promise<void> {
  try {
    await deps.remove(accountId);
    await deps.updateConfig({ accountId, enabled: false, fingerprint: null });
  } finally {
    await deps.refresh();
  }
}

/**
 * A window-focus handler that re-reads the keyring status (unforced, so from
 * the session cache, without a prompt): never while a read is in flight, and
 * not again until `minGapMs` after the last read finished.
 */
export function createFocusRefresher(
  refresh: () => Promise<void>,
  minGapMs: number,
  now: () => number = Date.now,
): () => void {
  let inFlight = false;
  let lastDone = Number.NEGATIVE_INFINITY;
  return () => {
    if (inFlight || now() - lastDone < minGapMs) return;
    inFlight = true;
    void refresh()
      .catch(() => {})
      .finally(() => {
        inFlight = false;
        lastDone = now();
      });
  };
}
