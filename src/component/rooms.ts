import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api.js";
import {
  action,
  internalMutation,
  internalAction,
  type ActionCtx,
  internalQuery,
  query,
  type QueryCtx,
} from "./_generated/server.js";
import { normalizeEvent } from "./events.js";
import { listLimit } from "./limits.js";
import { encodeBase64, roomOptions, roomServiceRpc } from "./lk.js";
import { roomFields } from "./schema.js";
import { readSettings } from "./settings.js";

const roomDocValidator = v.object({
  _id: v.id("activeRooms"),
  _creationTime: v.number(),
  ...roomFields,
});

export async function getRoomByName(ctx: QueryCtx, name: string) {
  return await ctx.db
    .query("activeRooms")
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
      .query("activeRooms")
      .order("desc")
      .take(listLimit(args.limit, 100));
  },
});

export const createRoom = action({
  args: {
    name: v.string(),
    roomPreset: v.optional(v.string()),
    ...roomOptions,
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

export async function listLiveRooms(names?: string[]) {
  const result = await roomServiceRpc<{
    rooms?: { sid: string; name?: string }[];
  }>({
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
    return [];
  }
  const rooms = result?.rooms;
  if (
    !Array.isArray(rooms) ||
    rooms.some((room) => typeof room?.sid !== "string" || !room.sid)
  ) {
    throw new Error("Invalid LiveKit ListRooms response");
  }
  return rooms;
}

export const listLive = action({
  args: { names: v.optional(v.array(v.string())) },
  returns: v.array(roomFields.info),
  handler: async (_ctx, { names }) => {
    // An empty list otherwise asks LiveKit for every room.
    if (names?.length === 0) return [];
    const rooms = await listLiveRooms(names);
    return rooms.map((room) => {
      const result = normalizeEvent({
        event: "room_started",
        id: "snapshot",
        createdAt: Math.floor(Date.now() / 1000),
        room,
      })?.room;
      if (!result) throw new Error("Invalid LiveKit room snapshot");
      return result.info;
    });
  },
});

export const healthCheck = action({
  args: {},
  returns: v.object({ ok: v.boolean(), roomCount: v.number() }),
  handler: async () => {
    const liveRooms = await listLiveRooms();
    return { ok: true, roomCount: liveRooms.length };
  },
});

const RECONCILE_BATCH = 50;
const roomSession = v.object({
  _id: v.id("activeRooms"),
  name: v.string(),
  sid: v.string(),
  lastEventId: v.string(),
});

export const roomSessions = internalQuery({
  args: { after: v.string() },
  returns: v.array(roomSession),
  handler: async (ctx, { after }) => {
    const rooms = await ctx.db
      .query("activeRooms")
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

// Limit work per execution and continue from the last name. Never prune a
// session still inside LiveKit's initial propagation window during a sweep.
async function pruneBatch(ctx: ActionCtx, after: string, automatic: boolean) {
  let pruned = 0;
  for (let page = 0; page < 4; page++) {
    const sessions: Infer<typeof roomSession>[] = await ctx.runQuery(
      internal.rooms.roomSessions,
      { after },
    );
    if (!sessions.length) return { pruned };
    const live = await listLiveRooms(sessions.map((r) => r.name));
    const sids = new Set(live.map((r) => r.sid));
    const stale = sessions.filter((room) => !sids.has(room.sid));
    if (stale.length) {
      pruned += await ctx.runMutation(internal.rooms.pruneRooms, {
        stale,
        before: automatic ? Date.now() - 60_000 : undefined,
      });
    }
    if (sessions.length < RECONCILE_BATCH) return { pruned };
    after = sessions[sessions.length - 1].name;
  }
  await ctx.scheduler.runAfter(0, internal.rooms.continuePrune, {
    after,
    automatic,
  });
  return { pruned };
}

export const continuePrune = internalAction({
  args: { after: v.string(), automatic: v.boolean() },
  returns: v.object({ pruned: v.number() }),
  handler: async (ctx, { after, automatic }): Promise<{ pruned: number }> => {
    if (automatic && !(await ctx.runQuery(internal.sync.enabled, {})))
      return { pruned: 0 };
    return pruneBatch(ctx, after, automatic);
  },
});

export const reconcileRooms = action({
  args: {},
  returns: v.object({ pruned: v.number() }),
  handler: (ctx): Promise<{ pruned: number }> => pruneBatch(ctx, "", false),
});

export const pruneRooms = internalMutation({
  args: { stale: v.array(roomSession), before: v.optional(v.number()) },
  returns: v.number(),
  handler: async (ctx, { stale, before }) => {
    if (before !== undefined && !(await readSettings(ctx)).autoReconcile)
      return 0;
    let pruned = 0;
    for (const session of stale) {
      const room = await ctx.db.get("activeRooms", session._id);
      // A webhook may have updated or replaced this session during ListRooms.
      if (
        room?.sid !== session.sid ||
        room.lastEventId !== session.lastEventId ||
        (before !== undefined &&
          Math.max(room._creationTime, room.lastEventAt) > before)
      ) {
        continue;
      }
      await ctx.db.delete("activeRooms", room._id);
      await ctx.scheduler.runAfter(0, internal.events.clearParticipantsBatch, {
        roomName: room.name,
        roomSid: room.sid,
      });
      pruned += 1;
    }
    return pruned;
  },
});
