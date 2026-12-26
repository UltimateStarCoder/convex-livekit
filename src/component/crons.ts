import { cronJobs } from "convex/server";
import { internal } from "./_generated/api.js";

const crons = cronJobs();

// Keep a week of webhook identifiers for deduplication and session checks.
crons.interval("livekit-events-purge", { hours: 1 }, internal.events.purge, {
  olderThanDays: 7,
});

export default crons;
