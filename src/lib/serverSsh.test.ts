import { describe, expect, it, vi } from "vitest";
import { createServerSsh } from "./serverSsh";

const KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEd me@laptop";
const srv = { id: "row1", name: "web-1", ip: "1.2.3.4" };

function deps(keys: () => Promise<string[]> = async () => [KEY]) {
  return {
    publicKeys: vi.fn(keys),
    open: vi.fn(async () => {}),
    command: vi.fn(
      async (host: string, user: string, k: string[]) =>
        `ssh ${k.length ? "-i /k.pub -o IdentitiesOnly=yes " : ""}${user}@${host}`,
    ),
    copy: vi.fn(async () => true),
    sink: { success: vi.fn(), error: vi.fn() },
  };
}

describe("createServerSsh", () => {
  it("opens ssh with the server's public keys", async () => {
    const d = deps();
    await createServerSsh(d).open(srv);
    expect(d.publicKeys).toHaveBeenCalledWith("row1");
    expect(d.open).toHaveBeenCalledWith("1.2.3.4", "root", [KEY]);
  });

  it("copies the same command Open SSH runs", async () => {
    const d = deps();
    await createServerSsh(d).copy(srv);
    expect(d.command).toHaveBeenCalledWith("1.2.3.4", "root", [KEY]);
    expect(d.copy).toHaveBeenCalledWith(
      "ssh -i /k.pub -o IdentitiesOnly=yes root@1.2.3.4",
      "SSH command",
    );
  });

  it("falls back to no keys when the lookup fails", async () => {
    const d = deps(async () => {
      throw new Error("offline");
    });
    await createServerSsh(d).open(srv);
    expect(d.open).toHaveBeenCalledWith("1.2.3.4", "root", []);
  });

  it("reports a failure to open the terminal", async () => {
    const d = deps();
    d.open.mockRejectedValueOnce(new Error("no terminal"));
    await createServerSsh(d).open(srv);
    expect(d.sink.error).toHaveBeenCalledWith(
      "Couldn't open a terminal for web-1: no terminal",
    );
  });

  it("reports a failure to build the command", async () => {
    const d = deps();
    d.command.mockRejectedValueOnce(new Error("invalid public key"));
    const ok = await createServerSsh(d).copy(srv);
    expect(ok).toBe(false);
    expect(d.copy).not.toHaveBeenCalled();
    expect(d.sink.error).toHaveBeenCalledWith(
      "Couldn't build the SSH command for web-1: invalid public key",
    );
  });
});
