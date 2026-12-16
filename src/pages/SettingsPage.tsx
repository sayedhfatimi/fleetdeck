import { api } from "@convex/_generated/api";
import { DEFAULT_FX_RATES, MVP_PROVIDERS } from "@convex/constants";
import {
  CheckCircle,
  Database01,
  Key01,
  Monitor01,
  Moon01,
  RefreshCw01,
  Shield01,
  Sun,
  Trash01,
} from "@untitledui/icons";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { Tabs } from "@/components/application/tabs/tabs";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ColorThemeSwatch } from "@/components/ui/ColorThemeSwatch";
import {
  FieldLabel,
  Input,
  Select,
  Textarea,
  Toggle,
} from "@/components/ui/Controls";
import { InfoTooltip } from "@/components/ui/Overlay";
import { useCredentialStatus } from "@/hooks/useCredentialStatus";
import type { ThemeMode } from "@/hooks/useTheme";
import { cn } from "@/lib/cn";
import {
  COLOR_THEMES,
  type ColorThemeId,
  isColorThemeId,
} from "@/lib/colorThemes";
import { removeCredential, storeCredential } from "@/lib/credentials";
import { parseFxRates, SUPPORTED_CURRENCIES } from "@/lib/currency";
import { errorText } from "@/lib/feedback";
import { formatLocationName } from "@/lib/providerCatalog";
import {
  type BackendConfig,
  checkForUpdate,
  deleteProviderCredential,
  getAppVersion,
  installUpdate,
  type ProviderCredentialPayload,
  setCloseToTray,
  setProviderCredential,
  type UpdateStatus,
} from "@/lib/tauri";
import { updateNotice } from "@/lib/updates";

export type SettingsTab = "providers" | "appearance" | "desktop" | "policy";

type ProviderFormState = {
  token: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken: string;
  serviceAccountKey: string;
  projectId: string;
};

const EMPTY_FORM: ProviderFormState = {
  token: "",
  accessKeyId: "",
  secretAccessKey: "",
  sessionToken: "",
  serviceAccountKey: "",
  projectId: "",
};

