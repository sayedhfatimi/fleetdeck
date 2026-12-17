import { describe, expect, it, vi } from "vitest";
import { canRefresh, refreshWithToast } from "./refresh";

function fakeSink() {
  return { success: vi.fn(), error: vi.fn() };
}

describe("refreshWithToast", () => {
  it("says a read was requested when convex-fleet took the refresh", async () => {
    const sink = fakeSink();
    const ok = await refreshWithToast(
      async () => ({ queued: true }),
      "web-1",
      sink,
    );
    expect(ok).toBe(true);
    expect(sink.success).toHaveBeenCalledWith(
      "Refresh of web-1 requested from the provider",
    );
    expect(sink.error).not.toHaveBeenCalled();
  });

  it("says why nothing was read", async () => {
    const sink = fakeSink();
    const ok = await refreshWithToast(
      async () => ({ queued: false, reason: "it is still being created" }),
      "web-1",
      sink,
    );
    expect(ok).toBe(false);
    expect(sink.error).toHaveBeenCalledWith(
      "Couldn't refresh web-1: it is still being created",
    );
    expect(sink.success).not.toHaveBeenCalled();
  });

  it("reports a failed call, a Tauri-style string rejection included", async () => {
    const sink = fakeSink();
    await refreshWithToast(
      async () => {
        throw new Error("NO_FLEET_ID");
      },
      "web-1",
      sink,
    );
    await refreshWithToast(() => Promise.reject("offline"), "ip-1", sink);
    expect(sink.error).toHaveBeenNthCalledWith(
      1,
      "Couldn't refresh web-1: NO_FLEET_ID",
    );
    expect(sink.error).toHaveBeenNthCalledWith(
      2,
      "Couldn't refresh ip-1: offline",
    );
  });
});

describe("canRefresh", () => {
  const row = (status: string, providerId?: string) =>
    ({ status, providerId, fleetId: "fd1" }) as Parameters<
      typeof canRefresh
    >[0];

  it("is offered where convex-fleet would read the row", () => {
    expect(canRefresh(row("created", "42"))).toBe(true);
    expect(canRefresh(row("booted", "42"))).toBe(true);
    expect(canRefresh(row("booted"))).toBe(true);
    expect(canRefresh(row("unknown"))).toBe(true);
  });

  it("is not offered where it would read nothing", () => {
    for (const status of [
      "requested",
      "creating",
      "deleting",
      "deleted",
      "failed",
    ]) {
      expect(canRefresh(row(status, "42"))).toBe(false);
    }
    expect(canRefresh(row("created"))).toBe(false);
  });
});
