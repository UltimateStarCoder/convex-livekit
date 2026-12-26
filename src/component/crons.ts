import { cronJobs } from "convex/server";
import { internal } from "./_generated/api.js";

const crons = cronJobs();
crons.interval("livekit-events-purge", { hours: 1 }, internal.events.purge, {});
crons.interval("livekit-room-sync", { minutes: 10 }, internal.sync.tick, {});
export default crons;
