import { api } from "@convex/_generated/api";
import {
  ConvexProvider,
  ConvexReactClient,
  useMutation,
  useQuery,
} from "convex/react";
import {
  Component,
  type ErrorInfo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AdoptionResultToasts } from "@/components/adopt/AdoptionResultToasts";
import { ParticleBackground } from "@/components/effects/ParticleBackground";
import { AppShell, type NavSection } from "@/components/layout/AppShell";
import { BrandLockup } from "@/components/ui/BrandLockup";
import { Button } from "@/components/ui/Button";
import { CommandPalette } from "@/components/ui/CommandPalette";
import { Toast } from "@/components/ui/Toast";
import { CredentialStatusProvider } from "@/hooks/useCredentialStatus";
import { useFleetNotifications } from "@/hooks/useFleetNotifications";
import { type Navigation, NavigationContext } from "@/hooks/useNavigation";
import { useTheme } from "@/hooks/useTheme";
import type { ColorThemeId } from "@/lib/colorThemes";
import { formatMultiCurrencyTotals, parseFxRates } from "@/lib/currency";
import { type ActivityRoute, DEFAULT_ACTIVITY_ROUTE } from "@/lib/navigation";
import { notifyDesktop } from "@/lib/notifications";
import {
  type BackendConfig,
  getBackendConfig,
  installUpdate,
  listenTauriEvent,
  setCloseToTray,
  type UpdateStatus,
  updateTraySummary,
} from "@/lib/tauri";
import { ActivityPage } from "@/pages/ActivityPage";
import { CatalogPage } from "@/pages/CatalogPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { InfrastructurePage } from "@/pages/InfrastructurePage";
import { InstancesPage } from "@/pages/InstancesPage";
import { RegionsPage } from "@/pages/RegionsPage";
import { SettingsPage, type SettingsTab } from "@/pages/SettingsPage";
import { UsagePage } from "@/pages/UsagePage";

