import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval("fleet-tick", { minutes: 1 }, internal.fleet.runCronTick);
crons.interval(
  "fleet-catalog-sync",
  { hours: 1 },
  internal.fleet.runCronSyncCatalog,
);
crons.daily(
  "fleet-daily-sweep",
  { hourUTC: 4, minuteUTC: 0 },
  internal.fleet.runCronSweep,
);

export default crons;
