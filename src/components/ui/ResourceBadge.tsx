import type { ResourceStatus } from "@sayedhfatimi/convex-fleet";
import { cn } from "@/lib/cn";
import { Badge } from "./Badge";

/**
 * Maps every convex-fleet lifecycle status to FleetDeck's 4 CVD-tested status tokens
 * (`--status-running`, `--status-pending`, `--status-stopped`, `--status-error`),
 * always rendered as a coloured dot beside the status word in `--foreground`.
 */
const STATUS_META: Record<ResourceStatus, { label: string; dotClass: string }> =
  {
    requested: { label: "Requested", dotClass: "bg-status-pending" },
    creating: { label: "Provisioning", dotClass: "bg-status-pending" },
    unknown: { label: "Reconciling", dotClass: "bg-status-pending" },
    created: { label: "Running", dotClass: "bg-status-running" },
    booted: { label: "Booted", dotClass: "bg-status-running" },
    deleting: { label: "Deleting", dotClass: "bg-status-pending" },
    deleted: { label: "Destroyed", dotClass: "bg-status-stopped" },
    failed: { label: "Failed", dotClass: "bg-status-error" },
  };

const PROVIDER_LABELS: Record<string, string> = {
  hetzner: "Hetzner",
  aws: "AWS",
  gcp: "GCP",
  vultr: "Vultr",
  linode: "Linode",
  digitalocean: "DigitalOcean",
};

export function StatusBadge({ status }: { status: ResourceStatus }) {
  const meta = STATUS_META[status] ?? {
    label: status,
    dotClass: "bg-status-stopped",
  };
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-2.5 py-0.5 text-xs font-medium text-foreground ring-1 ring-inset ring-border">
      <span
        aria-hidden="true"
        className={cn("size-2 shrink-0 rounded-full", meta.dotClass)}
      />
      <span>{meta.label}</span>
    </span>
  );
}

export function ProviderBadge({ provider }: { provider: string }) {
  return (
    <Badge tone="neutral" className="font-medium">
      {PROVIDER_LABELS[provider] ?? provider}
    </Badge>
  );
}
