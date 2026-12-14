export type AdoptKind =
  | "server"
  | "reservedIp"
  | "firewall"
  | "sshKey"
  | "image";

export const ADOPT_KIND_LABELS: Record<AdoptKind, string> = {
  server: "Server",
  reservedIp: "Reserved IP",
  firewall: "Firewall",
  sshKey: "SSH Key",
  image: "Image",
};

/** Adopted from the Instances page: compute only. */
export const INSTANCE_ADOPT_KINDS: readonly AdoptKind[] = ["server"];

/** Adopted from the Infrastructure page: everything that isn't compute. */
export const RESOURCE_ADOPT_KINDS: readonly AdoptKind[] = [
  "reservedIp",
  "firewall",
  "sshKey",
  "image",
];

export type AdoptForm = {
  account: string;
  kind: AdoptKind;
  ids: string;
  namePrefix: string;
  labelKey: string;
  labelValue: string;
  tenant: string;
};

export type AdoptArgs = {
  account: string;
  kind: AdoptKind;
  ids?: string[];
  namePrefix?: string;
  labelKey?: string;
  labelValue?: string;
  tenant?: string;
};

/** The `adopt.startAdopt` arguments for a filled-in adopt form. */
export function buildAdoptArgs(form: AdoptForm): AdoptArgs {
  const ids = form.ids
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const text = (s: string) => s.trim() || undefined;
  const out: AdoptArgs = { account: form.account, kind: form.kind };
  if (ids.length) out.ids = ids;
  const namePrefix = text(form.namePrefix);
  if (namePrefix) out.namePrefix = namePrefix;
  const labelKey = text(form.labelKey);
  if (labelKey) out.labelKey = labelKey;
  const labelValue = text(form.labelValue);
  if (labelValue) out.labelValue = labelValue;
  const tenant = text(form.tenant);
  if (tenant) out.tenant = tenant;
  return out;
}
