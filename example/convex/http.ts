import { httpRouter } from "convex/server";
import { registerRoutes } from "convex-livekit";
import { components } from "./_generated/api.js";

const http = httpRouter();

// Mount the LiveKit webhook receiver. Configure your LiveKit project to POST
// webhooks to: https://<your-convex-deployment>.convex.site/livekit/webhook
registerRoutes(http, components.convexLivekit);

export default http;
