import { describe, expect, it, vi } from "vitest";
import {
  createFocusRefresher,
  removeCredential,
  storeCredential,
} from "./credentials";

describe("storeCredential", () => {
  it("stores, records and re-reads the keyring status", async () => {
    const calls: string[] = [];
    const deps = {
      set: vi.fn(async () => {
        calls.push("set");
        return { account: "aws", configured: true, fingerprint: "fp" };
      }),
      updateConfig: vi.fn(async () => {
        calls.push("update");
      }),
      refresh: vi.fn(async () => {
        calls.push("refresh");
      }),
    };
    await storeCredential(deps, "aws", { token: "t" });
    expect(calls).toEqual(["set", "update", "refresh"]);
    expect(deps.updateConfig).toHaveBeenCalledWith({
      accountId: "aws",
      enabled: true,
      fingerprint: "fp",
    });
  });

  it("re-reads the status even when recording it fails", async () => {
    const refresh = vi.fn(async () => {});
    await expect(
      storeCredential(
        {
          set: async () => ({
            account: "aws",
            configured: true,
            fingerprint: null,
          }),
          updateConfig: async () => {
            throw new Error("convex down");
          },
          refresh,
        },
        "aws",
        { token: "t" },
      ),
    ).rejects.toThrow("convex down");
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("removeCredential", () => {
  it("re-reads the status even when recording the removal fails", async () => {
    const refresh = vi.fn(async () => {});
    await expect(
      removeCredential(
        {
          remove: async () => {},
          updateConfig: async () => {
            throw new Error("convex down");
          },
          refresh,
        },
        "aws",
      ),
    ).rejects.toThrow("convex down");
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("createFocusRefresher", () => {
  it("re-reads on focus at most once per interval", () => {
    let now = 0;
    const refresh = vi.fn(async () => {});
    const onFocus = createFocusRefresher(refresh, 5_000, () => now);
    onFocus();
    onFocus();
    now = 4_999;
    onFocus();
    expect(refresh).toHaveBeenCalledTimes(1);
    now = 5_000;
    onFocus();
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
