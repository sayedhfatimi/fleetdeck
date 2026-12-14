import type { ToastSink } from "@/lib/feedback";
import { runWithToast } from "@/lib/feedback";

export type SshServer = { id: string; name: string; ip: string };

export type ServerSshDeps = {
  /** The server's declared public keys (`servers.sshPublicKeys`). */
  publicKeys(id: string): Promise<string[]>;
  open(host: string, user: string, publicKeys: string[]): Promise<void>;
  command(host: string, user: string, publicKeys: string[]): Promise<string>;
  copy(text: string, what: string): Promise<boolean>;
  sink: ToastSink;
};

const USER = "root";

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Open SSH and Copy SSH command for a server: both offer only the server's
 * key sets' identities (`-i … -o IdentitiesOnly=yes`), and both fall back to
 * a bare `ssh root@ip` when no keys are known.
 */
export function createServerSsh(deps: ServerSshDeps) {
  const keysOf = async (id: string) => {
    try {
      return await deps.publicKeys(id);
    } catch {
      return [];
    }
  };
  return {
    async open(srv: SshServer): Promise<void> {
      await runWithToast(
        async () => deps.open(srv.ip, USER, await keysOf(srv.id)),
        { error: `Couldn't open a terminal for ${srv.name}` },
        deps.sink,
      );
    },
    async copy(srv: SshServer): Promise<boolean> {
      let command: string;
      try {
        command = await deps.command(srv.ip, USER, await keysOf(srv.id));
      } catch (err) {
        deps.sink.error(
          `Couldn't build the SSH command for ${srv.name}: ${reasonOf(err)}`,
        );
        return false;
      }
      return await deps.copy(command, "SSH command");
    },
  };
}
