import { v } from "convex/values";
import { action, query } from "./_generated/server.js";
import { roomServiceRpc, type VideoGrant } from "./lk.js";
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

const credsArgs = {
  livekitUrl: v.string(),
  apiKey: v.string(),
  apiSecret: v.string(),
} as const;

const ADMIN_GRANT: VideoGrant = { roomAdmin: true };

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
  args: { roomName: v.string(), limit: v.optional(v.number()) },
  returns: v.array(participantDocValidator),
  handler: async (ctx, args) => {
    return await ctx.db
      .query("participants")
      .withIndex("by_room", (q) => q.eq("roomName", args.roomName))
      .take(args.limit ?? 200);
  },
});

export const removeParticipant = action({
  args: { ...credsArgs, roomName: v.string(), identity: v.string() },
  returns: v.null(),
  handler: async (_ctx, args) => {
    await roomServiceRpc({
      url: args.livekitUrl,
      apiKey: args.apiKey,
      apiSecret: args.apiSecret,
      method: "RemoveParticipant",
      grant: ADMIN_GRANT,
      body: { room: args.roomName, identity: args.identity },
    });
    return null;
  },
});

export const mutePublishedTrack = action({
  args: {
    ...credsArgs,
    roomName: v.string(),
    identity: v.string(),
    trackSid: v.string(),
    muted: v.boolean(),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    await roomServiceRpc({
      url: args.livekitUrl,
      apiKey: args.apiKey,
      apiSecret: args.apiSecret,
      method: "MutePublishedTrack",
      grant: ADMIN_GRANT,
      body: {
        room: args.roomName,
        identity: args.identity,
        track_sid: args.trackSid,
        muted: args.muted,
      },
    });
    return null;
  },
});

export const updateParticipant = action({
  args: {
    ...credsArgs,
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
    const body: Record<string, unknown> = {
      room: args.roomName,
      identity: args.identity,
    };
    if (args.metadata !== undefined) body.metadata = args.metadata;
    if (args.name !== undefined) body.name = args.name;
    if (args.attributes !== undefined) body.attributes = args.attributes;
    if (args.permission !== undefined) {
      body.permission = {
        can_subscribe: args.permission.canSubscribe,
        can_publish: args.permission.canPublish,
        can_publish_data: args.permission.canPublishData,
        can_update_metadata: args.permission.canUpdateMetadata,
        hidden: args.permission.hidden,
      };
    }
    await roomServiceRpc({
      url: args.livekitUrl,
      apiKey: args.apiKey,
      apiSecret: args.apiSecret,
      method: "UpdateParticipant",
      grant: ADMIN_GRANT,
      body,
    });
    return null;
  },
});
