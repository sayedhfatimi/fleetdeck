/**
 * Which declared SSH public keys a server was launched with.
 *
 * convex-fleet (0.5.0+) returns the key set names a server's create named as
 * `keySetNames`, rows made before 0.5.0 included: those sets' keys are
 * offered, exactly (a name FleetDeck no longer declares has no keys to
 * offer). A server with no `keySetNames` was launched with no key sets, and
 * an adopted server was made outside FleetDeck: both get none, so ssh
 * behaves as it would by hand.
 */
export type KeySetDecl = { name: string; publicKeys: string[] };

/** The key's type and body, without its comment: two lines naming the same key compare equal. */
function keyIdentity(line: string): string {
  const [type, body] = line.trim().split(/\s+/);
  return `${type ?? ""} ${body ?? ""}`;
}

export function sshPublicKeysFor(
  server: { adopted?: boolean; keySetNames?: string[] },
  keySets: KeySetDecl[],
): string[] {
  if (server.adopted || !server.keySetNames) return [];
  const byName = new Map(keySets.map((k) => [k.name, k]));

  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of server.keySetNames) {
    for (const raw of byName.get(name)?.publicKeys ?? []) {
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
