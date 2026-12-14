import type { AdoptReport } from "@sayedhfatimi/convex-fleet";
import type { AdoptKind } from "@/lib/adopt";
import { getShortProviderLabel } from "@/lib/providerCatalog";

export type Notice = {
  tone: "success" | "warning" | "error" | "info";
  title: string;
  description?: string;
};

const KIND_WORDS: Record<AdoptKind, [string, string]> = {
  server: ["server", "servers"],
  reservedIp: ["reserved IP", "reserved IPs"],
  firewall: ["firewall", "firewalls"],
  sshKey: ["SSH key", "SSH keys"],
  image: ["image", "images"],
};

const kindWord = (kind: AdoptKind, n: number) =>
  KIND_WORDS[kind][n === 1 ? 0 : 1];

const SHOWN_IDS = 3;

/** The toast shown when an adoption run has been started. */
export function describeAdoptStart(run: {
  kind: AdoptKind;
  account: string;
}): Notice {
  return {
    tone: "info",
    title: `Adopting ${kindWord(run.kind, 2)} on ${getShortProviderLabel(run.account)}`,
    description: "You'll get a notice here when the run finishes.",
  };
}

/** The toast for a finished adoption run; `undefined` while it still runs. */
export function describeAdoptResult(report: AdoptReport): Notice | undefined {
  if (report.finishedAt === undefined && !report.failure) return undefined;
  const where = getShortProviderLabel(report.account);
  if (report.failure) {
    return {
      tone: "error",
      title: `Adoption failed on ${where}`,
      description: report.failure,
    };
  }
  const written = report.adopted + report.noCarrier;
  if (written === 0) {
    return {
      tone: "warning",
      title: `No ${kindWord(report.kind, 2)} matched on ${where}`,
      description:
        report.skipped > 0
          ? `${report.skipped} matched but were skipped (another fleet's, already registered, or gone).`
          : "Nothing was adopted. Check the name prefix, IDs or label.",
    };
  }
  const ids = report.findings
    .filter((f) => f.action !== "skipped")
    .map((f) => f.providerId);
  const rest = written - Math.min(ids.length, SHOWN_IDS);
  const list = ids.slice(0, SHOWN_IDS).join(", ");
  const label = written === 1 ? "Provider ID" : "Provider IDs";
  const idText =
    ids.length === 0
      ? ""
      : `${label} ${rest > 0 ? `${list} and ${rest} more` : list}`;
  const notes: string[] = [];
  if (report.noCarrier > 0) {
    notes.push(
      `${report.noCarrier} couldn't be tagged with your Fleet ID, so FleetDeck won't delete ${report.noCarrier === 1 ? "it until it is" : "them until they are"}.`,
    );
  }
  if (report.incomplete) {
    notes.push(`The listing stopped early: ${report.incomplete}.`);
  }
  return {
    tone: report.noCarrier > 0 || report.incomplete ? "warning" : "success",
    title: `Adopted ${written} ${kindWord(report.kind, written)} on ${where}`,
    description: notes.length
      ? `${idText ? `${idText}. ` : ""}${notes.join(" ")}`
      : idText || undefined,
  };
}

/**
 * The adoption runs whose result is still to be announced. Kept outside React
 * so the result toast still comes when the page that started the run is left.
 */
export function createAdoptionWatchStore() {
  let runs: string[] = [];
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const l of listeners) l();
  };
  return {
    add(runId: string) {
      if (runs.includes(runId)) return;
      runs = [...runs, runId];
      emit();
    },
    remove(runId: string) {
      if (!runs.includes(runId)) return;
      runs = runs.filter((r) => r !== runId);
      emit();
    },
    list(): string[] {
      return runs;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const adoptionWatches = createAdoptionWatchStore();
