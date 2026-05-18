import { defineApp } from "convex/server";
import convexLivekit from "convex-livekit/convex.config.js";

const app = defineApp();
app.use(convexLivekit, { httpPrefix: "/comments/" });

export default app;
