/** The Activity & Sync page's tabs. */
export type ActivityTab = "sync" | "adoption" | "events";

/**
 * Where on the Activity & Sync page to go: a tab, and optionally an adoption
 * run to point at (`runId`) or the drift events of a sweep's runs
 * (`driftRunIds`, on the events tab).
 */
export type ActivityRoute = {
  tab: ActivityTab;
  runId?: string;
  driftRunIds?: string[];
};

export const DEFAULT_ACTIVITY_ROUTE: ActivityRoute = { tab: "sync" };
