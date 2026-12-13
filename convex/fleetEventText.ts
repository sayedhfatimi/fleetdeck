import type { FleetEvent } from "@sayedhfatimi/convex-fleet";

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

/**
 * Turns a convex-fleet event into the copy and delivery rules FleetDeck shows.
 * `name` is the server's name when it could be looked up.
 */
export function describeFleetEvent(
  event: FleetEvent,
  name: string | undefined,
  opts: { publicBootCallback: boolean },
): FleetEventText {
  const who = name ?? "A server";
  switch (event.type) {
    case "status": {
      if (event.status === "created") {
        return {
          title: `${who} is running`,
          body: "",
          tone: "success",
          notify: true,
        };
      }
      if (event.status === "failed") {
        if (event.failingOver) {
          return {
            title: `${who} failed; trying another region`,
            body: "",
            tone: "info",
            notify: false,
          };
        }
        return {
          title: `${who} failed`,
          body: "",
          tone: "error",
          notify: true,
        };
      }
      if (event.status === "deleted") {
        return {
          title: `${who} was destroyed`,
          body: "",
          tone: "info",
          notify: true,
        };
      }
      return {
        title: `${who}: ${event.previous} → ${event.status}`,
        body: "",
        tone: "info",
        notify: false,
      };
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
