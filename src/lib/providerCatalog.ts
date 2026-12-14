import { MVP_PROVIDERS } from "@convex/constants";
import type {
  CatalogLocationInfo,
  CatalogTypeInfo,
} from "@sayedhfatimi/convex-fleet";

export type FriendlyOption = {
  code: string;
  label: string;
  country?: string;
};

export const SHORT_PROVIDER_LABELS: Record<string, string> = {
  sandbox: "Sandbox (Simulated)",
  hetzner: "Hetzner Cloud",
  aws: "AWS (EC2)",
  gcp: "Google Cloud",
  vultr: "Vultr",
  linode: "Linode (Akamai)",
  digitalocean: "DigitalOcean",
};

export function getShortProviderLabel(id: string): string {
  return SHORT_PROVIDER_LABELS[id] ?? id;
}

export type FriendlyServerType = {
  code: string;
  label: string;
  specs: string;
};

/**
 * Curated human-friendly locations for all 6 convex-fleet providers (+ sandbox).
 * When live catalog data is synced from convex-fleet, live codes are merged and
 * enriched with these display-friendly names so users never have to guess codes
 * like `fsn1`, `nbg1`, `ewr`, or `nyc3`.
 */
export const PROVIDER_LOCATIONS: Record<string, readonly FriendlyOption[]> = {
  hetzner: [
    { code: "fsn1", label: "Falkenstein, Germany", country: "DE" },
    { code: "nbg1", label: "Nuremberg, Germany", country: "DE" },
    { code: "hel1", label: "Helsinki, Finland", country: "FI" },
    { code: "ash", label: "Ashburn, US East", country: "US" },
    { code: "hil", label: "Hillsboro, US West", country: "US" },
    { code: "sin", label: "Singapore", country: "SG" },
  ],
  sandbox: [
    { code: "fsn1", label: "Falkenstein, Germany", country: "DE" },
    { code: "nbg1", label: "Nuremberg, Germany", country: "DE" },
    { code: "hel1", label: "Helsinki, Finland", country: "FI" },
    { code: "ash", label: "Ashburn, US East", country: "US" },
  ],
  aws: [
    { code: "us-east-1", label: "US East — N. Virginia", country: "US" },
    { code: "us-east-2", label: "US East — Ohio", country: "US" },
    { code: "us-west-2", label: "US West — Oregon", country: "US" },
    { code: "eu-central-1", label: "Europe — Frankfurt", country: "DE" },
    { code: "eu-west-1", label: "Europe — Ireland", country: "IE" },
    { code: "eu-west-2", label: "Europe — London", country: "GB" },
    { code: "eu-north-1", label: "Europe — Stockholm", country: "SE" },
    {
      code: "ap-southeast-1",
      label: "Asia Pacific — Singapore",
      country: "SG",
    },
    { code: "ap-northeast-1", label: "Asia Pacific — Tokyo", country: "JP" },
  ],
  gcp: [
    { code: "us-central1-a", label: "Iowa, US Central", country: "US" },
    { code: "us-east1-b", label: "South Carolina, US East", country: "US" },
    { code: "us-west1-a", label: "Oregon, US West", country: "US" },
    { code: "europe-west1-b", label: "Belgium, Europe West", country: "BE" },
    { code: "europe-west2-a", label: "London, UK", country: "GB" },
    { code: "europe-west3-a", label: "Frankfurt, Germany", country: "DE" },
    {
      code: "europe-west4-a",
      label: "Netherlands, Europe West",
      country: "NL",
    },
    { code: "asia-southeast1-a", label: "Singapore", country: "SG" },
  ],
  vultr: [
    { code: "ewr", label: "New Jersey, US East", country: "US" },
    { code: "ord", label: "Chicago, US Central", country: "US" },
    { code: "lax", label: "Los Angeles, US West", country: "US" },
    { code: "lhr", label: "London, UK", country: "GB" },
    { code: "fra", label: "Frankfurt, Germany", country: "DE" },
    { code: "ams", label: "Amsterdam, Netherlands", country: "NL" },
    { code: "sgp", label: "Singapore", country: "SG" },
    { code: "nrt", label: "Tokyo, Japan", country: "JP" },
  ],
  linode: [
    { code: "us-east", label: "Newark, US East", country: "US" },
    { code: "us-central", label: "Dallas, US Central", country: "US" },
    { code: "us-west", label: "Fremont, US West", country: "US" },
    { code: "eu-central", label: "Frankfurt, Germany", country: "DE" },
    { code: "eu-west", label: "London, UK", country: "GB" },
    { code: "nl-ams", label: "Amsterdam, Netherlands", country: "NL" },
    { code: "ap-south", label: "Singapore", country: "SG" },
    { code: "ap-northeast", label: "Tokyo, Japan", country: "JP" },
  ],
  digitalocean: [
    { code: "nyc3", label: "New York 3, US East", country: "US" },
    { code: "sfo3", label: "San Francisco 3, US West", country: "US" },
    { code: "lon1", label: "London 1, UK", country: "GB" },
    { code: "fra1", label: "Frankfurt 1, Germany", country: "DE" },
    { code: "ams3", label: "Amsterdam 3, Netherlands", country: "NL" },
    { code: "sgp1", label: "Singapore 1", country: "SG" },
    { code: "blr1", label: "Bangalore 1, India", country: "IN" },
    { code: "syd1", label: "Sydney 1, Australia", country: "AU" },
  ],
};

