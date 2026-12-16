import {
  Activity,
  BarChartSquare02,
  Clipboard,
  Copy01,
  CpuChip01,
  Database01,
  Globe02,
  Grid01,
  LayersThree01,
  Monitor01,
  Moon01,
  Plus,
  RefreshCw01,
  SearchMd,
  Server04,
  Settings01,
  Sun,
} from "@untitledui/icons";
import { type ReactNode, useEffect } from "react";
import {
  ButtonGroup,
  ButtonGroupItem,
} from "@/components/base/button-group/button-group";
import {
  ContextMenuOverlay,
  Dropdown,
  useContextMenu,
} from "@/components/base/dropdown/context-menu";
import { Badge } from "@/components/ui/Badge";
import { BrandLockup } from "@/components/ui/BrandLockup";
import { Button } from "@/components/ui/Button";
import type { ThemeMode } from "@/hooks/useTheme";
import { copyText, readText } from "@/lib/clipboard";
import { cn } from "@/lib/cn";
import {
  type ColorThemeId,
  cycleThemeItem,
  getColorTheme,
} from "@/lib/colorThemes";
import { formatRelativeTime } from "@/lib/currency";
import type { UpdateStatus } from "@/lib/tauri";
import { updateNotice } from "@/lib/updates";

export type NavSection =
  | "dashboard"
  | "instances"
  | "regions"
  | "infrastructure"
  | "catalog"
  | "usage"
  | "activity"
  | "settings";

const NAV_ITEMS: {
  id: NavSection;
  label: string;
  icon: typeof Grid01;
}[] = [
  { id: "dashboard", label: "Dashboard", icon: Grid01 },
  { id: "instances", label: "Instances", icon: Server04 },
  { id: "regions", label: "Failover Regions", icon: Globe02 },
  { id: "infrastructure", label: "Infrastructure", icon: LayersThree01 },
  { id: "catalog", label: "Catalog", icon: CpuChip01 },
  { id: "usage", label: "Usage & Billing", icon: BarChartSquare02 },
  { id: "activity", label: "Activity & Sync", icon: Activity },
  { id: "settings", label: "Settings", icon: Settings01 },
];

type GlobalMenuContext = {
  selectedText: string;
  editableEl: HTMLInputElement | HTMLTextAreaElement | null;
};

type AppShellProps = {
  active: NavSection;
  onSelect: (section: NavSection) => void;
  themeMode: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  colorTheme: ColorThemeId;
  /** Set while the colour theme has one variant: the mode controls are disabled. */
  singleVariantNote: string | null;
  sandboxMode: boolean;
  lastReconciledAt?: number;
  runningCount: number;
  reconciling: boolean;
  onReconcile: () => void;
  onOpenPalette: () => void;
  onOpenLaunch: () => void;
  onExitSandbox: () => void;
  onOpenSandboxTools: () => void;
  availableUpdate?: UpdateStatus | null;
  installingUpdate?: boolean;
  onInstallUpdate?: () => void;
  onDismissUpdate?: () => void;
  backendReady: boolean;
  children: ReactNode;
};

