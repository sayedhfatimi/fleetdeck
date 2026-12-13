import type { ResourceInfo, ResourceStatus } from "@sayedhfatimi/convex-fleet";

export type ResourceAction =
  | "copy-ip"
  | "copy-ssh"
  | "open-ssh"
  | "probe-ssh"
  | "snapshot"
  | "reboot"
  | "power-on"
  | "power-off"
  | "protect-toggle"
  | "delete";

/** True once a server is being destroyed or has been destroyed. */
export function isGone(status: ResourceStatus): boolean {
  return status === "deleting" || status === "deleted";
}

/** Which actions a server in its current state allows. */
export function availableActions(
  r: Pick<ResourceInfo, "status" | "ip" | "protected" | "observed">,
): ReadonlySet<ResourceAction> {
  const actions = new Set<ResourceAction>();
  if (isGone(r.status)) return actions;

  actions.add("protect-toggle");
  actions.add("delete");

  const live = r.status === "created" || r.status === "booted";
  if (!live || r.observed?.missing) return actions;

  actions.add("snapshot");
  const state = r.observed?.state;
  if (state === "off" || state === "stopped") {
    actions.add("power-on");
  } else {
    actions.add("power-off");
    actions.add("reboot");
  }
  if (r.ip) {
    actions.add("copy-ip");
    actions.add("copy-ssh");
    actions.add("open-ssh");
    actions.add("probe-ssh");
  }
  return actions;
}

/** The register hides destroyed rows unless the owner asks to see them. */
export function visibleInRegister<T extends { status: ResourceStatus }>(
  rows: T[],
  showDestroyed: boolean,
): T[] {
  return showDestroyed ? rows : rows.filter((r) => r.status !== "deleted");
}