/**
 * Curated popular instance sizes per provider used as friendly defaults
 * before catalog sync completes (live synced catalog types always take priority).
 */
export const PROVIDER_SERVER_TYPES: Record<
  string,
  readonly FriendlyServerType[]
> = {
  hetzner: [
    { code: "cx22", label: "CX22", specs: "2 vCPU · 4 GB RAM · 40 GB SSD" },
    { code: "cpx11", label: "CPX11", specs: "2 vCPU · 2 GB RAM · 40 GB SSD" },
    { code: "cpx21", label: "CPX21", specs: "3 vCPU · 4 GB RAM · 80 GB SSD" },
    { code: "cx32", label: "CX32", specs: "4 vCPU · 8 GB RAM · 80 GB SSD" },
    {
      code: "cax11",
      label: "CAX11 (ARM)",
      specs: "2 vCPU · 4 GB RAM · 40 GB SSD",
    },
    {
      code: "cax21",
      label: "CAX21 (ARM)",
      specs: "4 vCPU · 8 GB RAM · 80 GB SSD",
    },
    { code: "cx42", label: "CX42", specs: "8 vCPU · 16 GB RAM · 160 GB SSD" },
  ],
  sandbox: [
    { code: "cx22", label: "CX22", specs: "2 vCPU · 4 GB RAM · 40 GB SSD" },
    { code: "cpx11", label: "CPX11", specs: "2 vCPU · 2 GB RAM · 40 GB SSD" },
    { code: "cx32", label: "CX32", specs: "4 vCPU · 8 GB RAM · 80 GB SSD" },
    {
      code: "cax11",
      label: "CAX11 (ARM)",
      specs: "2 vCPU · 4 GB RAM · 40 GB SSD",
    },
    { code: "cx42", label: "CX42", specs: "8 vCPU · 16 GB RAM · 160 GB SSD" },
  ],
  aws: [
    { code: "t3.micro", label: "t3.micro", specs: "2 vCPU · 1 GB RAM" },
    { code: "t3.small", label: "t3.small", specs: "2 vCPU · 2 GB RAM" },
    { code: "t3.medium", label: "t3.medium", specs: "2 vCPU · 4 GB RAM" },
    { code: "t3.large", label: "t3.large", specs: "2 vCPU · 8 GB RAM" },
    { code: "t4g.small", label: "t4g.small (ARM)", specs: "2 vCPU · 2 GB RAM" },
    { code: "c7i.large", label: "c7i.large", specs: "2 vCPU · 4 GB RAM" },
  ],
  gcp: [
    {
      code: "e2-micro",
      label: "e2-micro",
      specs: "2 vCPU (shared) · 1 GB RAM",
    },
    {
      code: "e2-small",
      label: "e2-small",
      specs: "2 vCPU (shared) · 2 GB RAM",
    },
    { code: "e2-medium", label: "e2-medium", specs: "2 vCPU · 4 GB RAM" },
    {
      code: "e2-standard-2",
      label: "e2-standard-2",
      specs: "2 vCPU · 8 GB RAM",
    },
    {
      code: "n2-standard-2",
      label: "n2-standard-2",
      specs: "2 vCPU · 8 GB RAM",
    },
  ],
  vultr: [
    {
      code: "vc2-1c-1gb",
      label: "Cloud Compute 1 GB",
      specs: "1 vCPU · 1 GB RAM",
    },
    {
      code: "vc2-1c-2gb",
      label: "Cloud Compute 2 GB",
      specs: "1 vCPU · 2 GB RAM",
    },
    {
      code: "vc2-2c-4gb",
      label: "Cloud Compute 4 GB",
      specs: "2 vCPU · 4 GB RAM",
    },
    {
      code: "vc2-4c-8gb",
      label: "Cloud Compute 8 GB",
      specs: "4 vCPU · 8 GB RAM",
    },
  ],
  linode: [
    { code: "g6-nanode-1", label: "Nanode 1 GB", specs: "1 vCPU · 1 GB RAM" },
    { code: "g6-standard-1", label: "Linode 2 GB", specs: "1 vCPU · 2 GB RAM" },
    { code: "g6-standard-2", label: "Linode 4 GB", specs: "2 vCPU · 4 GB RAM" },
    { code: "g6-standard-4", label: "Linode 8 GB", specs: "4 vCPU · 8 GB RAM" },
  ],
  digitalocean: [
    { code: "s-1vcpu-1gb", label: "Basic 1 GB", specs: "1 vCPU · 1 GB RAM" },
    { code: "s-1vcpu-2gb", label: "Basic 2 GB", specs: "1 vCPU · 2 GB RAM" },
    { code: "s-2vcpu-4gb", label: "Basic 4 GB", specs: "2 vCPU · 4 GB RAM" },
    { code: "s-4vcpu-8gb", label: "Basic 8 GB", specs: "4 vCPU · 8 GB RAM" },
  ],
};

