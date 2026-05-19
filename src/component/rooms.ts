import { v } from "convex/values";
import { DataPacket_Kind, RoomServiceClient } from "livekit-server-sdk";
import { action, query } from "./_generated/server.js";
import { roomInfoValidator } from "./schema.js";

const roomDocValidator = v.object({
  _id: v.id("rooms"),
  _creationTime: v.number(),
  name: v.string(),
  sid: v.string(),
  info: roomInfoValidator,
  startedAt: v.number(),
  lastEventAt: v.number(),
});

export const get = query({
  args: { name: v.string() },
  returns: v.union(v.null(), roomDocValidator),
  handler: async (ctx, args) => {
    return await ctx.db
      .query("rooms")
      .withIndex("by_name", (q) => q.eq("name", args.name))
      .unique();
  },
});

export const list = query({
  args: { limit: v.optional(v.number()) },
  returns: v.array(roomDocValidator),
  handler: async (ctx, args) => {
    return await ctx.db
      .query("rooms")
      .order("desc")
      .take(args.limit ?? 100);
  },
});

export const createRoom = action({
  args: {
    livekitUrl: v.string(),
    apiKey: v.string(),
    apiSecret: v.string(),
    name: v.string(),
    emptyTimeout: v.optional(v.number()),
    departureTimeout: v.optional(v.number()),
    maxParticipants: v.optional(v.number()),
    metadata: v.optional(v.string()),
  },
  returns: v.object({
    sid: v.string(),
    name: v.string(),
  }),
  handler: async (_ctx, args) => {
    const svc = new RoomServiceClient(
      args.livekitUrl,
      args.apiKey,
      args.apiSecret,
    );
    const room = await svc.createRoom({
      name: args.name,
      emptyTimeout: args.emptyTimeout,
      departureTimeout: args.departureTimeout,
      maxParticipants: args.maxParticipants,
      metadata: args.metadata,
    });
    return { sid: room.sid, name: room.name };
  },
});

export const deleteRoom = action({
  args: {
    livekitUrl: v.string(),
    apiKey: v.string(),
    apiSecret: v.string(),
    name: v.string(),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    const svc = new RoomServiceClient(
      args.livekitUrl,
      args.apiKey,
      args.apiSecret,
    );
    await svc.deleteRoom(args.name);
    return null;
  },
});

export const sendData = action({
  args: {
    livekitUrl: v.string(),
    apiKey: v.string(),
    apiSecret: v.string(),
    roomName: v.string(),
    data: v.bytes(),
    kind: v.union(v.literal("reliable"), v.literal("lossy")),
    destinationIdentities: v.optional(v.array(v.string())),
    topic: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    const svc = new RoomServiceClient(
      args.livekitUrl,
      args.apiKey,
      args.apiSecret,
    );
    const packetKind =
      args.kind === "reliable"
        ? DataPacket_Kind.RELIABLE
        : DataPacket_Kind.LOSSY;
    await svc.sendData(args.roomName, new Uint8Array(args.data), packetKind, {
      destinationIdentities: args.destinationIdentities,
      topic: args.topic,
    });
    return null;
  },
});

export const updateRoomMetadata = action({
  args: {
    livekitUrl: v.string(),
    apiKey: v.string(),
    apiSecret: v.string(),
    roomName: v.string(),
    metadata: v.string(),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    const svc = new RoomServiceClient(
      args.livekitUrl,
      args.apiKey,
      args.apiSecret,
    );
    await svc.updateRoomMetadata(args.roomName, args.metadata);
    return null;
  },
});
