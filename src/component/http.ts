import { httpRouter } from "convex/server";
import { internal } from "./_generated/api.js";
import { env, httpAction } from "./_generated/server.js";
import { normalizeEvent } from "./events.js";
import { verifyWebhook } from "./lk.js";
import { download, upload } from "./recordingHttp.js";

const http = httpRouter();
const MAX_WEBHOOK_BYTES = 256 * 1024;

http.route({ pathPrefix: "/recordings/", method: "PUT", handler: upload });
http.route({ pathPrefix: "/recordings/", method: "GET", handler: download });

http.route({
  path: "/webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const auth = request.headers.get("Authorization");
    if (!auth) return new Response("Missing authorization", { status: 401 });
    if (Number(request.headers.get("Content-Length")) > MAX_WEBHOOK_BYTES) {
      return new Response("Webhook too large", { status: 413 });
    }
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength > MAX_WEBHOOK_BYTES) {
      return new Response("Webhook too large", { status: 413 });
    }

    let event: unknown;
    try {
      const body = new TextDecoder("utf-8", {
        fatal: true,
        ignoreBOM: true,
      }).decode(bytes);
      event = await verifyWebhook(
        env.LIVEKIT_API_KEY,
        env.LIVEKIT_API_SECRET,
        body,
        auth,
      );
    } catch (error) {
      if (error instanceof SyntaxError) {
        return new Response("Invalid JSON", { status: 400 });
      }
      return new Response("Invalid authorization", { status: 401 });
    }

    const payload = normalizeEvent(event);
    if (!payload) return new Response("Invalid event", { status: 400 });
    // Acknowledge verified retries, but let persistence failures trigger redelivery.
    try {
      const { handled } = await ctx.runMutation(internal.events.handleEvent, {
        payload,
      });
      return Response.json({ handled, eventId: payload.eventId });
    } catch {
      console.error("Could not persist LiveKit event", payload.eventId);
      return new Response("Webhook processing failed", { status: 500 });
    }
  }),
});

export default http;