export const BASE_OS_IMAGES: readonly FriendlyOption[] = [
  { code: "ubuntu-24.04", label: "Ubuntu 24.04 LTS" },
  { code: "ubuntu-22.04", label: "Ubuntu 22.04 LTS" },
  { code: "debian-12", label: "Debian 12 (Bookworm)" },
  { code: "rocky-9", label: "Rocky Linux 9" },
  { code: "fedora-41", label: "Fedora 41" },
  { code: "alpine-3.20", label: "Alpine Linux 3.20" },
];

export function formatLocationName(
  accountOrProvider: string,
  code: string | undefined,
): string {
  if (!code) return "—";
  const list = PROVIDER_LOCATIONS[accountOrProvider];
  const exact = list?.find((l) => l.code === code);
  if (exact) return exact.label;
  // Fall back across all providers if code is known elsewhere
  for (const entries of Object.values(PROVIDER_LOCATIONS)) {
    const match = entries.find((l) => l.code === code);
    if (match) return match.label;
  }
  return code;
}

export function formatServerTypeName(
  accountOrProvider: string,
  code: string,
): string {
  const list = PROVIDER_SERVER_TYPES[accountOrProvider];
  const exact = list?.find((t) => t.code === code);
  return exact ? `${exact.label} (${exact.specs})` : code;
}

export function formatImageName(code: string | undefined): string {
  if (!code) return "Ubuntu 24.04 LTS";
  const found = BASE_OS_IMAGES.find((img) => img.code === code);
  return found ? found.label : code;
}

export function getLocationOptions(
  accountOrProvider: string,
  syncedLocations?: readonly CatalogLocationInfo[],
): { value: string; label: string }[] {
  const curated = PROVIDER_LOCATIONS[accountOrProvider] ?? [];
  const curatedByCode = new Map(curated.map((c) => [c.code, c]));

  if (syncedLocations && syncedLocations.length > 0) {
    return syncedLocations.map((loc) => {
      const friendly = curatedByCode.get(loc.code);
      const display =
        friendly?.label ??
        (loc.city && loc.country
          ? `${loc.city}, ${loc.country}`
          : loc.city || loc.code);
      return { value: loc.code, label: display };
    });
  }

  return curated.map((c) => ({ value: c.code, label: c.label }));
}

export function getServerTypeOptions(
  accountOrProvider: string,
  syncedTypes?: readonly CatalogTypeInfo[],
  selectedLocation?: string,
): { value: string; label: string; triggerLabel: string }[] {
  if (syncedTypes && syncedTypes.length > 0) {
    return syncedTypes.map((t) => {
      const memGb = Math.round(t.memoryMb / 1024);
      const locPrice = selectedLocation
        ? t.locations.find((l) => l.code === selectedLocation)
        : t.locations[0];
      const priceSuffix =
        locPrice?.hourly && t.currency
          ? ` — ${t.currency} ${Number(locPrice.hourly).toFixed(4)}/hr`
          : "";
      return {
        value: t.type,
        triggerLabel: `${t.type.toUpperCase()} · ${t.cpus} vCPU · ${memGb} GB`,
        label: `${t.type.toUpperCase()} · ${t.cpus} vCPU · ${memGb} GB RAM${priceSuffix}`,
      };
    });
  }

  const curated = PROVIDER_SERVER_TYPES[accountOrProvider] ?? [];
  return curated.map((t) => {
    const shortSpecs = t.specs
      .replace(" RAM", "")
      .replace(/ · \d+ GB SSD/, "")
      .replace(" (shared)", "");
    return {
      value: t.code,
      triggerLabel: `${t.label} · ${shortSpecs}`,
      label: `${t.label} · ${t.specs}`,
    };
  });
}

export function getDefaultLocation(accountOrProvider: string): string {
  return PROVIDER_LOCATIONS[accountOrProvider]?.[0]?.code ?? "fsn1";
}

export function getDefaultServerType(accountOrProvider: string): string {
  return PROVIDER_SERVER_TYPES[accountOrProvider]?.[0]?.code ?? "cx22";
}

export type AccountOption = { id: string; label: string };

/** The provider accounts a picker offers: the sandbox (in Sandbox Mode), then each provider. */
export function selectableAccounts(sandboxMode: boolean): AccountOption[] {
  return [
    ...(sandboxMode
      ? [{ id: "sandbox", label: getShortProviderLabel("sandbox") }]
      : []),
    ...MVP_PROVIDERS.map((p) => ({
      id: p.id,
      label: getShortProviderLabel(p.id),
    })),
  ];
}