export function AppShell({
  active,
  onSelect,
  themeMode,
  onThemeChange,
  colorTheme,
  singleVariantNote,
  sandboxMode,
  lastReconciledAt,
  runningCount,
  reconciling,
  onReconcile,
  onOpenPalette,
  onOpenLaunch,
  onExitSandbox,
  onOpenSandboxTools,
  availableUpdate,
  installingUpdate,
  onInstallUpdate,
  onDismissUpdate,
  backendReady,
  children,
}: AppShellProps) {
  const globalMenu = useContextMenu<GlobalMenuContext>();

  useEffect(() => {
    const handleGlobalContextMenu = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      const target = event.target as HTMLElement | null;
      const editableEl =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement
          ? target
          : null;
      const selectedText = editableEl
        ? editableEl.value.slice(
            editableEl.selectionStart ?? 0,
            editableEl.selectionEnd ?? 0,
          )
        : (window.getSelection()?.toString() ?? "");

      globalMenu.openAt(event.clientX, event.clientY, {
        selectedText,
        editableEl,
      });
    };

    document.addEventListener("contextmenu", handleGlobalContextMenu);
    return () =>
      document.removeEventListener("contextmenu", handleGlobalContextMenu);
  }, [globalMenu.openAt]);

  const cycleItem = cycleThemeItem(themeMode, getColorTheme(colorTheme));

  const handleGlobalMenuAction = (key: string | number) => {
    const ctx = globalMenu.data;
    switch (String(key)) {
      case "copy": {
        if (ctx?.selectedText) {
          void copyText(ctx.selectedText, "text");
        }
        break;
      }
      case "paste": {
        const el = ctx?.editableEl;
        if (el) {
          void readText().then((clip) => {
            if (clip === null) return;
            const start = el.selectionStart ?? el.value.length;
            const end = el.selectionEnd ?? el.value.length;
            const nextVal = `${el.value.slice(0, start)}${clip}${el.value.slice(end)}`;
            const proto =
              el instanceof HTMLTextAreaElement
                ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
            setter?.call(el, nextVal);
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.focus();
            el.setSelectionRange(start + clip.length, start + clip.length);
          });
        }
        break;
      }
      case "launch":
        onOpenLaunch();
        break;
      case "palette":
        onOpenPalette();
        break;
      case "reconcile":
        if (!reconciling && backendReady) onReconcile();
        break;
      case "nav-dashboard":
        onSelect("dashboard");
        break;
      case "nav-instances":
        onSelect("instances");
        break;
      case "nav-settings":
        onSelect("settings");
        break;
      case "theme-cycle": {
        if (!cycleItem.disabled) onThemeChange(cycleItem.next);
        break;
      }
    }
  };

  const hasTextAction =
    Boolean(globalMenu.data?.selectedText) ||
    Boolean(globalMenu.data?.editableEl);

  return (
    <div className="relative z-10 flex h-screen overflow-hidden bg-transparent text-text-primary">
      {/* Persistent Untitled UI Left Sidebar using @valeon-org/ui --sidebar* tokens */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar/92 text-sidebar-foreground backdrop-blur-xs">
        <div className="flex h-15 items-center justify-between border-b border-sidebar-border px-4">
          <BrandLockup compact />
          {sandboxMode && (
            <button
              type="button"
              onClick={onOpenSandboxTools}
              className="cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Badge tone="warning" dot>
                Sandbox
              </Badge>
            </button>
          )}
        </div>

        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={onOpenPalette}
            className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-sidebar-border bg-card/70 px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-ring/50 hover:text-foreground"
          >
            <span className="flex items-center gap-2">
              <SearchMd className="size-3.5" />
              <span>Quick actions…</span>
            </span>
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px]">
              ⌘K
            </kbd>
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="size-4.5 shrink-0" />
                  {item.label}
                </span>
                {item.id === "instances" && runningCount > 0 && (
                  <span className="rounded-full bg-bg-tertiary px-2 py-0.5 font-mono text-[11px] text-text-secondary tabular-nums">
                    {runningCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Footer: Local Convex health, Sync & Theme */}
        <div className="space-y-3 border-t border-sidebar-border p-3">
          <div className="rounded-lg border border-sidebar-border bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
                <Database01 className="size-3.5 text-text-quaternary" />
                Local Convex
              </span>
              <Badge tone={backendReady ? "success" : "warning"} dot>
                {backendReady ? "Online" : "Booting"}
              </Badge>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-text-tertiary">
              <span>Synced {formatRelativeTime(lastReconciledAt)}</span>
              <Button
                variant="tertiary"
                size="xs"
                onClick={onReconcile}
                disabled={reconciling || !backendReady}
                className="h-6 px-1.5 text-[11px]"
                iconLeading={
                  <RefreshCw01
                    className={cn("size-3", reconciling && "animate-spin")}
                  />
                }
              >
                Sync
              </Button>
            </div>
          </div>

          <ButtonGroup
            size="sm"
            aria-label="Theme preference"
            isDisabled={singleVariantNote !== null}
            disallowEmptySelection
            selectedKeys={[themeMode]}
            onSelectionChange={(keys) => {
              const first = Array.from(keys)[0];
              if (first === "system" || first === "light" || first === "dark") {
                onThemeChange(first);
              }
            }}
            className="grid w-full grid-cols-3"
          >
            {(
              [
                { id: "system", label: "System", icon: Monitor01 },
                { id: "light", label: "Light", icon: Sun },
                { id: "dark", label: "Dark", icon: Moon01 },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <ButtonGroupItem
                key={id}
                id={id}
                className="justify-center px-2 py-1.5 text-xs"
                iconLeading={<Icon className="size-3.5 shrink-0" />}
              >
                {label}
              </ButtonGroupItem>
            ))}
          </ButtonGroup>
          {singleVariantNote && (
            <p className="-mt-1.5 text-center text-[11px] text-muted-foreground">
              {singleVariantNote}
            </p>
          )}
        </div>
      </aside>

      {/* Main Content Scroll Area with persistent Update & Sandbox bars + smooth page transition */}
      <main className="relative z-10 flex flex-1 flex-col overflow-hidden bg-transparent">
        {availableUpdate && updateNotice(availableUpdate) && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border-brand/40 bg-bg-brand-primary/95 px-6 py-2.5 backdrop-blur-xs animate-[fd-page-in_180ms_cubic-bezier(0.16,1,0.3,1)_both] lg:px-8">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <Badge tone="success" dot>
                {updateNotice(availableUpdate)?.badge}
              </Badge>
              <span className="text-text-primary">
                {updateNotice(availableUpdate)?.message}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {onDismissUpdate && (
                <Button variant="tertiary" size="xs" onClick={onDismissUpdate}>
                  Later
                </Button>
              )}
              {onInstallUpdate && updateNotice(availableUpdate)?.canInstall && (
                <Button
                  variant="primary"
                  size="xs"
                  disabled={installingUpdate}
                  onClick={onInstallUpdate}
                >
                  {installingUpdate ? "Installing…" : "Install & Restart"}
                </Button>
              )}
            </div>
          </div>
        )}
        {sandboxMode && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border-brand/35 bg-bg-brand-primary/95 px-6 py-2.5 backdrop-blur-xs animate-[fd-page-in_180ms_cubic-bezier(0.16,1,0.3,1)_both] lg:px-8">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <Badge tone="warning" dot>
                Sandbox Mode
              </Badge>
              <span className="text-text-secondary">
                Using local simulated Hetzner cloud — no real cloud accounts or
                charges.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="tertiary" size="xs" onClick={onOpenSandboxTools}>
                Sandbox Tools
              </Button>
              <Button variant="secondary" size="xs" onClick={onExitSandbox}>
                Exit Sandbox Mode
              </Button>
            </div>
          </div>
        )}
        <div className="flex-1 overflow-y-auto">
          <div
            key={active}
            className="mx-auto max-w-7xl px-6 py-6 lg:px-8 animate-[fd-page-in_200ms_cubic-bezier(0.16,1,0.3,1)_both]"
          >
            {children}
          </div>
        </div>
      </main>

      {/* Global Untitled UI Context Menu replacing native WebKitGTK browser menu */}
      <ContextMenuOverlay
        isOpen={globalMenu.isOpen}
        onOpenChange={globalMenu.setOpen}
        point={globalMenu.point}
        anchorRef={globalMenu.anchorRef}
        ariaLabel="FleetDeck context menu"
        onAction={handleGlobalMenuAction}
      >
        {globalMenu.data?.selectedText && (
          <Dropdown.Item id="copy" icon={Copy01} addon="⌘C">
            Copy
          </Dropdown.Item>
        )}
        {globalMenu.data?.editableEl && (
          <Dropdown.Item id="paste" icon={Clipboard} addon="⌘V">
            Paste
          </Dropdown.Item>
        )}
        {hasTextAction && <Dropdown.Separator />}

        <Dropdown.Item id="launch" icon={Plus}>
          Launch Instance
        </Dropdown.Item>
        <Dropdown.Item id="palette" icon={SearchMd} addon="⌘K">
          Command Palette
        </Dropdown.Item>
        <Dropdown.Item
          id="reconcile"
          icon={RefreshCw01}
          isDisabled={reconciling || !backendReady}
        >
          Reconcile Fleet Now
        </Dropdown.Item>

        <Dropdown.Separator />

        <Dropdown.Item id="nav-dashboard" icon={Grid01}>
          Dashboard
        </Dropdown.Item>
        <Dropdown.Item id="nav-instances" icon={Server04}>
          Instances
        </Dropdown.Item>
        <Dropdown.Item id="nav-settings" icon={Settings01}>
          Settings
        </Dropdown.Item>

        <Dropdown.Separator />

        <Dropdown.Item
          id="theme-cycle"
          isDisabled={cycleItem.disabled}
          icon={
            themeMode === "dark"
              ? Moon01
              : themeMode === "light"
                ? Sun
                : Monitor01
          }
          addon={cycleItem.addon}
        >
          Cycle Theme
        </Dropdown.Item>
      </ContextMenuOverlay>
    </div>
  );
}