function ConnectedWorkspace({
  backendConfig,
}: {
  backendConfig: BackendConfig;
}) {
  const {
    mode,
    isDark,
    setMode,
    colorTheme,
    setColorTheme,
    singleVariantNote,
  } = useTheme();
  useFleetNotifications();
  const [section, setSection] = useState<NavSection>("dashboard");
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("providers");
  const [activityRoute, setActivityRoute] = useState<ActivityRoute>(
    DEFAULT_ACTIVITY_ROUTE,
  );
  // Opening a page from the menu keeps Activity's tab but drops any run it pointed at.
  const goTo = useCallback((next: NavSection) => {
    if (next === "activity") setActivityRoute((r) => ({ tab: r.tab }));
    setSection(next);
  }, []);
  const navigation = useMemo<Navigation>(
    () => ({
      openActivity: (route) => {
        setActivityRoute(route);
        setSection("activity");
      },
      openSettings: (tab) => {
        // Leaving from inside the launch slide-over: don't reopen it later.
        setLaunchOpen(false);
        setSettingsTab(tab);
        setSection("settings");
      },
    }),
    [],
  );
  const [launchOpen, setLaunchOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateStatus | null>(
    null,
  );
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const dismissedVersion = useRef<string | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);

  const ensureInitialized = useMutation(api.settings.ensureInitialized);
  const updateDeckSettings = useMutation(api.settings.updateDeckSettings);
  const reconcileNow = useMutation(api.reconciliation.reconcileNow);
  const syncCatalogNow = useMutation(api.infrastructure.syncCatalogNow);
  const settingsBundle = useQuery(api.settings.getDeckSettings);
  const burnRate = useQuery(api.usage.getLiveBurnRate);

  const initCalled = useRef(false);
  const wakeSyncDone = useRef(false);

  // Initialize singleton settings + starter cloud-init templates on first boot
  useEffect(() => {
    if (initCalled.current) return;
    initCalled.current = true;
    void ensureInitialized();
  }, [ensureInitialized]);

  const settings = settingsBundle?.settings;

  // Sync close-to-tray preference with Tauri Rust host
  useEffect(() => {
    if (settings?.closeToTray !== undefined) {
      void setCloseToTray(settings.closeToTray);
    }
  }, [settings?.closeToTray]);

  // Sync live burn-rate summary to native System Tray menu & tooltip
  useEffect(() => {
    if (!burnRate || !settings) return;
    const fxRates = parseFxRates(settings.fxRatesJson);
    const burn = formatMultiCurrencyTotals(burnRate.hourlyByCurrency, {
      preferredCurrency: settings.preferredCurrency,
      showConvertedTotals: settings.showConvertedTotals,
      fxRates,
      suffix: "/hr",
      decimals: 3,
    });
    const label = `${burnRate.runningServers} running · ${burn.converted ?? burn.native}`;
    void updateTraySummary(label, `FleetDeck — ${label}`);
  }, [burnRate, settings]);

  const handleReconcile = useCallback(
    async (trigger: "launch" | "wake" | "manual" = "manual", note?: string) => {
      if (reconciling) return;
      setReconciling(true);
      try {
        await reconcileNow({ trigger, ...(note ? { note } : {}) });
      } catch {
        // Ignore if fleetId not ready or no accounts configured yet
      } finally {
        setReconciling(false);
      }
    },
    [reconcileNow, reconciling],
  );

  // Auto-reconcile on launch once settings are loaded
  useEffect(() => {
    if (
      wakeSyncDone.current ||
      !settings?.fleetId ||
      !settings.autoReconcileOnWake
    ) {
      return;
    }
    wakeSyncDone.current = true;
    void handleReconcile("launch");
  }, [settings?.fleetId, settings?.autoReconcileOnWake, handleReconcile]);

  // Listen for native OS sleep/wake events emitted by Rust `power_events.rs`
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenTauriEvent<{ sleptSeconds: number }>(
      "fleetdeck://system-woke",
      ({ sleptSeconds }) => {
        if (!settings?.autoReconcileOnWake) return;
        const mins = Math.max(1, Math.round(sleptSeconds / 60));
        void handleReconcile(
          "wake",
          `Auto-reconcile after OS sleep (~${mins}m)`,
        );
        void notifyDesktop(
          "FleetDeck · Wake Sync",
          `Reconciling cloud fleet after ~${mins}m asleep.`,
        );
      },
    ).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, [settings?.autoReconcileOnWake, handleReconcile]);

  // Listen for "Reconcile Now" triggered from System Tray menu
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenTauriEvent("fleetdeck://reconcile-requested", () => {
      void handleReconcile("manual");
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, [handleReconcile]);

  // Listen for verified background updates from Rust updater loop
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenTauriEvent<UpdateStatus>(
      "fleetdeck://update-available",
      (status) => {
        if (status.availableVersion) {
          setAvailableUpdate(status);
          // Re-announce only a different version, so "Later" sticks.
          if (status.availableVersion !== dismissedVersion.current) {
            setUpdateDismissed(false);
          }
        }
      },
    ).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  /** From the command palette; Settings writes Convex itself. */
  const changeColorTheme = useCallback(
    (id: ColorThemeId) => {
      setColorTheme(id);
      void updateDeckSettings({ colorTheme: id });
    },
    [setColorTheme, updateDeckSettings],
  );

  const handleInstallUpdate = useCallback(async () => {
    setInstallingUpdate(true);
    try {
      await installUpdate();
    } catch {
      setInstallingUpdate(false);
    }
  }, []);

  // Wake/visibility catch-up reconcile if hidden for > 15 minutes
  useEffect(() => {
    let hiddenAt: number | null = null;
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
      } else if (
        hiddenAt &&
        Date.now() - hiddenAt > 15 * 60_000 &&
        settings?.autoReconcileOnWake
      ) {
        hiddenAt = null;
        void handleReconcile("wake");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [settings?.autoReconcileOnWake, handleReconcile]);

  return (
    <NavigationContext.Provider value={navigation}>
      <CredentialStatusProvider>
        <Toast isDark={isDark} />
        <AdoptionResultToasts />
        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          onNavigate={goTo}
          onLaunch={() => {
            setSection("instances");
            setLaunchOpen(true);
          }}
          onReconcile={() => void handleReconcile("manual")}
          onSyncCatalog={() => void syncCatalogNow()}
          onThemeChange={setMode}
          colorTheme={colorTheme}
          onColorThemeChange={changeColorTheme}
          singleVariantNote={singleVariantNote}
        />
        <AppShell
          active={section}
          onSelect={goTo}
          themeMode={mode}
          onThemeChange={setMode}
          colorTheme={colorTheme}
          singleVariantNote={singleVariantNote}
          sandboxMode={settings?.sandboxMode ?? false}
          lastReconciledAt={settings?.lastReconciledAt}
          runningCount={burnRate?.runningServers ?? 0}
          reconciling={reconciling}
          onReconcile={() => void handleReconcile("manual")}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenLaunch={() => {
            setSection("instances");
            setLaunchOpen(true);
          }}
          onExitSandbox={() => void updateDeckSettings({ sandboxMode: false })}
          onOpenSandboxTools={() => {
            setSettingsTab("desktop");
            setSection("settings");
          }}
          availableUpdate={updateDismissed ? null : availableUpdate}
          installingUpdate={installingUpdate}
          onInstallUpdate={() => void handleInstallUpdate()}
          onDismissUpdate={() => {
            dismissedVersion.current =
              availableUpdate?.availableVersion ?? null;
            setUpdateDismissed(true);
          }}
          backendReady={backendConfig.ready}
        >
          {section === "dashboard" && (
            <DashboardPage
              onNavigate={(next) => {
                if (next === "settings") setSettingsTab("providers");
                goTo(next);
              }}
              onOpenLaunch={() => {
                setSection("instances");
                setLaunchOpen(true);
              }}
              onReconcile={() => void handleReconcile("manual")}
              reconciling={reconciling}
            />
          )}
          {section === "instances" && (
            <InstancesPage
              launchOpen={launchOpen}
              onLaunchOpenChange={setLaunchOpen}
            />
          )}
          {section === "regions" && <RegionsPage />}
          {section === "infrastructure" && <InfrastructurePage />}
          {section === "catalog" && <CatalogPage />}
          {section === "usage" && <UsagePage />}
          {section === "activity" && (
            <ActivityPage
              route={activityRoute}
              onRouteChange={setActivityRoute}
            />
          )}
          {section === "settings" && (
            <SettingsPage
              themeMode={mode}
              onThemeChange={setMode}
              colorTheme={colorTheme}
              onColorThemeChange={setColorTheme}
              singleVariantNote={singleVariantNote}
              backendConfig={backendConfig}
              initialTab={settingsTab}
            />
          )}
        </AppShell>
      </CredentialStatusProvider>
    </NavigationContext.Provider>
  );
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[FleetDeck] UI error:", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center text-foreground">
          <BrandLockup />
          <div className="max-w-lg rounded-xl border border-status-error/40 bg-card p-5 text-left shadow-xs">
            <div className="text-sm font-semibold text-foreground">
              Something went wrong in the UI
            </div>
            <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs whitespace-pre-wrap text-status-error">
              {this.state.error.message}
            </pre>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => this.setState({ error: null })}
              >
                Retry Render
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => window.location.reload()}
              >
                Reload App
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const [backendConfig, setBackendConfig] = useState<BackendConfig | null>(
    null,
  );

  useEffect(() => {
    let unlistenReady: (() => void) | undefined;
    let unlistenError: (() => void) | undefined;

    void getBackendConfig().then((cfg) => {
      if (cfg.ready || cfg.error) {
        setBackendConfig(cfg);
      }
    });

    void listenTauriEvent<BackendConfig>("fleetdeck://backend-ready", (cfg) => {
      setBackendConfig(cfg);
    }).then((fn) => {
      unlistenReady = fn;
    });

    void listenTauriEvent<BackendConfig>("fleetdeck://backend-error", (cfg) => {
      setBackendConfig(cfg);
    }).then((fn) => {
      unlistenError = fn;
    });

    return () => {
      unlistenReady?.();
      unlistenError?.();
    };
  }, []);

  const client = useMemo(() => {
    if (!backendConfig?.ready || !backendConfig.convexUrl) return null;
    return new ConvexReactClient(backendConfig.convexUrl);
  }, [backendConfig?.ready, backendConfig?.convexUrl]);

  if (!backendConfig || (!backendConfig.ready && !backendConfig.error)) {
    return (
      <div className="relative flex h-screen flex-col items-center justify-center gap-4 text-text-primary">
        <ParticleBackground />
        <div className="relative z-10 flex flex-col items-center gap-4">
          <BrandLockup />
          <p className="text-sm text-text-tertiary">
            Starting local self-hosted Convex backend & OS Keyring broker…
          </p>
        </div>
      </div>
    );
  }

  if (backendConfig.error || !client) {
    return (
      <div className="relative flex h-screen flex-col items-center justify-center gap-4 p-6 text-center text-text-primary">
        <ParticleBackground />
        <div className="relative z-10 flex flex-col items-center gap-4">
          <BrandLockup />
          <div className="max-w-md rounded-xl border border-border-error bg-bg-error-primary p-4 text-xs text-text-error-primary">
            {backendConfig.error ??
              "Failed to connect to local Convex backend."}
          </div>
        </div>
      </div>
    );
  }

  return (
    <AppErrorBoundary>
      <ParticleBackground />
      <ConvexProvider client={client}>
        <ConnectedWorkspace backendConfig={backendConfig} />
      </ConvexProvider>
    </AppErrorBoundary>
  );
}
