import { v } from "convex/values";
import { LiveKit } from "convex-livekit";
import { components } from "./_generated/api.js";
import { internalAction, internalMutation } from "./_generated/server.js";

const livekit = new LiveKit(components.convexLivekit);

// The CLI is authenticated as a developer. Never expose upload URLs for the
// smoke test to clients or generate a public download URL.
export const upload = internalMutation({
  args: {},
  returns: v.object({ url: v.string() }),
  handler: async (ctx) => ({ url: await ctx.storage.generateUploadUrl() }),
});

export const removeClip = internalMutation({
  args: { runId: v.string(), storageId: v.optional(v.id("_storage")) },
  returns: v.union(
    v.null(),
    v.object({ size: v.number(), sha256: v.string() }),
  ),
  handler: async (ctx, { runId, storageId }) => {
    if (!/^[0-9a-f-]{36}$/.test(runId)) throw new Error("Invalid run ID");
    const tag = "video/mp4; test=" + runId;
    // If the upload response was lost, recover only this run's tagged clip.
    const file = storageId
      ? await ctx.db.system.get("_storage", storageId)
      : (await ctx.db.system.query("_storage").order("desc").take(20)).find(
          (f) => f.contentType === tag,
        );
    if (!file) return null;
    if (file.contentType !== tag) throw new Error("Unrelated file");
    await ctx.storage.delete(file._id);
    return { size: file.size, sha256: file.sha256 };
  },
});

// Keep transient stream keys inside the backend. The test harness tears down
// both sessions by room name even if it loses the response to this action.
export const relay = internalAction({
  args: { roomName: v.string() },
  returns: v.object({ ingressId: v.string(), egressId: v.string() }),
  handler: async (ctx, { roomName }) => {
    if (!/^convex-livekit-test-[0-9a-f-]{36}$/.test(roomName))
      throw new Error("Expected a synthetic test room");
    const { tracks } = await livekit.getLiveParticipant(ctx, {
      roomName,
      identity: "synthetic-source",
    });
    const audioTrackId = tracks.find((t) =>
      t.mimeType?.startsWith("audio/"),
    )?.sid;
    const videoTrackId = tracks.find((t) =>
      t.mimeType?.startsWith("video/"),
    )?.sid;
    if (!audioTrackId || !videoTrackId)
      throw new Error("Both synthetic tracks are required");
    const destination = await livekit.createIngress(ctx, {
      name: roomName,
      inputType: "RTMP_INPUT",
      roomName: roomName + "-return",
      participantIdentity: "synthetic-relay",
    });
    try {
      if (!destination.url?.startsWith("rtmps://") || !destination.streamKey)
        throw new Error("Expected a secure LiveKit RTMPS endpoint");
      const stream = await livekit.startTrackCompositeEgress(ctx, {
        roomName,
        audioTrackId,
        videoTrackId,
        streamUrls: [
          destination.url.replace(/\/+$/, "") + "/" + destination.streamKey,
        ],
      });
      return { ingressId: destination.id, egressId: stream.id };
    } catch (error) {
      await livekit.deleteIngress(ctx, { ingressId: destination.id });
      throw error;
    }
  },
});
