import { defineComponent } from "convex/server";
import { v } from "convex/values";

export default defineComponent("convexLivekit", {
  env: {
    LIVEKIT_URL: v.string(),
    LIVEKIT_API_KEY: v.string(),
    LIVEKIT_API_SECRET: v.string(),
    LIVEKIT_S3_ACCESS_KEY: v.optional(v.string()),
    LIVEKIT_S3_SECRET: v.optional(v.string()),
    LIVEKIT_S3_SESSION_TOKEN: v.optional(v.string()),
    LIVEKIT_WHATSAPP_API_KEY: v.optional(v.string()),
  },
});
