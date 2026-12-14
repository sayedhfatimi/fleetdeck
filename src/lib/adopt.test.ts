import { describe, expect, it } from "vitest";
import {
  ADOPT_KIND_LABELS,
  buildAdoptArgs,
  INSTANCE_ADOPT_KINDS,
  RESOURCE_ADOPT_KINDS,
} from "./adopt";

describe("adopt kinds", () => {
  it("Instances adopts servers only", () => {
    expect(INSTANCE_ADOPT_KINDS).toEqual(["server"]);
  });

  it("Infrastructure adopts the four non-compute kinds", () => {
    expect(RESOURCE_ADOPT_KINDS).toEqual([
      "reservedIp",
      "firewall",
      "sshKey",
      "image",
    ]);
  });

  it("the two dialogs together cover every kind, once", () => {
    const all = [...INSTANCE_ADOPT_KINDS, ...RESOURCE_ADOPT_KINDS];
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual(Object.keys(ADOPT_KIND_LABELS).sort());
  });
});

describe("buildAdoptArgs", () => {
  it("splits ids on commas, spaces and newlines and trims the rest", () => {
    expect(
      buildAdoptArgs({
        account: "hetzner",
        kind: "server",
        ids: " 1, 2\n3  ",
        namePrefix: "  web- ",
        labelKey: " env ",
        labelValue: " prod ",
        tenant: " ops ",
      }),
    ).toEqual({
      account: "hetzner",
      kind: "server",
      ids: ["1", "2", "3"],
      namePrefix: "web-",
      labelKey: "env",
      labelValue: "prod",
      tenant: "ops",
    });
  });

  it("leaves blank criteria out", () => {
    expect(
      buildAdoptArgs({
        account: "aws",
        kind: "image",
        ids: " ",
        namePrefix: "",
        labelKey: "",
        labelValue: "",
        tenant: "",
      }),
    ).toEqual({ account: "aws", kind: "image" });
  });
});
