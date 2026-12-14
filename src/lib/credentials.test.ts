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
  function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  }

  it("drops focus events while a read is in flight", async () => {
    const pending = deferred();
    const refresh = vi.fn(() => pending.promise);
    const onFocus = createFocusRefresher(refresh, 5_000, () => 0);
    onFocus();
    onFocus();
    onFocus();
    expect(refresh).toHaveBeenCalledTimes(1);
    pending.resolve();
    await pending.promise;
  });

  it("counts the interval from when the read finished", async () => {
    let now = 0;
    const pending = deferred();
    const refresh = vi.fn(() => pending.promise);
    const onFocus = createFocusRefresher(refresh, 5_000, () => now);
    onFocus();
    now = 10_000; // a slow read (an OS prompt) finishes at 10 s
    pending.resolve();
    await new Promise((r) => setTimeout(r, 0));
    refresh.mockImplementation(async () => {});
    now = 14_999;
    onFocus();
    expect(refresh).toHaveBeenCalledTimes(1);
    now = 15_000;
    onFocus();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("tries again after a failed read", async () => {
    let now = 0;
    const refresh = vi.fn(async () => {
      throw new Error("denied");
    });
    const onFocus = createFocusRefresher(refresh, 5_000, () => now);
    onFocus();
    await new Promise((r) => setTimeout(r, 0));
    now = 5_000;
    onFocus();
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
