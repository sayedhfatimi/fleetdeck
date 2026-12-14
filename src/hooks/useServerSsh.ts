import { api } from "@convex/_generated/api";
import { useConvex } from "convex/react";
import { useMemo } from "react";
import { toast } from "@/components/ui/Toast";
import { copyText } from "@/lib/clipboard";
import { createServerSsh } from "@/lib/serverSsh";
import { openSshTerminal, sshCommand } from "@/lib/tauri";

/** Open SSH and Copy SSH command, using the server's key sets' identities. */
export function useServerSsh() {
  const convex = useConvex();
  return useMemo(
    () =>
      createServerSsh({
        publicKeys: (id) => convex.query(api.servers.sshPublicKeys, { id }),
        open: openSshTerminal,
        command: sshCommand,
        copy: copyText,
        sink: toast,
      }),
    [convex],
  );
}
