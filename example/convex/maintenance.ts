import { createFunctionHandle } from "convex/server";
import { v } from "convex/values";
import { LiveKit, liveKitEvent } from "convex-livekit";
import { components, internal } from "./_generated/api.js";
import { internalMutation } from "./_generated/server.js";

const livekit = new LiveKit(components.convexLivekit);

// Call only from a trusted deployment task. The browser cannot change this.
export const configure = internalMutation({
  args: {
    retentionDays: v.number(),
    autoReconcile: v.boolean(),
    enableCallback: v.boolean(),
  },
  returns: v.null(),
  handler: async (
    ctx,
    { retentionDays, autoReconcile, enableCallback },
  ): Promise<null> => {
    return livekit.configure(ctx, {
      retentionDays,
      autoReconcile,
      onEvent: enableCallback
        ? await createFunctionHandle(internal.maintenance.onEvent)
        : null,
    });
  },
});

export const onEvent = internalMutation({
  args: { event: liveKitEvent },
  returns: v.null(),
  handler: async (_ctx, { event }) => {
    // Replace this with an idempotent app write keyed by event.eventId.
    if (event.roomName === "demo-room" && event.event === "room_finished") {
      console.info("Demo room finished", event.eventId);
    }
    return null;
  },
});
