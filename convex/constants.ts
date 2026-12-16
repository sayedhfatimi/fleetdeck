import type { ProviderName } from "@sayedhfatimi/convex-fleet";
import { v } from "convex/values";

/**
 * Colour themes the user can pick (Settings → Appearance). The one list both
 * the Convex validator and the frontend registry (`src/lib/colorThemes.ts`)
 * are built from. "valeon" is the default and means the stylesheet as is.
 */
export const COLOR_THEME_IDS = [
  "valeon",
  "dracula",
  "nord",
  "gruvbox",
  "one-dark-pro",
  "github",
  "solarized",
  "ayu",
  "catppuccin",
  "everforest",
] as const;

export const vColorThemeId = v.union(
  ...COLOR_THEME_IDS.map((id) => v.literal(id)),
);

export const MVP_PROVIDERS: readonly {
  id: ProviderName;
  provider: ProviderName;
  label: string;
  defaultCurrency: string;
  credentialShape: "token" | "keys" | "serviceAccount";
  docsHint: string;
}[] = [
  {
    id: "hetzner",
    provider: "hetzner",
    label: "Hetzner Cloud",
    defaultCurrency: "EUR",
    credentialShape: "token",
    docsHint: "Project API token with Read & Write permissions",
  },
  {
    id: "aws",
    provider: "aws",
    label: "Amazon Web Services (EC2)",
    defaultCurrency: "USD",
    credentialShape: "keys",
    docsHint:
      "IAM Access Key + Secret Key scoped to EC2, Pricing, and Service Quotas",
  },
  {
    id: "gcp",
    provider: "gcp",
    label: "Google Compute Engine",
    defaultCurrency: "USD",
    credentialShape: "serviceAccount",
    docsHint:
      "Service Account JSON key with Compute Admin & Billing Pricing access",
  },
  {
    id: "vultr",
    provider: "vultr",
    label: "Vultr",
    defaultCurrency: "USD",
    credentialShape: "token",
    docsHint:
      "Personal API key with instance, firewall, SSH key, and snapshot scopes",
  },
  {
    id: "linode",
    provider: "linode",
    label: "Linode (Akamai)",
    defaultCurrency: "USD",
    credentialShape: "token",
    docsHint:
      "Personal Access Token with Linodes, Firewalls, Images, and IPs Read/Write",
  },
  {
    id: "digitalocean",
    provider: "digitalocean",
    label: "DigitalOcean",
    defaultCurrency: "USD",
    credentialShape: "token",
    docsHint:
      "Personal Access Token with Droplet, Reserved IP, Firewall, and Image scopes",
  },
] as const;

export const DEFAULT_FX_RATES: Record<string, number> = {
  USD: 1,
  EUR: 1.08,
  GBP: 1.27,
  CAD: 0.72,
  AUD: 0.65,
  JPY: 0.0065,
};

export const DEFAULT_BOOT_TEMPLATES = [
  {
    name: "Minimal Ubuntu / Debian",
    description:
      "Lightweight cloud-init that updates packages and installs curl & jq.",
    isDefault: true,
    script: `#cloud-config
package_update: true
packages:
  - curl
  - jq
  - htop
`,
  },
  {
    name: "Docker Host",
    description:
      "Installs Docker Engine and Compose plugin ready for containers.",
    isDefault: false,
    script: `#cloud-config
package_update: true
packages:
  - ca-certificates
  - curl
runcmd:
  - curl -fsSL https://get.docker.com | sh
`,
  },
  {
    name: "Developer Sandbox",
    description: "Installs git, build-essential, tmux, ripgrep, and Bun.",
    isDefault: false,
    script: `#cloud-config
package_update: true
packages:
  - git
  - build-essential
  - tmux
  - ripgrep
  - unzip
runcmd:
  - curl -fsSL https://bun.sh/install | bash
`,
  },
] as const;
