import { refreshRefusal } from "@convex/refreshRules";
import type { ResourceInfo } from "@sayedhfatimi/convex-fleet";
import { toast } from "sonner";
import { errorText, type ToastSink } from "@/lib/feedback";

/** What `servers.refreshResource` answers. */
export type RefreshResult =
  | { queued: true }
  | { queued: false; reason: string };

/**
 * Whether "Refresh from provider" is offered for a row: where convex-fleet's
 * `refresh` would read it (the row's own fleet is assumed; the backend
 * still refuses another fleet's, with its reason).
 */
export function canRefresh(
  r: Pick<ResourceInfo, "status" | "providerId" | "fleetId">,
): boolean {
  return refreshRefusal(r, r.fleetId) === null;
}

/**
 * Runs a refresh and reports it as a toast: that a provider read was asked for
 * (convex-fleet skips a repeat while one is queued, so it says no more), or
 * why not (nothing to read, or the call failed).
 */
export async function refreshWithToast(
  run: () => Promise<RefreshResult>,
  name: string,
  sink: ToastSink = toast,
): Promise<boolean> {
  let result: RefreshResult;
  try {
    result = await run();
  } catch (err) {
    sink.error(`Couldn't refresh ${name}: ${errorText(err)}`);
    return false;
  }
  if (!result.queued) {
    sink.error(`Couldn't refresh ${name}: ${result.reason}`);
    return false;
  }
  sink.success(`Refresh of ${name} requested from the provider`);
  return true;
}
