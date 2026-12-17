import type { ResourceInfo } from "@sayedhfatimi/convex-fleet";

/**
 * Why convex-fleet's `refresh` would read nothing for a row, or `null` when
 * it queues a provider read. It mirrors the component's own rule: an
 * `unknown` row (or a `booted` one with no provider id yet) is looked up by
 * its token, and a `created` or `booted` row with a provider id is read by
 * it; any other row, or another fleet's, is left alone. Shared by the
 * backend (to explain a refusal) and the UI (to offer the action).
 */
export function refreshRefusal(
  r: Pick<ResourceInfo, "status" | "providerId" | "fleetId">,
  fleetId: string,
): string | null {
  if (r.fleetId !== fleetId) return "it belongs to another fleet";
  switch (r.status) {
    case "unknown":
      return null;
    case "booted":
      return null;
    case "created":
      return r.providerId === undefined
        ? "the provider hasn't given it an id yet"
        : null;
    case "requested":
    case "creating":
      return "it is still being created";
    case "deleting":
      return "it is being deleted";
    case "deleted":
      return "it was deleted";
    case "failed":
      return "it failed, so there is nothing at the provider to read";
  }
}
