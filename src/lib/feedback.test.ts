import { describe, expect, it, vi } from "vitest";
import { runWithToast } from "./feedback";

function fakeSink() {
  return { success: vi.fn(), error: vi.fn() };
}

describe("runWithToast", () => {
  it("shows the success message and returns the result", async () => {
    const sink = fakeSink();
    const result = await runWithToast(
      async () => 42,
      { success: "Rebooting test", error: "Couldn't reboot test" },
      sink,
    );
    expect(result).toBe(42);
    expect(sink.success).toHaveBeenCalledTimes(1);
    expect(sink.success).toHaveBeenCalledWith("Rebooting test");
    expect(sink.error).not.toHaveBeenCalled();
  });

  it("shows the error with its reason and returns undefined", async () => {
    const sink = fakeSink();
    const result = await runWithToast(
      async () => {
        throw new Error("rate limited");
      },
      { success: "Rebooting test", error: "Couldn't reboot test" },
      sink,
    );
    expect(result).toBeUndefined();
    expect(sink.error).toHaveBeenCalledWith(
      "Couldn't reboot test: rate limited",
    );
    expect(sink.success).not.toHaveBeenCalled();
  });

  it("stays quiet on success without a success message", async () => {
    const sink = fakeSink();
    await runWithToast(async () => 1, { error: "x" }, sink);
    expect(sink.success).not.toHaveBeenCalled();
    expect(sink.error).not.toHaveBeenCalled();
  });
});

describe("errorText", () => {
  it("reads Errors, and strings as Tauri's invoke rejects with", async () => {
    const { errorText } = await import("./feedback");
    expect(errorText(new Error("boom"))).toBe("boom");
    expect(errorText("credential too large to store")).toBe(
      "credential too large to store",
    );
    expect(errorText({ code: 1 })).toBe("[object Object]");
    expect(errorText(new Error(""))).toBe("Unknown error");
  });
});
