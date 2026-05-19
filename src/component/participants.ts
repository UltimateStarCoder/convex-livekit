import { v } from "convex/values";
import { RoomServiceClient } from "livekit-server-sdk";
import { action, query } from "./_generated/server.js";
import { participantPermissionValidator } from "./schema.js";

const participantDocValidator = v.object({
  _id: v.id("participants"),
  _creationTime: v.number(),
  roomName: v.string(),
  roomSid: v.string(),
  identity: v.string(),
  sid: v.string(),
  name: v.optional(v.string()),
  state: v.optional(v.number()),
  metadata: v.optional(v.string()),
  attributes: v.optional(v.record(v.string(), v.string())),
  kind: v.optional(v.number()),
  permission: v.optional(participantPermissionValidator),
  joinedAt: v.number(),
  lastEventAt: v.number(),
});

export const get = query({
  args: { roomName: v.string(), identity: v.string() },
  returns: v.union(v.null(), participantDocValidator),
  handler: async (ctx, args) => {
    return await ctx.db
      .query("participants")
      .withIndex("by_room_and_identity", (q) =>
        q.eq("roomName", args.roomName).eq("identity", args.identity),
      )
      .unique();
  },
});

export const list = query({
  args: {
    roomName: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(participantDocValidator),
  handler: async (ctx, args) => {
    return await ctx.db
      .query("participants")
      .withIndex("by_room", (q) => q.eq("roomName", args.roomName))
      .take(args.limit ?? 200);
  },
});

export const removeParticipant = action({
  args: {
    livekitUrl: v.string(),
    apiKey: v.string(),
    apiSecret: v.string(),
    roomName: v.string(),
    identity: v.string(),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    const svc = new RoomServiceClient(
      args.livekitUrl,
      args.apiKey,
      args.apiSecret,
    );
    await svc.removeParticipant(args.roomName, args.identity);
    return null;
  },
});

export const mutePublishedTrack = action({
  args: {
    livekitUrl: v.string(),
    apiKey: v.string(),
    apiSecret: v.string(),
    roomName: v.string(),
    identity: v.string(),
    trackSid: v.string(),
    muted: v.boolean(),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    const svc = new RoomServiceClient(
      args.livekitUrl,
      args.apiKey,
      args.apiSecret,
    );
    await svc.mutePublishedTrack(
      args.roomName,
      args.identity,
      args.trackSid,
      args.muted,
    );
    return null;
  },
});

export const updateParticipant = action({
  args: {
    livekitUrl: v.string(),
    apiKey: v.string(),
    apiSecret: v.string(),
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
        canUpdateMetadata: v.optional(v.boolean()),
        hidden: v.optional(v.boolean()),
      }),
    ),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    const svc = new RoomServiceClient(
      args.livekitUrl,
      args.apiKey,
      args.apiSecret,
    );
    await svc.updateParticipant(args.roomName, args.identity, {
      metadata: args.metadata,
      permission: args.permission,
      name: args.name,
      attributes: args.attributes,
    });
    return null;
  },
});
