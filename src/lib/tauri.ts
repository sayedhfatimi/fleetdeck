import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { copyText } from "@/lib/clipboard";

export type BackendConfig = {
  convexUrl: string;
  convexSiteUrl: string;
  dbPath: string;
  ready: boolean;
  error: string | null;
};

export type CredentialStatus = {
  account: string;
  configured: boolean;
  fingerprint: string | null;
};

export type LocalSshKey = {
  filename: string;
  path: string;
  publicKey: string;
  comment: string | null;
};

export type UpdateMode = "selfUpdate" | "packageManager" | "unavailable";

export type UpdateStatus = {
  currentVersion: string;
  availableVersion: string | null;
  notes: string | null;
  readyToInstall: boolean;
  mode: UpdateMode;
};

export type ProviderCredentialPayload =
  | { token: string }
  | { accessKeyId: string; secretAccessKey: string; sessionToken?: string }
  | { serviceAccountKey: string; projectId?: string }
  | { accessToken: string; projectId: string };

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getBackendConfig(): Promise<BackendConfig> {
  if (!isTauriRuntime()) {
    const envUrl =
      (import.meta.env.VITE_CONVEX_URL as string | undefined) ||
      "http://127.0.0.1:3210";
    return {
      convexUrl: envUrl,
      convexSiteUrl: envUrl.replace(":3210", ":3211"),
      dbPath: "Browser preview (connect via VITE_CONVEX_URL)",
      ready: true,
      error: null,
    };
  }
  return await invoke<BackendConfig>("get_backend_config");
}

/**
 * Each provider's keyring status. Unforced, the app's session cache answers
 * where it can (no OS prompt, also for a read that failed before); `force`
 * reads the keyring again.
 */
export async function listCredentialStatus(
  force = false,
): Promise<CredentialStatus[]> {
  if (!isTauriRuntime()) {
    return ["hetzner", "aws", "gcp", "vultr", "linode", "digitalocean"].map(
      (account) => ({
        account,
        configured: false,
        fingerprint: null,
      }),
    );
  }
  return await invoke<CredentialStatus[]>("list_credential_status", { force });
}

export async function setProviderCredential(
  account: string,
  credentials: ProviderCredentialPayload,
): Promise<CredentialStatus> {
  if (!isTauriRuntime()) {
    return { account, configured: true, fingerprint: "browser-dev" };
  }
  return await invoke<CredentialStatus>("set_provider_credential", {
    account,
    credentials,
  });
}

export async function deleteProviderCredential(account: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_provider_credential", { account });
}

export async function setCloseToTray(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_close_to_tray", { enabled });
}

export async function updateTraySummary(
  summary: string,
  tooltip: string,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("update_tray_summary", { summary, tooltip });
}

export async function setWindowTheme(
  mode: "system" | "light" | "dark",
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_window_theme", { mode });
}

/**
 * Paints the desktop window's native background (`#RRGGBB`) in the page's
 * colour, so a frame shown before the page paints (at launch, reopening
 * from the tray, resizing) matches it.
 */
export async function setWindowBackground(color: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_window_background", { color });
}

/** Shows the desktop window, which starts hidden, once the page has painted. */
export async function revealMainWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("reveal_main_window");
}

export async function readLocalSshKeys(): Promise<LocalSshKey[]> {
  if (!isTauriRuntime()) return [];
  return await invoke<LocalSshKey[]>("read_local_ssh_keys");
}

export async function probeTcpPort(host: string, port = 22): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return await invoke<boolean>("probe_tcp_port", { host, port });
}

/**
 * Opens a terminal running ssh to `user@host`. With `publicKeys`, ssh offers
 * only those identities (local `.pub` files, or the agent's matching keys).
 */
export async function openSshTerminal(
  host: string,
  user = "root",
  publicKeys: string[] = [],
): Promise<void> {
  if (!isTauriRuntime()) {
    await copyText(`ssh ${user}@${host}`, "SSH command");
    return;
  }
  await invoke("open_ssh_terminal", { host, user, publicKeys });
}

/** The exact ssh command Open SSH runs for these keys, for Copy SSH command. */
export async function sshCommand(
  host: string,
  user = "root",
  publicKeys: string[] = [],
): Promise<string> {
  if (!isTauriRuntime()) return `ssh ${user}@${host}`;
  return await invoke<string>("ssh_command", { host, user, publicKeys });
}

export async function getAppVersion(): Promise<string> {
  if (!isTauriRuntime()) return "0.1.0";
  return await invoke<string>("get_app_version");
}

export async function checkForUpdate(): Promise<UpdateStatus> {
  if (!isTauriRuntime()) {
    return {
      currentVersion: "0.1.0",
      availableVersion: null,
      notes: null,
      readyToInstall: false,
      mode: "unavailable",
    };
  }
  return await invoke<UpdateStatus>("check_for_update");
}

export async function installUpdate(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("install_update");
}

export async function quitApp(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("quit_app");
}

export async function listenTauriEvent<T>(
  event: string,
  handler: (payload: T) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return await listen<T>(event, (e) => handler(e.payload));
}
