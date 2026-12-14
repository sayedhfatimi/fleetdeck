import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { configuredAccounts } from "@/lib/accounts";
import { createFocusRefresher } from "@/lib/credentials";
import type { AccountOption } from "@/lib/providerCatalog";
import { type CredentialStatus, listCredentialStatus } from "@/lib/tauri";

type CredentialStatusState = {
  /** The keyring's per-account status; `undefined` until first loaded. */
  statuses: CredentialStatus[] | undefined;
  /**
   * Re-reads the keyring status. Forced by default (Settings → Providers,
   * Check again, after a save or remove); window focus reads unforced.
   */
  refresh(force?: boolean): Promise<void>;
};

const CredentialStatusContext = createContext<CredentialStatusState>({
  statuses: undefined,
  refresh: async () => {},
});

/** Loads `list_credential_status` once for the whole app. Mount once. */
export function CredentialStatusProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [statuses, setStatuses] = useState<CredentialStatus[] | undefined>();
  const refresh = useCallback(async (force = true) => {
    try {
      setStatuses(await listCredentialStatus(force));
    } catch {
      setStatuses([]);
    }
  }, []);
  useEffect(() => {
    void refresh(false);
  }, [refresh]);
  // Re-read when the window regains focus (5 s after the last read finished),
  // unforced: served from the session cache, so a denied prompt isn't shown
  // again; a keyring unlocked meanwhile is picked up by a forced read.
  useEffect(() => {
    const onFocus = createFocusRefresher(() => refresh(false), 5_000);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);
  const value = useMemo(() => ({ statuses, refresh }), [statuses, refresh]);
  return (
    <CredentialStatusContext.Provider value={value}>
      {children}
    </CredentialStatusContext.Provider>
  );
}

export function useCredentialStatus(): CredentialStatusState {
  return useContext(CredentialStatusContext);
}

/**
 * The provider accounts to offer in pickers and filters: configured ones
 * only (the sandbox counts in Sandbox Mode); `undefined` while loading.
 */
export function useAccountOptions(): AccountOption[] | undefined {
  const { statuses } = useCredentialStatus();
  const settingsBundle = useQuery(api.settings.getDeckSettings);
  const sandboxMode = settingsBundle?.settings?.sandboxMode;
  return useMemo(
    () =>
      sandboxMode === undefined
        ? undefined
        : configuredAccounts(statuses, sandboxMode),
    [statuses, sandboxMode],
  );
}
