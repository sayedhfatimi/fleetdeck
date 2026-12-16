import { api } from "@convex/_generated/api";
import {
  Activity,
  BarChartSquare02,
  Brush01,
  Copy01,
  CpuChip01,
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
  TerminalBrowser,
} from "@untitledui/icons";
import { useQuery } from "convex/react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  ListBox,
  ListBoxItem,
  Modal,
  ModalOverlay,
} from "react-aria-components";
import type { NavSection } from "@/components/layout/AppShell";
import { useServerSsh } from "@/hooks/useServerSsh";
import type { ThemeMode } from "@/hooks/useTheme";
import type { ColorThemeId } from "@/lib/colorThemes";
import { colorThemeCommands, firstRunnable } from "@/lib/commandPalette";
import { availableActions } from "@/lib/resourceActions";

type PaletteCommand = {
  id: string;
  label: string;
  group: "Actions" | "Navigation" | "Instances" | "Theme";
  hint?: string;
  icon: ReactNode;
  /** Shown but not runnable (the mode commands under a single-variant theme). */
  disabled?: boolean;
  run: () => void;
};

export function CommandPalette({
  open,
  onOpenChange,
  onNavigate,
  onLaunch,
  onReconcile,
  onSyncCatalog,
  onThemeChange,
  colorTheme,
  onColorThemeChange,
  singleVariantNote,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate: (section: NavSection) => void;
  onLaunch: () => void;
  onReconcile: () => void;
  onSyncCatalog: () => void;
  onThemeChange: (mode: ThemeMode) => void;
  colorTheme: ColorThemeId;
  onColorThemeChange: (id: ColorThemeId) => void;
  /** Set while the colour theme has one variant: the mode commands are disabled. */
  singleVariantNote: string | null;
}) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const ssh = useServerSsh();
  const serversPage = useQuery(api.servers.listResources, {
    kind: "server",
    numItems: 50,
  });

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const commands = useMemo<PaletteCommand[]>(() => {
    const items: PaletteCommand[] = [
      {
        id: "act-launch",
        label: "Launch New Compute Instance",
        group: "Actions",
        hint: "Provision",
        icon: <Plus className="size-4" />,
        run: onLaunch,
      },
      {
        id: "act-reconcile",
        label: "Reconcile Fleet Now",
        group: "Actions",
        hint: "tick + sweep",
        icon: <RefreshCw01 className="size-4" />,
        run: onReconcile,
      },
      {
        id: "act-sync-catalog",
        label: "Sync Provider Catalog",
        group: "Actions",
        hint: "Prices & stock",
        icon: <CpuChip01 className="size-4" />,
        run: onSyncCatalog,
      },
      {
        id: "nav-dashboard",
        label: "Go to Dashboard",
        group: "Navigation",
        icon: <Grid01 className="size-4" />,
        run: () => onNavigate("dashboard"),
      },
      {
        id: "nav-instances",
        label: "Go to Instances",
        group: "Navigation",
        icon: <Server04 className="size-4" />,
        run: () => onNavigate("instances"),
      },
      {
        id: "nav-regions",
        label: "Go to Failover Regions",
        group: "Navigation",
        icon: <Globe02 className="size-4" />,
        run: () => onNavigate("regions"),
      },
      {
        id: "nav-infra",
        label: "Go to Infrastructure",
        group: "Navigation",
        hint: "Keys, Firewalls, IPs, Snapshots",
        icon: <LayersThree01 className="size-4" />,
        run: () => onNavigate("infrastructure"),
      },
      {
        id: "nav-catalog",
        label: "Go to Catalog & Capabilities",
        group: "Navigation",
        icon: <CpuChip01 className="size-4" />,
        run: () => onNavigate("catalog"),
      },
      {
        id: "nav-usage",
        label: "Go to Usage & Billing",
        group: "Navigation",
        icon: <BarChartSquare02 className="size-4" />,
        run: () => onNavigate("usage"),
      },
      {
        id: "nav-activity",
        label: "Go to Activity & Sync",
        group: "Navigation",
        icon: <Activity className="size-4" />,
        run: () => onNavigate("activity"),
      },
      {
        id: "nav-settings",
        label: "Go to Settings",
        group: "Navigation",
        hint: "Keyring, Theme, Sandbox",
        icon: <Settings01 className="size-4" />,
        run: () => onNavigate("settings"),
      },
      {
        id: "theme-system",
        label: "Theme: Follow OS System",
        group: "Theme",
        hint: singleVariantNote ?? undefined,
        disabled: singleVariantNote !== null,
        icon: <Monitor01 className="size-4" />,
        run: () => onThemeChange("system"),
      },
      {
        id: "theme-light",
        label: "Theme: Light Mode",
        group: "Theme",
        hint: singleVariantNote ?? undefined,
        disabled: singleVariantNote !== null,
        icon: <Sun className="size-4" />,
        run: () => onThemeChange("light"),
      },
      {
        id: "theme-dark",
        label: "Theme: Dark Mode",
        group: "Theme",
        hint: singleVariantNote ?? undefined,
        disabled: singleVariantNote !== null,
        icon: <Moon01 className="size-4" />,
        run: () => onThemeChange("dark"),
      },
      ...colorThemeCommands(colorTheme).map(({ id, label, hint, themeId }) => ({
        id,
        label,
        group: "Theme" as const,
        hint,
        icon: <Brush01 className="size-4" />,
        run: () => onColorThemeChange(themeId),
      })),
    ];

    for (const srv of serversPage?.page ?? []) {
      if (!availableActions(srv).has("copy-ssh") || !srv.ip) continue;
      const ip = srv.ip;
      items.push({
        id: `ssh-copy-${srv.id}`,
        label: `Copy SSH · ${srv.name}`,
        group: "Instances",
        hint: ip,
        icon: <Copy01 className="size-4" />,
        run: () => void ssh.copy({ id: srv.id, name: srv.name, ip }),
      });
      items.push({
        id: `ssh-term-${srv.id}`,
        label: `Open Terminal · ${srv.name}`,
        group: "Instances",
        hint: ip,
        icon: <TerminalBrowser className="size-4" />,
        run: () => void ssh.open({ id: srv.id, name: srv.name, ip }),
      });
    }

    return items;
  }, [
    serversPage,
    ssh,
    onLaunch,
    onNavigate,
    onReconcile,
    onSyncCatalog,
    onThemeChange,
    colorTheme,
    onColorThemeChange,
    singleVariantNote,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q) ||
        (c.hint?.toLowerCase().includes(q) ?? false),
    );
  }, [commands, query]);

  const execute = (cmd: PaletteCommand) => {
    onOpenChange(false);
    cmd.run();
  };

  return (
    <ModalOverlay
      isOpen={open}
      onOpenChange={onOpenChange}
      isDismissable
      className={({ isEntering, isExiting }) =>
        `fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[14vh] backdrop-blur-[2px] ${
          isEntering
            ? "animate-[fd-overlay-in_180ms_cubic-bezier(0.16,1,0.3,1)_both]"
            : ""
        } ${isExiting ? "animate-[fd-overlay-out_140ms_ease-in_both]" : ""}`
      }
    >
      <Modal
        className={({ isEntering, isExiting }) =>
          `w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none will-change-transform ${
            isEntering
              ? "animate-[fd-modal-in_200ms_cubic-bezier(0.16,1,0.3,1)_both]"
              : ""
          } ${isExiting ? "animate-[fd-modal-out_140ms_ease-in_both]" : ""}`
        }
      >
        <Dialog aria-label="Command palette" className="outline-none">
          <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
            <SearchMd className="size-4.5 shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                const first = firstRunnable(filtered);
                if (e.key === "Enter" && first) {
                  e.preventDefault();
                  execute(first);
                }
              }}
              placeholder="Jump to page, launch instance, copy SSH, switch theme…"
              className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              ESC
            </kbd>
          </div>

          <ListBox
            aria-label="Commands"
            items={filtered}
            onAction={(key) => {
              const found = filtered.find((c) => c.id === String(key));
              if (found) execute(found);
            }}
            renderEmptyState={() => (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                No matching commands.
              </div>
            )}
            className="max-h-80 overflow-y-auto p-1.5 outline-none"
          >
            {(item) => (
              <ListBoxItem
                id={item.id}
                textValue={item.label}
                isDisabled={item.disabled}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm text-popover-foreground outline-none transition-colors data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[focused]:bg-sidebar-accent data-[focused]:text-sidebar-accent-foreground"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="text-muted-foreground">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  {item.hint ?? item.group}
                </span>
              </ListBoxItem>
            )}
          </ListBox>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
