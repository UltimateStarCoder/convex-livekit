import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api.js";
import {
  action,
  internalMutation,
  internalQuery,
  query,
  type QueryCtx,
} from "./_generated/server.js";
import { listLimit } from "./limits.js";
import { encodeBase64, roomServiceRpc } from "./lk.js";
import { roomFields } from "./schema.js";

const roomDocValidator = v.object({
  _id: v.id("rooms"),
  _creationTime: v.number(),
  ...roomFields,
});

export async function getRoomByName(ctx: QueryCtx, name: string) {
  return await ctx.db
    .query("rooms")
    .withIndex("by_name", (q) => q.eq("name", name))
    .unique();
}

export const get = query({
  args: { name: v.string() },
  returns: v.union(v.null(), roomDocValidator),
  handler: (ctx, args) => getRoomByName(ctx, args.name),
});

export const list = query({
  args: { limit: v.optional(v.number()) },
  returns: v.array(roomDocValidator),
  handler: async (ctx, args) => {
    return await ctx.db
      .query("rooms")
      .order("desc")
      .take(listLimit(args.limit, 100));
  },
});

export const createRoom = action({
  args: {
    name: v.string(),
    emptyTimeout: v.optional(v.number()),
    departureTimeout: v.optional(v.number()),
    maxParticipants: v.optional(v.number()),
    metadata: v.optional(v.string()),
  },
  returns: v.object({ sid: v.string(), name: v.string() }),
  handler: async (_ctx, args) => {
    const room = await roomServiceRpc<{ sid: string; name: string }>({
      method: "CreateRoom",
      body: args,
    });
    return { sid: room.sid, name: room.name };
  },
});

export const deleteRoom = action({
  args: { name: v.string() },
  returns: v.null(),
  handler: async (_ctx, args) => {
    await roomServiceRpc({ method: "DeleteRoom", body: { room: args.name } });
    return null;
  },
});

export const sendData = action({
  args: {
    roomName: v.string(),
    data: v.bytes(),
    kind: v.union(v.literal("reliable"), v.literal("lossy")),
    destinationIdentities: v.optional(v.array(v.string())),
    topic: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    await roomServiceRpc({
      method: "SendData",
      body: {
        room: args.roomName,
        data: encodeBase64(new Uint8Array(args.data)),
        kind: args.kind === "reliable" ? 0 : 1,
        destinationIdentities: args.destinationIdentities,
        topic: args.topic,
        nonce: encodeBase64(crypto.getRandomValues(new Uint8Array(16))),
      },
    });
    return null;
  },
});

export const updateRoomMetadata = action({
  args: { roomName: v.string(), metadata: v.string() },
  returns: v.null(),
  handler: async (_ctx, args) => {
    await roomServiceRpc({
      method: "UpdateRoomMetadata",
      body: { room: args.roomName, metadata: args.metadata },
    });
    return null;
  },
});

async function listLiveRoomSids(names?: string[]) {
  const result = await roomServiceRpc<{ rooms?: { sid: string }[] }>({
    method: "ListRooms",
    body: { names },
  });
  // Protobuf JSON may omit an empty repeated field. Reject malformed results
  // before using the response to remove anything from the local projection.
  if (
    result &&
    typeof result === "object" &&
    !Array.isArray(result) &&
    !Object.keys(result).length
  ) {
    return new Set<string>();
  }
  const rooms = result?.rooms;
  if (
    !Array.isArray(rooms) ||
    rooms.some((room) => typeof room?.sid !== "string" || !room.sid)
  ) {
    throw new Error("Invalid LiveKit ListRooms response");
  }
  return new Set(rooms.map((room) => room.sid));
}

export const healthCheck = action({
  args: {},
  returns: v.object({ ok: v.boolean(), roomCount: v.number() }),
  handler: async () => {
    const liveSids = await listLiveRoomSids();
    return { ok: true, roomCount: liveSids.size };
  },
});

const RECONCILE_BATCH = 50;
const roomSession = v.object({
  _id: v.id("rooms"),
  name: v.string(),
  sid: v.string(),
  lastEventId: v.string(),
});

export const roomSessions = internalQuery({
  args: { after: v.string() },
  returns: v.array(roomSession),
  handler: async (ctx, { after }) => {
    const rooms = await ctx.db
      .query("rooms")
      .withIndex("by_name", (q) => q.gt("name", after))
      .take(RECONCILE_BATCH);
    return rooms.map(({ _id, name, sid, lastEventId }) => ({
      _id,
      name,
      sid,
      lastEventId,
    }));
  },
});

export const reconcileRooms = action({
  args: {},
  returns: v.object({ pruned: v.number() }),
  handler: async (ctx) => {
    let after = "";
    let pruned = 0;
    while (true) {
      const sessions: Infer<typeof roomSession>[] = await ctx.runQuery(
        internal.rooms.roomSessions,
        { after },
      );
      if (!sessions.length) break;
      const liveSids = await listLiveRoomSids(
        sessions.map((room) => room.name),
      );
      const stale = sessions.filter((room) => !liveSids.has(room.sid));
      if (stale.length) {
        const removed: number = await ctx.runMutation(
          internal.rooms.pruneRooms,
          {
            stale,
          },
        );
        pruned += removed;
      }
      if (sessions.length < RECONCILE_BATCH) break;
      after = sessions[sessions.length - 1].name;
    }
    return { pruned };
  },
});

export const pruneRooms = internalMutation({
  args: { stale: v.array(roomSession) },
  returns: v.number(),
  handler: async (ctx, { stale }) => {
    let pruned = 0;
    for (const session of stale) {
      const room = await ctx.db.get("rooms", session._id);
      // A webhook may have updated or replaced this session during ListRooms.
      if (
        room?.sid !== session.sid ||
        room.lastEventId !== session.lastEventId
      ) {
        continue;
      }
      await ctx.db.delete("rooms", room._id);
      await ctx.scheduler.runAfter(0, internal.events.clearParticipantsBatch, {
        roomName: room.name,
        roomSid: room.sid,
      });
      pruned += 1;
    }
    return pruned;
  },
});
