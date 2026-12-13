import { describe, expect, it, vi } from "vitest";
import { createClipboard } from "./clipboard";

function sink() {
  return { success: vi.fn(), error: vi.fn() };
}

describe("clipboard", () => {
  it("copyText confirms what was copied", async () => {
    const s = sink();
    const c = createClipboard(
      { write: async () => {}, read: async () => "" },
      s,
    );
    expect(await c.copyText("1.2.3.4", "IP address")).toBe(true);
    expect(s.success).toHaveBeenCalledWith("Copied IP address");
    expect(s.error).not.toHaveBeenCalled();
  });

  it("copyText reports a failed write", async () => {
    const s = sink();
    const c = createClipboard(
      {
        write: async () => {
          throw new Error("no data-control");
        },
        read: async () => "",
      },
      s,
    );
    expect(await c.copyText("1.2.3.4", "IP address")).toBe(false);
    expect(s.error).toHaveBeenCalledWith(
      "Couldn't copy IP address: no data-control",
    );
    expect(s.success).not.toHaveBeenCalled();
  });

  it("readText returns null and reports a failed read", async () => {
    const s = sink();
    const c = createClipboard(
      {
        write: async () => {},
        read: async () => {
          throw new Error("denied");
        },
      },
      s,
    );
    expect(await c.readText()).toBeNull();
    expect(s.error.mock.calls[0][0]).toMatch(/^Couldn't paste/);
  });

  it("readText returns the clipboard text", async () => {
    const c = createClipboard(
      { write: async () => {}, read: async () => "hello" },
      sink(),
    );
    expect(await c.readText()).toBe("hello");
  });
});
