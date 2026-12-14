import { describe, expect, it } from "vitest";
import {
  accountsState,
  configuredAccounts,
  configuredProvidersLabel,
  matrixRows,
  onlyConfigured,
  providersOf,
} from "./accounts";

const status = (account: string, configured: boolean) => ({
  account,
  configured,
  fingerprint: null,
});

const statuses = [
  status("hetzner", false),
  status("aws", true),
  status("gcp", false),
  status("vultr", false),
  status("linode", false),
  status("digitalocean", true),
];

describe("configuredAccounts", () => {
  it("is undefined while credential status is loading", () => {
    expect(configuredAccounts(undefined, false)).toBeUndefined();
  });

  it("lists only accounts with credentials, in provider order", () => {
    expect(configuredAccounts(statuses, false)).toEqual([
      { id: "aws", label: "AWS (EC2)" },
      { id: "digitalocean", label: "DigitalOcean" },
    ]);
  });

  it("counts the sandbox as configured in Sandbox Mode, first", () => {
    expect(configuredAccounts(statuses, true)?.map((a) => a.id)).toEqual([
      "sandbox",
      "aws",
      "digitalocean",
    ]);
  });

  it("is empty with no credentials outside Sandbox Mode", () => {
    expect(
      configuredAccounts(
        statuses.map((s) => ({ ...s, configured: false })),
        false,
      ),
    ).toEqual([]);
  });

  it("ignores accounts FleetDeck doesn't know", () => {
    expect(configuredAccounts([status("mystery", true)], false)).toEqual([]);
  });
});

describe("onlyConfigured", () => {
  it("keeps rows whose account is configured", () => {
    const rows = [{ account: "aws" }, { account: "hetzner" }];
    expect(onlyConfigured(rows, [{ id: "aws", label: "AWS" }])).toEqual([
      { account: "aws" },
    ]);
  });
});

describe("providersOf", () => {
  it("maps accounts to their providers, the sandbox to Hetzner", () => {
    expect(
      providersOf([
        { id: "sandbox", label: "" },
        { id: "aws", label: "" },
      ]),
    ).toEqual(new Set(["hetzner", "aws"]));
  });
});

describe("configuredProvidersLabel", () => {
  it("says how many are configured", () => {
    expect(configuredProvidersLabel(0)).toBe("0 configured");
    expect(configuredProvidersLabel(2)).toBe("2 configured");
  });
});

describe("accountsState", () => {
  it("tells loading from none from some", () => {
    expect(accountsState(undefined)).toBe("loading");
    expect(accountsState([])).toBe("none");
    expect(accountsState([{ id: "aws", label: "AWS" }])).toBe("ready");
  });
});

describe("matrixRows", () => {
  const rows = [
    { provider: "hetzner", label: "Hetzner Cloud" },
    { provider: "aws", label: "Amazon Web Services (EC2)" },
    { provider: "gcp", label: "Google Compute Engine" },
  ];
  const acct = (id: string) => ({ id, label: id });

  it("keeps configured providers' rows", () => {
    expect(matrixRows(rows, [acct("aws")])).toEqual([rows[1]]);
  });

  it("labels the Hetzner row as the sandbox when only the sandbox uses it", () => {
    expect(matrixRows(rows, [acct("sandbox"), acct("aws")])).toEqual([
      { provider: "hetzner", label: "Sandbox (simulates Hetzner)" },
      rows[1],
    ]);
  });

  it("keeps Hetzner's own label when Hetzner itself is configured", () => {
    expect(matrixRows(rows, [acct("sandbox"), acct("hetzner")])).toEqual([
      rows[0],
    ]);
  });
});
