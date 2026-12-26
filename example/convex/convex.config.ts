import { defineApp } from "convex/server";
import { v } from "convex/values";
import convexLivekit from "convex-livekit/convex.config.js";

const app = defineApp({
  env: {
    LIVEKIT_URL: v.string(),
    LIVEKIT_API_KEY: v.string(),
    LIVEKIT_API_SECRET: v.string(),
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    LIVEKIT_DEMO_ADMIN: v.optional(v.string()),
  },
});

app.use(convexLivekit, {
  env: {
    LIVEKIT_URL: app.env.LIVEKIT_URL,
    LIVEKIT_API_KEY: app.env.LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET: app.env.LIVEKIT_API_SECRET,
  },
  httpPrefix: "/livekit/",
});

export default app;
