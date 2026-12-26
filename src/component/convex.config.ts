import { defineComponent } from "convex/server";
import { v } from "convex/values";

export default defineComponent("convexLivekit", {
  env: {
    LIVEKIT_URL: v.string(),
    LIVEKIT_API_KEY: v.string(),
    LIVEKIT_API_SECRET: v.string(),
  },
});
