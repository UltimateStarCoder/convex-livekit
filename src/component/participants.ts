import { v } from "convex/values";
import { action, query } from "./_generated/server.js";
import { listLimit } from "./limits.js";
import { roomServiceRpc } from "./lk.js";
import { getRoomByName } from "./rooms.js";
import { participantFields } from "./schema.js";

const participantDocValidator = v.object({
  _id: v.id("participants"),
  _creationTime: v.number(),
  ...participantFields,
});

// Participants from a previous session can still be awaiting batch cleanup.
export const get = query({
  args: { roomName: v.string(), identity: v.string() },
  returns: v.union(v.null(), participantDocValidator),
  handler: async (ctx, args) => {
    const room = await getRoomByName(ctx, args.roomName);
    if (!room) return null;
    return await ctx.db
      .query("participants")
      .withIndex("by_roomName_and_roomSid_and_identity", (q) =>
        q
          .eq("roomName", room.name)
          .eq("roomSid", room.sid)
          .eq("identity", args.identity),
      )
      .unique();
  },
});

export const list = query({
  args: { roomName: v.string(), limit: v.optional(v.number()) },
  returns: v.array(participantDocValidator),
  handler: async (ctx, args) => {
    const limit = listLimit(args.limit, 200);
    const room = await getRoomByName(ctx, args.roomName);
    if (!room) return [];
    return await ctx.db
      .query("participants")
      .withIndex("by_roomName_and_roomSid_and_identity", (q) =>
        q.eq("roomName", room.name).eq("roomSid", room.sid),
      )
      .take(limit);
  },
});

export const removeParticipant = action({
  args: { roomName: v.string(), identity: v.string() },
  returns: v.null(),
  handler: async (_ctx, args) => {
    await roomServiceRpc({
      method: "RemoveParticipant",
      body: { room: args.roomName, identity: args.identity },
    });
    return null;
  },
});

export const mutePublishedTrack = action({
  args: {
    roomName: v.string(),
    identity: v.string(),
    trackSid: v.string(),
    muted: v.boolean(),
  },
  returns: v.null(),
  handler: async (_ctx, { roomName, ...track }) => {
    await roomServiceRpc({
      method: "MutePublishedTrack",
      body: { room: roomName, ...track },
    });
    return null;
  },
});

export const updateParticipant = action({
  args: {
    roomName: v.string(),
    identity: v.string(),
    metadata: v.optional(v.string()),
    name: v.optional(v.string()),
    attributes: v.optional(v.record(v.string(), v.string())),
    permission: v.optional(
      v.object({
        canSubscribe: v.optional(v.boolean()),
        canPublish: v.optional(v.boolean()),
        canPublishData: v.optional(v.boolean()),
        canPublishSources: v.optional(
          v.array(
            v.union(
              v.literal("CAMERA"),
              v.literal("MICROPHONE"),
              v.literal("SCREEN_SHARE"),
              v.literal("SCREEN_SHARE_AUDIO"),
            ),
          ),
        ),
        canUpdateMetadata: v.optional(v.boolean()),
        canSubscribeMetrics: v.optional(v.boolean()),
        canManageAgentSession: v.optional(v.boolean()),
        canReceiveSensitiveData: v.optional(
          v.array(v.literal("SC_CALL_INPUT")),
        ),
        hidden: v.optional(v.boolean()),
      }),
    ),
  },
  returns: v.null(),
  handler: async (_ctx, { roomName, ...participant }) => {
    await roomServiceRpc({
      method: "UpdateParticipant",
      body: { room: roomName, ...participant },
    });
    return null;
  },
});
