import type { FleetEvent, ResourceKind } from "@sayedhfatimi/convex-fleet";

export type FleetEventTone = "success" | "error" | "warning" | "info";

export type FleetEventText = {
  title: string;
  body: string;
  tone: FleetEventTone;
  notify: boolean;
};

const KIND_WORDS: Record<string, string> = {
  server: "server",
  firewall: "firewall",
  image: "image",
  reservedIp: "reserved IP",
  sshKey: "SSH key",
};

const FRESH = new Set(["requested", "creating", "unknown"]);

/**
 * Turns a convex-fleet event into the copy and delivery rules FleetDeck shows.
 * `subject` is what the event is about: its name, and its kind when the lookup
 * succeeded (an unknown kind is treated as a server).
 */
export function describeFleetEvent(
  event: FleetEvent,
  subject: { name?: string; kind?: ResourceKind },
  opts: { publicBootCallback: boolean },
): FleetEventText {
  const name = subject.name;
  const kind = subject.kind ?? "server";
  const who = name ?? "A server";
  switch (event.type) {
    case "status": {
      const quiet = (title: string): FleetEventText => ({
        title,
        body: "",
        tone: "info",
        notify: false,
      });
      const loud = (title: string, tone: FleetEventTone): FleetEventText => ({
        title,
        body: "",
        tone,
        notify: true,
      });
      const transition = quiet(
        `${kind === "server" ? who : (name ?? "A resource")}: ${event.previous} → ${event.status}`,
      );
      if (kind === "server") {
        if (
          (event.status === "created" || event.status === "booted") &&
          FRESH.has(event.previous)
        ) {
          return loud(`${who} is running`, "success");
        }
        if (event.status === "booted" && event.previous === "created") {
          return {
            title: `${who} finished booting`,
            body: "",
            tone: "success",
            notify: false,
          };
        }
        if (event.status === "created" && event.previous === "deleting") {
          return quiet(`${who} is still running`);
        }
        if (event.status === "failed") {
          return event.failingOver
            ? quiet(`${who} failed; trying another region`)
            : loud(`${who} failed`, "error");
        }
        if (event.status === "deleted") {
          return loud(`${who} was destroyed`, "info");
        }
        return transition;
      }
      if (kind === "image") {
        const snap = name ?? "image";
        if (event.status === "created" && FRESH.has(event.previous)) {
          return loud(`Snapshot ${snap} is ready`, "success");
        }
        if (event.status === "failed" && !event.failingOver) {
          return loud(`Snapshot ${snap} failed`, "error");
        }
      }
      return transition;
    }
    case "booted":
      return {
        title: `${who} finished booting`,
        body: "",
        tone: "success",
        notify: false,
      };
    case "bootMissed":
      return {
        title: `${who} didn't report its boot`,
        body: "",
        tone: "warning",
        notify: opts.publicBootCallback,
      };
    case "deleteRefused":
      return {
        title: `Couldn't delete ${who}`,
        body: event.reason,
        tone: "error",
        notify: true,
      };
    case "deleteStuck":
      return {
        title: `${who} is stuck deleting`,
        body: event.reason,
        tone: "error",
        notify: true,
      };
    case "updateRefused":
      return {
        title: `Couldn't update ${who}`,
        body: event.reason,
        tone: "error",
        notify: true,
      };
    case "attachFailed":
      return {
        title: `Couldn't attach a reserved IP to ${who}`,
        body: event.reason,
        tone: "error",
        notify: true,
      };
    case "sweepDeleted":
      return {
        title: `Sweep deleted an unmanaged ${KIND_WORDS[event.kind] ?? event.kind}`,
        body: event.providerId,
        tone: "warning",
        notify: true,
      };
    case "sweepReported":
      return {
        title: "Sweep found unmanaged resources",
        body: event.reason,
        tone: "info",
        notify: false,
      };
    case "catalogChanged":
      return {
        title: "Provider catalog changed",
        body: "",
        tone: "info",
        notify: false,
      };
    default:
      return { title: "Fleet event", body: "", tone: "info", notify: false };
  }
}
