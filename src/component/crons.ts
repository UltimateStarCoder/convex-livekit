import { cronJobs } from "convex/server";
import { internal } from "./_generated/api.js";

const crons = cronJobs();

// Bound the events log so it doesn't grow unbounded. 7 days is plenty for
// debugging webhook flow; consumers who need a longer audit trail should
// stream events to their own table from an app-side wrapper.
crons.interval(
  "livekit-events-purge",
  { hours: 1 },
  internal.events.purge,
  { olderThanDays: 7 },
);

export default crons;
