import { v } from "convex/values";
import { internal } from "./_generated/api.js";
import {
  action,
  internalMutation,
  query,
} from "./_generated/server.js";
import { roomServiceRpc, type VideoGrant } from "./lk.js";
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

const credsArgs = {
  livekitUrl: v.string(),
  apiKey: v.string(),
  apiSecret: v.string(),
} as const;

const ADMIN_GRANT: VideoGrant = { roomAdmin: true, roomCreate: true };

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
    ...credsArgs,
    name: v.string(),
    emptyTimeout: v.optional(v.number()),
    departureTimeout: v.optional(v.number()),
    maxParticipants: v.optional(v.number()),
    metadata: v.optional(v.string()),
  },
  returns: v.object({ sid: v.string(), name: v.string() }),
  handler: async (_ctx, args) => {
    const room = await roomServiceRpc<{ sid: string; name: string }>({
      url: args.livekitUrl,
      apiKey: args.apiKey,
      apiSecret: args.apiSecret,
      method: "CreateRoom",
      grant: ADMIN_GRANT,
      body: {
        name: args.name,
        empty_timeout: args.emptyTimeout,
        departure_timeout: args.departureTimeout,
        max_participants: args.maxParticipants,
        metadata: args.metadata,
      },
    });
    return { sid: room.sid, name: room.name };
  },
});

export const deleteRoom = action({
  args: { ...credsArgs, name: v.string() },
  returns: v.null(),
  handler: async (_ctx, args) => {
    await roomServiceRpc({
      url: args.livekitUrl,
      apiKey: args.apiKey,
      apiSecret: args.apiSecret,
      method: "DeleteRoom",
      grant: ADMIN_GRANT,
      body: { room: args.name },
    });
    return null;
  },
});

export const sendData = action({
  args: {
    ...credsArgs,
    roomName: v.string(),
    data: v.bytes(),
    kind: v.union(v.literal("reliable"), v.literal("lossy")),
    destinationIdentities: v.optional(v.array(v.string())),
    topic: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    const bytes = new Uint8Array(args.data);
    let b64 = "";
    for (let i = 0; i < bytes.length; i++)
      b64 += String.fromCharCode(bytes[i]);
    await roomServiceRpc({
      url: args.livekitUrl,
      apiKey: args.apiKey,
      apiSecret: args.apiSecret,
      method: "SendData",
      grant: ADMIN_GRANT,
      body: {
        room: args.roomName,
        data: btoa(b64),
        kind: args.kind === "reliable" ? 0 : 1,
        destination_identities: args.destinationIdentities,
        topic: args.topic,
      },
    });
    return null;
  },
});

export const updateRoomMetadata = action({
  args: { ...credsArgs, roomName: v.string(), metadata: v.string() },
  returns: v.null(),
  handler: async (_ctx, args) => {
    await roomServiceRpc({
      url: args.livekitUrl,
      apiKey: args.apiKey,
      apiSecret: args.apiSecret,
      method: "UpdateRoomMetadata",
      grant: ADMIN_GRANT,
      body: { room: args.roomName, metadata: args.metadata },
    });
    return null;
  },
});

export const healthCheck = action({
  args: { ...credsArgs },
  returns: v.object({ ok: v.boolean(), roomCount: v.number() }),
  handler: async (_ctx, args) => {
    const res = await roomServiceRpc<{ rooms?: Array<unknown> }>({
      url: args.livekitUrl,
      apiKey: args.apiKey,
      apiSecret: args.apiSecret,
      method: "ListRooms",
      grant: ADMIN_GRANT,
      body: {},
    });
    return { ok: true, roomCount: res.rooms?.length ?? 0 };
  },
});

export const reconcileRooms = action({
  args: { ...credsArgs },
  returns: v.object({ pruned: v.number() }),
  handler: async (ctx, args) => {
    const res = await roomServiceRpc<{ rooms?: Array<{ sid: string }> }>({
      url: args.livekitUrl,
      apiKey: args.apiKey,
      apiSecret: args.apiSecret,
      method: "ListRooms",
      grant: ADMIN_GRANT,
      body: {},
    });
    const liveSids = (res.rooms ?? []).map((r) => r.sid);
    const pruned: number = await ctx.runMutation(internal.rooms.pruneRooms, {
      liveSids,
    });
    return { pruned };
  },
});

export const pruneRooms = internalMutation({
  args: { liveSids: v.array(v.string()) },
  returns: v.number(),
  handler: async (ctx, args) => {
    const liveSids = new Set(args.liveSids);
    const dbRooms = await ctx.db.query("rooms").take(500);
    let pruned = 0;
    for (const r of dbRooms) {
      if (!liveSids.has(r.sid)) {
        await ctx.db.delete("rooms", r._id);
        const lingering = await ctx.db
          .query("participants")
          .withIndex("by_room", (q) => q.eq("roomName", r.name))
          .take(200);
        for (const p of lingering) {
          await ctx.db.delete("participants", p._id);
        }
        pruned += 1;
      }
    }
    return pruned;
  },
});
