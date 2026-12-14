import { describe, expect, it } from "vitest";
import { canCreateReservedIp } from "./reservedIp";

describe("canCreateReservedIp", () => {
  it("waits for an account and a location", () => {
    expect(canCreateReservedIp({ account: "", location: "" })).toBe(false);
    expect(canCreateReservedIp({ account: "hetzner", location: " " })).toBe(
      false,
    );
    expect(canCreateReservedIp({ account: "hetzner", location: "fsn1" })).toBe(
      true,
    );
  });
});
