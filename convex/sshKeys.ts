/**
 * Which declared SSH public keys a server was likely launched with.
 *
 * convex-fleet records a server's key set names on its row but does not return
 * them from `get`/`list`, so the key sets are read from the server's account
 * instead: a key set used by a create on an account leaves `sshKey` rows there
 * (`group` is the key set's name). Where the provider inlines keys at create
 * (no rows), every declared key is a candidate. Adopted servers get none.
 */
export type SshKeyRow = { account: string; group?: string; status: string };
export type KeySetDecl = { name: string; publicKeys: string[] };

const DEAD = new Set(["deleted", "failed"]);

/** The key's type and body, without its comment: two lines naming the same key compare equal. */
function keyIdentity(line: string): string {
  const [type, body] = line.trim().split(/\s+/);
  return `${type ?? ""} ${body ?? ""}`;
}

export function sshPublicKeysFor(
  server: { account: string; adopted?: boolean },
  opts: { inline: boolean; keySets: KeySetDecl[]; keyRows: SshKeyRow[] },
): string[] {
  // An adopted server was made outside FleetDeck, so no key set of ours is
  // known to be on it: offer none, and ssh behaves as it would by hand.
  if (server.adopted) return [];
  let sets: KeySetDecl[];
  if (opts.inline) {
    sets = opts.keySets;
  } else {
    const names = new Set(
      opts.keyRows
        .filter(
          (r) =>
            r.account === server.account &&
            r.group !== undefined &&
            !DEAD.has(r.status),
        )
        .map((r) => r.group as string),
    );
    sets = opts.keySets.filter((k) => names.has(k.name));
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const set of sets) {
    for (const raw of set.publicKeys) {
      const key = raw.trim();
      if (!key) continue;
      const id = keyIdentity(key);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(key);
    }
  }
  return out;
}