export function SettingsPage({
  themeMode,
  onThemeChange,
  colorTheme,
  onColorThemeChange,
  singleVariantNote,
  backendConfig,
  initialTab = "providers",
}: {
  themeMode: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  colorTheme: ColorThemeId;
  onColorThemeChange: (id: ColorThemeId) => void;
  /** Set while the colour theme has one variant: the mode can't apply. */
  singleVariantNote: string | null;
  backendConfig: BackendConfig | null;
  initialTab?: SettingsTab;
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const colorThemeOptions = useMemo(
    () =>
      COLOR_THEMES.map((theme) => ({
        value: theme.id,
        label: theme.name,
        leading: <ColorThemeSwatch theme={theme} />,
      })),
    [],
  );

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const settingsBundle = useQuery(api.settings.getDeckSettings);
  const accountStatuses = useQuery(api.infrastructure.listAccountsStatus);
  const sandboxResources = useQuery(api.sim.hetzner.listSandboxCloudResources);
  const updateDeckSettings = useMutation(api.settings.updateDeckSettings);
  const updateProviderConfig = useMutation(api.settings.updateProviderConfig);
  const syncCatalogNow = useMutation(api.infrastructure.syncCatalogNow);
  const seedUnmanagedServer = useMutation(api.sim.hetzner.seedUnmanagedServer);
  const simulateExternalDelete = useMutation(
    api.sim.hetzner.simulateExternalDelete,
  );
  const resetSandbox = useMutation(api.sim.hetzner.resetSandbox);

  const credentialStatus = useCredentialStatus();
  const keyringStatuses = credentialStatus.statuses ?? [];
  const refreshCredentialStatus = credentialStatus.refresh;

  // Re-read the keyring whenever Providers is shown: it may have been locked
  // (or its unlock prompt dismissed) when the app started.
  useEffect(() => {
    if (tab === "providers") void refreshCredentialStatus(true);
  }, [tab, refreshCredentialStatus]);
  const [editingProviderId, setEditingProviderId] = useState<string | null>(
    null,
  );
  const [form, setForm] = useState<ProviderFormState>(EMPTY_FORM);
  const [savingKey, setSavingKey] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [appVersion, setAppVersion] = useState("0.1.0");
  const [updateInfo, setUpdateInfo] = useState<UpdateStatus | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const settings = settingsBundle?.settings;
  const [fleetIdInput, setFleetIdInput] = useState("");
  const [bootCallbackInput, setBootCallbackInput] = useState("");
  const [sweepGraceInput, setSweepGraceInput] = useState("1h");
  const [bootDeadlineInput, setBootDeadlineInput] = useState("15m");
  const [retentionRowsInput, setRetentionRowsInput] = useState("");
  const [retentionSweepInput, setRetentionSweepInput] = useState("");
  const [burnAlertInput, setBurnAlertInput] = useState("");
  const [fxDraft, setFxDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    void getAppVersion().then(setAppVersion);
  }, []);

  useEffect(() => {
    if (!settings) return;
    setFleetIdInput(settings.fleetId);
    setBootCallbackInput(settings.bootCallbackUrl ?? "");
    setSweepGraceInput(settings.sweepGrace);
    setBootDeadlineInput(settings.bootDeadline);
    setRetentionRowsInput(settings.retentionRows ?? "");
    setRetentionSweepInput(settings.retentionSweep ?? "");
    setBurnAlertInput(
      settings.burnRateAlertHourly !== undefined
        ? String(settings.burnRateAlertHourly)
        : "",
    );
    const parsedFx = parseFxRates(settings.fxRatesJson);
    const nextDraft: Record<string, string> = {};
    for (const cur of SUPPORTED_CURRENCIES) {
      if (cur === "USD") continue;
      nextDraft[cur] = String(parsedFx[cur] ?? DEFAULT_FX_RATES[cur] ?? 1);
    }
    setFxDraft(nextDraft);
  }, [settings]);

  const keyringMap = new Map(keyringStatuses.map((s) => [s.account, s]));
  const fleetAccountMap = new Map(
    (accountStatuses ?? []).map((a) => [a.id, a]),
  );
  const connectedCount = keyringStatuses.filter((s) => s.configured).length;

  const handleSaveCredential = async (
    accountId: string,
    shape: "token" | "keys" | "serviceAccount",
  ) => {
    setSavingKey(true);
    setFeedback(null);
    try {
      let payload: ProviderCredentialPayload;
      if (shape === "token") {
        if (!form.token.trim()) throw new Error("API token is required.");
        payload = { token: form.token.trim() };
      } else if (shape === "keys") {
        if (!form.accessKeyId.trim() || !form.secretAccessKey.trim()) {
          throw new Error("Access Key ID and Secret Access Key are required.");
        }
        payload = {
          accessKeyId: form.accessKeyId.trim(),
          secretAccessKey: form.secretAccessKey.trim(),
          ...(form.sessionToken.trim()
            ? { sessionToken: form.sessionToken.trim() }
            : {}),
        };
      } else {
        if (!form.serviceAccountKey.trim()) {
          throw new Error("GCP Service Account JSON key is required.");
        }
        payload = {
          serviceAccountKey: form.serviceAccountKey.trim(),
          ...(form.projectId.trim()
            ? { projectId: form.projectId.trim() }
            : {}),
        };
      }

      await storeCredential(
        {
          set: setProviderCredential,
          updateConfig: updateProviderConfig,
          refresh: () => credentialStatus.refresh(true),
        },
        accountId,
        payload,
      );
      setEditingProviderId(null);
      setForm(EMPTY_FORM);
      setFeedback(`Stored ${accountId} credentials securely in OS Keyring.`);
      await syncCatalogNow();
    } catch (err) {
      setFeedback(errorText(err));
    } finally {
      setSavingKey(false);
    }
  };

  const handleDeleteCredential = async (accountId: string) => {
    setFeedback(null);
    try {
      await removeCredential(
        {
          remove: deleteProviderCredential,
          updateConfig: updateProviderConfig,
          refresh: () => credentialStatus.refresh(true),
        },
        accountId,
      );
      setFeedback(`Removed ${accountId} credentials from OS Keyring.`);
    } catch (err) {
      setFeedback(
        `Couldn't remove ${accountId} credentials: ${errorText(err)}`,
      );
    }
  };

  const handleSaveFleetIdentity = async () => {
    setFeedback(null);
    try {
      await updateDeckSettings({
        fleetId: fleetIdInput.trim(),
        bootCallbackUrl: bootCallbackInput.trim() || null,
        sweepGrace: sweepGraceInput.trim() || "1h",
        bootDeadline: bootDeadlineInput.trim() || "15m",
        retentionRows: retentionRowsInput.trim() || null,
        retentionSweep: retentionSweepInput.trim() || null,
      });
      setFeedback("Saved fleet identity and reconciliation policy.");
    } catch (err) {
      setFeedback((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
          Settings
        </h1>
        <p className="mt-1 text-sm text-text-tertiary">
          Configure cloud credentials, theme & currency estimates, desktop tray
          behavior, and fleet reconciliation policy.
        </p>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 rounded-lg border border-border-brand/40 bg-bg-brand-primary px-4 py-2.5 text-xs font-medium text-text-brand-primary animate-[fd-page-in_160ms_ease-out_both]">
          <CheckCircle className="size-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      <Tabs
        selectedKey={tab}
        onSelectionChange={(key) => setTab(String(key) as SettingsTab)}
        className="space-y-6"
      >
        <Tabs.List aria-label="Settings sections" type="underline" size="sm">
          <Tabs.Item id="providers" badge={connectedCount}>
            Cloud Providers
          </Tabs.Item>
          <Tabs.Item id="appearance">Appearance & Currency</Tabs.Item>
          <Tabs.Item
            id="desktop"
            badge={settings?.sandboxMode ? "Sandbox" : undefined}
          >
            Desktop & Sandbox
          </Tabs.Item>
          <Tabs.Item id="policy">Fleet Policy</Tabs.Item>
        </Tabs.List>

        {/* 1. CLOUD PROVIDERS */}
        <Tabs.Panel id="providers">
          <Card>
            <CardHeader
              title="Cloud Providers (BYOK · OS Keyring)"
              description="Keys live exclusively in your OS Keyring and are fetched just-in-time over loopback—never written to local Convex SQLite."
              actions={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void syncCatalogNow()}
                  iconLeading={<RefreshCw01 className="size-3.5" />}
                >
                  Sync Catalog
                </Button>
              }
            />
            <div className="divide-y divide-border-secondary">
              {MVP_PROVIDERS.map((meta) => {
                const kr = keyringMap.get(meta.id);
                const fleetAcc = fleetAccountMap.get(meta.id);
                const isConfigured = Boolean(kr?.configured);
                const isEditing = editingProviderId === meta.id;

                return (
                  <div key={meta.id} className="px-5 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-text-primary">
                            {meta.label}
                          </span>
                          <Badge
                            tone={isConfigured ? "success" : "neutral"}
                            dot
                          >
                            {isConfigured
                              ? "Connected"
                              : fleetAcc?.status === "notConfigured"
                                ? "Not Configured"
                                : (fleetAcc?.status ?? "Not Configured")}
                          </Badge>
                          <Badge tone="neutral">{meta.defaultCurrency}</Badge>
                          <InfoTooltip
                            title={`${meta.label} credentials`}
                            description={meta.docsHint}
                          />
                        </div>
                        {kr?.fingerprint && (
                          <p className="mt-1 font-mono text-xs text-text-tertiary select-text">
                            Key: {kr.fingerprint}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setForm(EMPTY_FORM);
                            setEditingProviderId(isEditing ? null : meta.id);
                          }}
                          iconLeading={<Key01 className="size-3.5" />}
                        >
                          {isEditing
                            ? "Cancel"
                            : isConfigured
                              ? "Rotate Key"
                              : "Add Key"}
                        </Button>
                        {isConfigured && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleDeleteCredential(meta.id)}
                            aria-label={`Remove ${meta.label} key`}
                          >
                            <Trash01 className="size-4 text-text-error-primary" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Smooth CSS-grid slide-down accordion */}
                    <div
                      aria-hidden={!isEditing}
                      className={cn(
                        "grid transition-[grid-template-rows,opacity] duration-250 ease-[cubic-bezier(0.16,1,0.3,1)]",
                        isEditing
                          ? "grid-rows-[1fr] opacity-100"
                          : "pointer-events-none grid-rows-[0fr] opacity-0",
                      )}
                    >
                      <div className="overflow-hidden">
                        <div className="mt-4 space-y-3 rounded-lg border border-border-secondary bg-bg-secondary p-4">
                          {meta.credentialShape === "token" && (
                            <div>
                              <FieldLabel label={`${meta.label} API Token`} />
                              <Input
                                type="password"
                                placeholder="Paste API token…"
                                tabIndex={isEditing ? 0 : -1}
                                value={form.token}
                                onChange={(e) =>
                                  setForm({ ...form, token: e.target.value })
                                }
                              />
                            </div>
                          )}

                          {meta.credentialShape === "keys" && (
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div>
                                <FieldLabel label="AWS Access Key ID" />
                                <Input
                                  placeholder="AKIA…"
                                  tabIndex={isEditing ? 0 : -1}
                                  value={form.accessKeyId}
                                  onChange={(e) =>
                                    setForm({
                                      ...form,
                                      accessKeyId: e.target.value,
                                    })
                                  }
                                />
                              </div>
                              <div>
                                <FieldLabel label="AWS Secret Access Key" />
                                <Input
                                  type="password"
                                  placeholder="Secret key…"
                                  tabIndex={isEditing ? 0 : -1}
                                  value={form.secretAccessKey}
                                  onChange={(e) =>
                                    setForm({
                                      ...form,
                                      secretAccessKey: e.target.value,
                                    })
                                  }
                                />
                              </div>
                              <div className="sm:col-span-2">
                                <FieldLabel label="Session Token" />
                                <Input
                                  type="password"
                                  placeholder="Optional (STS temporary credentials)"
                                  tabIndex={isEditing ? 0 : -1}
                                  value={form.sessionToken}
                                  onChange={(e) =>
                                    setForm({
                                      ...form,
                                      sessionToken: e.target.value,
                                    })
                                  }
                                />
                              </div>
                            </div>
                          )}

                          {meta.credentialShape === "serviceAccount" && (
                            <div className="space-y-3">
                              <div>
                                <FieldLabel
                                  label="GCP Service Account JSON Key"
                                  tooltip="Stored directly in your OS Keyring — never written to Convex SQLite."
                                />
                                <Textarea
                                  rows={4}
                                  tabIndex={isEditing ? 0 : -1}
                                  className="font-mono text-xs"
                                  placeholder='{"type": "service_account", "project_id": "...", ...}'
                                  value={form.serviceAccountKey}
                                  onChange={(e) =>
                                    setForm({
                                      ...form,
                                      serviceAccountKey: e.target.value,
                                    })
                                  }
                                />
                              </div>
                              <div>
                                <FieldLabel label="Project ID Override" />
                                <Input
                                  placeholder="my-gcp-project"
                                  tooltip="Optional — defaults to the project_id field inside your Service Account JSON key."
                                  tabIndex={isEditing ? 0 : -1}
                                  value={form.projectId}
                                  onChange={(e) =>
                                    setForm({
                                      ...form,
                                      projectId: e.target.value,
                                    })
                                  }
                                />
                              </div>
                            </div>
                          )}

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-[11px] text-text-tertiary">
                              {meta.docsHint}
                            </span>
                            <div className="flex shrink-0 items-center gap-2">
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setEditingProviderId(null)}
                              >
                                Cancel
                              </Button>
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={savingKey}
                                onClick={() =>
                                  void handleSaveCredential(
                                    meta.id,
                                    meta.credentialShape,
                                  )
                                }
                              >
                                {savingKey ? "Saving…" : "Save to OS Keyring"}
                              </Button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </Tabs.Panel>

        {/* 2. APPEARANCE & CURRENCY */}
        <Tabs.Panel id="appearance">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader
                title="Appearance"
                description="Pick a colour theme, then sync with your OS or pin Light / Dark mode."
              />
              <div className="space-y-4 p-5">
                <div>
                  <FieldLabel
                    label="Colour theme"
                    tooltip="Valeon is FleetDeck's own theme. The others are popular editor themes, each with the light and dark variants its project ships."
                  />
                  <Select
                    aria-label="Colour theme"
                    value={colorTheme}
                    options={colorThemeOptions}
                    onValueChange={(value) => {
                      if (!isColorThemeId(value)) return;
                      onColorThemeChange(value);
                      void updateDeckSettings({ colorTheme: value });
                    }}
                  />
                </div>
                <div>
                  <div className="grid grid-cols-3 gap-2.5">
                    {(
                      [
                        { id: "system", label: "System", icon: Monitor01 },
                        { id: "light", label: "Light", icon: Sun },
                        { id: "dark", label: "Dark", icon: Moon01 },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        disabled={singleVariantNote !== null}
                        onClick={() => {
                          onThemeChange(id);
                          void updateDeckSettings({ theme: id });
                        }}
                        className={cn(
                          "flex cursor-pointer flex-col items-center gap-2 rounded-xl border p-4 text-xs font-medium transition-all disabled:cursor-not-allowed disabled:opacity-50",
                          themeMode === id
                            ? "border-brand-500 bg-bg-brand-primary text-text-brand-primary shadow-xs"
                            : "border-border-secondary bg-bg-secondary text-text-secondary enabled:hover:border-border-primary",
                        )}
                      >
                        <Icon className="size-5" />
                        {label}
                      </button>
                    ))}
                  </div>
                  {singleVariantNote && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {singleVariantNote}
                    </p>
                  )}
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Currency & Billing Estimates"
                description="Native provider currencies are always preserved; optionally display rolled-up estimates."
              />
              <div className="space-y-4 p-5">
                <div>
                  <FieldLabel
                    label="Preferred Display Currency"
                    tooltip="Used for converted multi-cloud rollups and hourly burn-rate alerts."
                  />
                  <Select
                    value={settings?.preferredCurrency ?? "USD"}
                    onChange={(e) =>
                      void updateDeckSettings({
                        preferredCurrency: e.target.value,
                      })
                    }
                  >
                    {SUPPORTED_CURRENCIES.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </Select>
                </div>

                <Toggle
                  checked={settings?.showConvertedTotals ?? false}
                  onChange={(checked) =>
                    void updateDeckSettings({ showConvertedTotals: checked })
                  }
                  label="Show converted currency rollups"
                  description="Shows an approximate combined total alongside exact native currency totals."
                />

                <div className="space-y-2.5 border-t border-border-secondary pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-text-secondary">
                        Custom FX Rates (1 unit → USD)
                      </span>
                      <InfoTooltip
                        title="FX Conversion Rates"
                        description="Used purely for local display rollups. Underlying usage records always store exact native provider currency amounts."
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={async () => {
                          await updateDeckSettings({
                            fxRatesJson: JSON.stringify(DEFAULT_FX_RATES),
                          });
                          setFeedback("Reset FX rates to defaults.");
                        }}
                      >
                        Reset
                      </Button>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={async () => {
                          const rates: Record<string, number> = { USD: 1 };
                          for (const [cur, raw] of Object.entries(fxDraft)) {
                            const n = Number.parseFloat(raw);
                            if (Number.isFinite(n) && n > 0) rates[cur] = n;
                          }
                          await updateDeckSettings({
                            fxRatesJson: JSON.stringify(rates),
                          });
                          setFeedback("Saved custom FX conversion rates.");
                        }}
                      >
                        Save FX
                      </Button>
                    </div>
                  </div>
                  <div className="grid grid-cols-5 gap-2">
                    {SUPPORTED_CURRENCIES.filter((c) => c !== "USD").map(
                      (cur) => (
                        <div key={cur}>
                          <FieldLabel label={cur} />
                          <Input
                            type="number"
                            step="0.0001"
                            className="h-8 px-2 font-mono text-xs"
                            value={fxDraft[cur] ?? ""}
                            onChange={(e) =>
                              setFxDraft({ ...fxDraft, [cur]: e.target.value })
                            }
                          />
                        </div>
                      ),
                    )}
                  </div>
                </div>

                <div className="flex items-end gap-2 border-t border-border-secondary pt-4">
                  <div className="flex-1">
                    <FieldLabel
                      label={`Burn-Rate Alert (${settings?.preferredCurrency ?? "USD"}/hr)`}
                    />
                    <Input
                      type="number"
                      step="0.05"
                      min="0"
                      className="font-mono"
                      placeholder="Off (leave blank)"
                      tooltip="Sends a native desktop notification whenever live hourly spend exceeds this threshold."
                      value={burnAlertInput}
                      onChange={(e) => setBurnAlertInput(e.target.value)}
                    />
                  </div>
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={async () => {
                      const val = Number.parseFloat(burnAlertInput);
                      await updateDeckSettings({
                        burnRateAlertHourly:
                          Number.isFinite(val) && val > 0 ? val : null,
                      });
                      setFeedback(
                        Number.isFinite(val) && val > 0
                          ? `Burn-rate alert set to ${val} ${settings?.preferredCurrency ?? "USD"}/hr.`
                          : "Burn-rate alert disabled.",
                      );
                    }}
                  >
                    Save Alert
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        </Tabs.Panel>

        {/* 3. DESKTOP & SANDBOX */}
        <Tabs.Panel id="desktop">
          <div className="space-y-6">
            <Card>
              <CardHeader
                title="System Tray & Wake Lifecycle"
                description="Keep local Convex ticking in the background and recover automatically after sleep."
              />
              <div className="space-y-5 p-5">
                <Toggle
                  checked={settings?.closeToTray ?? true}
                  onChange={(checked) => {
                    void setCloseToTray(checked);
                    void updateDeckSettings({ closeToTray: checked });
                  }}
                  label="Close window to System Tray"
                  description="Keeps local Convex, 1-minute tick polling, and live burn-rate tracking active when the window closes."
                />
                <Toggle
                  checked={settings?.autoReconcileOnWake ?? true}
                  onChange={(checked) =>
                    void updateDeckSettings({ autoReconcileOnWake: checked })
                  }
                  label="Auto-reconcile on launch and wake"
                  description="Runs catch-up tick + sweep checks whenever FleetDeck opens or your machine wakes from sleep."
                />
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Automatic Updates"
                description="Signed updates are checked in the background every 30 minutes against GitHub Releases."
                actions={
                  <div className="flex items-center gap-2">
                    <Badge tone="neutral">v{appVersion}</Badge>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={checkingUpdate}
                      onClick={async () => {
                        setCheckingUpdate(true);
                        setUpdateError(null);
                        try {
                          const res = await checkForUpdate();
                          setUpdateInfo(res);
                          if (!res.availableVersion) {
                            setFeedback(
                              res.mode === "unavailable"
                                ? "Updates aren't available for this build."
                                : `FleetDeck v${res.currentVersion} is up to date.`,
                            );
                          }
                        } catch (err) {
                          setUpdateError((err as Error).message);
                        } finally {
                          setCheckingUpdate(false);
                        }
                      }}
                      iconLeading={
                        <RefreshCw01
                          className={cn(
                            "size-3.5",
                            checkingUpdate && "animate-spin",
                          )}
                        />
                      }
                    >
                      {checkingUpdate ? "Checking…" : "Check for Updates"}
                    </Button>
                  </div>
                }
              />
              {((updateInfo && updateNotice(updateInfo)) || updateError) && (
                <div className="space-y-3 p-5">
                  {updateError && (
                    <div className="rounded-lg border border-border-error bg-bg-error-primary px-3.5 py-2.5 text-xs text-text-error-primary">
                      {updateError}
                    </div>
                  )}
                  {updateInfo && updateNotice(updateInfo) && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-brand/40 bg-bg-brand-primary px-4 py-3">
                      <div>
                        <div className="text-xs font-semibold text-text-primary">
                          {updateNotice(updateInfo)?.message}
                        </div>
                        {updateNotice(updateInfo)?.canInstall && (
                          <p className="mt-0.5 text-[11px] text-text-secondary">
                            Signature verified via minisign. Local Convex will
                            flush cleanly before restarting.
                          </p>
                        )}
                      </div>
                      {updateNotice(updateInfo)?.canInstall && (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={installingUpdate}
                          onClick={async () => {
                            setInstallingUpdate(true);
                            setUpdateError(null);
                            try {
                              await installUpdate();
                            } catch (err) {
                              setUpdateError((err as Error).message);
                              setInstallingUpdate(false);
                            }
                          }}
                        >
                          {installingUpdate
                            ? "Installing…"
                            : "Install & Restart"}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </Card>

            <Card>
              <CardHeader
                title="Sandbox / Demo Mode"
                description="Explore every workflow locally with a built-in simulated Hetzner cloud—zero real API keys required."
              />
              <div className="space-y-4 p-5">
                <Toggle
                  checked={settings?.sandboxMode ?? false}
                  onChange={(checked) =>
                    void updateDeckSettings({ sandboxMode: checked })
                  }
                  label="Enable Sandbox Mode"
                  description="Registers a simulated account against local /sim/hetzner/v1 for risk-free provisioning, snapshots, adoption, and drift testing."
                />

                {settings?.sandboxMode && (
                  <div className="space-y-3 rounded-xl border border-border-secondary bg-bg-secondary p-4 animate-[fd-page-in_160ms_ease-out_both]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-text-primary">
                          Simulator Test Actions
                        </div>
                        <p className="mt-0.5 text-[11px] text-text-tertiary">
                          Seed unmanaged servers to test Adopt, or simulate
                          console deletions to watch Reconciliation catch drift.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={async () => {
                            const seeded = await seedUnmanagedServer({});
                            setFeedback(
                              `Seeded unmanaged sandbox server "${seeded.name}" (label env=sandbox-legacy) — try Adopt Existing on Instances.`,
                            );
                          }}
                        >
                          Seed Unmanaged Server
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={async () => {
                            await resetSandbox({});
                            setFeedback(
                              "Cleared all simulated Sandbox cloud resources.",
                            );
                          }}
                        >
                          Reset Sandbox
                        </Button>
                      </div>
                    </div>

                    {(sandboxResources ?? []).filter((r) => r.kind === "server")
                      .length > 0 && (
                      <div className="space-y-1.5 border-t border-border-secondary pt-3">
                        <div className="text-[11px] font-medium text-text-tertiary">
                          Simulated Cloud Servers
                        </div>
                        {(sandboxResources ?? [])
                          .filter((r) => r.kind === "server")
                          .map((srv) => (
                            <div
                              key={srv._id}
                              className="flex items-center justify-between gap-2 rounded-lg bg-card px-3 py-2 text-xs ring-1 ring-border"
                            >
                              <div className="text-text-primary">
                                <span className="font-mono">
                                  #{srv.simId} · {srv.name}
                                </span>{" "}
                                <span className="text-text-tertiary">
                                  ({formatLocationName("hetzner", srv.location)}{" "}
                                  · {srv.serverType})
                                </span>
                              </div>
                              <Button
                                variant="ghost"
                                size="xs"
                                onClick={async () => {
                                  await simulateExternalDelete({
                                    simId: srv.simId,
                                  });
                                  setFeedback(
                                    `Deleted #${srv.simId} in Sandbox cloud. Run Sync to watch reconciliation detect it.`,
                                  );
                                }}
                              >
                                Simulate External Delete
                              </Button>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Card>
          </div>
        </Tabs.Panel>

        {/* 4. FLEET POLICY */}
        <Tabs.Panel id="policy">
          <Card>
            <CardHeader
              title="Fleet Identity & convex-fleet Policy"
              description="Hover any info icon for details on isolation, sweep safety, retention, and boot callbacks."
            />
            <div className="space-y-5 p-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <FieldLabel label="Fleet ID" />
                  <Input
                    className="font-mono"
                    tooltip="1–16 lowercase alphanumeric characters ([a-z0-9]). Isolates this FleetDeck instance so sweeps never touch other servers."
                    value={fleetIdInput}
                    onChange={(e) => setFleetIdInput(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel label="Sweep Grace Period" />
                  <Input
                    className="font-mono"
                    tooltip="Resources younger than this duration (e.g. 1h) are skipped by orphan sweeps so in-flight creates are never interrupted."
                    value={sweepGraceInput}
                    onChange={(e) => setSweepGraceInput(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel label="Boot Deadline" />
                  <Input
                    className="font-mono"
                    tooltip="How long a new server has to report its boot before it's marked as missed. Only used with a public boot callback URL."
                    value={bootDeadlineInput}
                    onChange={(e) => setBootDeadlineInput(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel label="Public Boot Callback URL" />
                  <Input
                    className="font-mono"
                    placeholder="Zero-config local SSH readiness"
                    tooltip="Optional Tier-2 URL (e.g. Tailscale Funnel https://host.ts.net/fleet/booted) for cloud-init phone-home callbacks."
                    value={bootCallbackInput}
                    onChange={(e) => setBootCallbackInput(e.target.value)}
                  />
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Servers can't reach this computer by default, so FleetDeck
                    checks readiness by probing SSH. A public callback needs a
                    tunnel such as Tailscale Funnel.
                  </p>
                </div>
                <div>
                  <FieldLabel label="Row Retention" />
                  <Input
                    className="font-mono"
                    placeholder="Keep forever"
                    tooltip="Optional (min 1d, e.g. 30d). Automatically prunes deleted resource rows older than this window."
                    value={retentionRowsInput}
                    onChange={(e) => setRetentionRowsInput(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel label="Sweep & Adopt Report Retention" />
                  <Input
                    className="font-mono"
                    placeholder="Keep forever"
                    tooltip="Optional (min 1d, e.g. 14d). Automatically prunes older sweep and adoption audit reports."
                    value={retentionSweepInput}
                    onChange={(e) => setRetentionSweepInput(e.target.value)}
                  />
                </div>
              </div>

              <Toggle
                checked={settings?.sweepDryRun ?? true}
                onChange={(checked) =>
                  void updateDeckSettings({ sweepDryRun: checked })
                }
                label="Dry-run sweeps by default (recommended)"
                description="Records orphan/expired findings for review instead of automatically deleting cloud resources on wake."
              />

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-secondary pt-4">
                <div className="flex items-center gap-2 text-xs text-text-tertiary">
                  <Database01 className="size-4 shrink-0" />
                  <span className="truncate font-mono select-text">
                    {backendConfig?.convexUrl || "local sidecar"} ·{" "}
                    {backendConfig?.dbPath || "SQLite"}
                  </span>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void handleSaveFleetIdentity()}
                  iconLeading={<Shield01 className="size-4" />}
                >
                  Save Policy
                </Button>
              </div>
            </div>
          </Card>
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
