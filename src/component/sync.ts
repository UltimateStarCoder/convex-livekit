import { Workpool } from "@convex-dev/workpool";
import { convexToJson, v, type Infer, type ObjectType } from "convex/values";
import { components, internal } from "./_generated/api.js";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type QueryCtx,
} from "./_generated/server.js";
import {
  normalizeEvent,
  projectRoomEvent,
  projectParticipant,
} from "./events.js";
import { roomServiceRpc } from "./lk.js";
import { getRoomByName, listLiveRooms } from "./rooms.js";
import { participantFields, roomFields } from "./schema.js";
import { readSettings } from "./settings.js";

const room = v.object(roomFields);
const participant = v.object(participantFields);
// Limit per-room API calls independently for each LiveKit installation.
// liveKitRpc already retries transient reads. Never replay the entire sweep.
const refreshPool = new Workpool(components.roomRefresh, {
  maxParallelism: 4,
  retryActionsByDefault: false,
});
const sweepMs = 10 * 60_000;

export const enabled = internalQuery({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => (await readSettings(ctx)).autoReconcile,
});

// Repair current membership, without manufacturing event history or running
// user callbacks for snapshots. Actions pass only allowlisted data to Convex.
export const tick = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.sync.enabled, {}))) return null;
    const observedAt = Math.floor(Date.now() / 1000);
    const rooms = await listLiveRooms();
    const batch: { snapshot: Infer<typeof room> }[] = [];
    for (const live of rooms) {
      const snapshot = normalizeEvent({
        event: "room_started",
        id: "sync:" + live.sid,
        createdAt: observedAt,
        room: live,
      })?.room;
      if (!snapshot) throw new Error("Invalid LiveKit room snapshot");
      batch.push({ snapshot });
      if (batch.length === 25) {
        await refreshPool.enqueueActionBatch(ctx, internal.sync.refresh, batch);
        batch.length = 0;
      }
    }
    if (batch.length)
      await refreshPool.enqueueActionBatch(ctx, internal.sync.refresh, batch);
    await ctx.scheduler.runAfter(0, internal.rooms.continuePrune, {
      after: "",
      automatic: true,
    });
    return null;
  },
});

export const revision = internalQuery({
  args: { name: v.string() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { name }) =>
    (await getRoomByName(ctx, name))?.lastEventId ?? null,
});

export const refresh = internalAction({
  args: { snapshot: room },
  returns: v.null(),
  handler: async (ctx, { snapshot }) => {
    const { name, sid } = snapshot;
    if (
      Date.now() - snapshot.lastEventAt >= sweepMs ||
      !(await ctx.runQuery(internal.sync.enabled, {}))
    )
      return null;
    const revision: string | null = await ctx.runQuery(internal.sync.revision, {
      name,
    });
    const result = await roomServiceRpc<{ participants?: unknown[] }>({
      method: "ListParticipants",
      body: { room: name },
    });
    const members =
      result?.participants ??
      (result &&
      !Array.isArray(result) &&
      typeof result === "object" &&
      !Object.keys(result).length
        ? []
        : null);
    if (!Array.isArray(members))
      throw new Error("Invalid LiveKit participant list");
    const participants = members.map((raw) => {
      const member = normalizeEvent({
        event: "participant_joined",
        id: "sync:" + sid,
        createdAt: snapshot.lastEventAt / 1000,
        room: { name, sid },
        participant: raw,
      })?.participant;
      if (!member) throw new Error("Invalid LiveKit participant snapshot");
      return member;
    });
    const applied: string | null = await ctx.runMutation(internal.sync.begin, {
      snapshot,
      revision,
    });
    if (!applied) return null;
    const version = {
      name,
      sid,
      revision: applied,
      observedAt: snapshot.lastEventAt,
    };
    for (let i = 0; i < participants.length; i += 50) {
      const active = await ctx.runMutation(internal.sync.upsert, {
        ...version,
        participants: participants.slice(i, i + 50),
      });
      if (!active) return null;
    }
    // Keep the provider list in this action. Passing the entire array to
    // each mutation can exceed Convex's array limit in large rooms.
    const live = new Set(participants.map((p) => p.sid));
    let after = "";
    while (Date.now() - version.observedAt < sweepMs) {
      const page = await ctx.runQuery(internal.sync.members, {
        ...version,
        after,
      });
      const missing = page.filter((p) => !live.has(p.sid));
      if (missing.length) {
        await ctx.runMutation(internal.sync.removeMissing, {
          ...version,
          missing,
        });
      }
      if (page.length < 100) break;
      after = page[page.length - 1].identity;
    }
    return null;
  },
});

export const begin = internalMutation({
  args: { snapshot: room, revision: v.union(v.string(), v.null()) },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { snapshot, revision }) => {
    if (
      Date.now() - snapshot.lastEventAt >= sweepMs ||
      !(await readSettings(ctx)).autoReconcile
    )
      return null;
    const current = await getRoomByName(ctx, snapshot.name);
    if ((current?.lastEventId ?? null) !== revision) return null;
    // The revision was read after the queue wait. A webhook may already
    // have changed it since ListRooms, even with an older LiveKit timestamp.
    if (revision !== null) {
      const event = await ctx.db
        .query("events")
        .withIndex("by_eventId", (q) => q.eq("eventId", revision))
        .unique();
      if (event && event._creationTime >= snapshot.lastEventAt) return null;
    }
    if (current?.sid !== snapshot.sid) {
      // A room name can be reused between sweeps. Only replace a known
      // session when the remote session is provably newer.
      if (
        current &&
        (!snapshot.info.creationTime || snapshot.startedAt <= current.startedAt)
      )
        return null;
      await projectRoomEvent(ctx, "room_started", snapshot, undefined);
      const installed = await getRoomByName(ctx, snapshot.name);
      return installed?.sid === snapshot.sid ? installed.lastEventId : null;
    }
    if (current.lastEventAt > snapshot.lastEventAt) return null;
    if (
      JSON.stringify(convexToJson(current.info)) !==
      JSON.stringify(convexToJson(snapshot.info))
    )
      await ctx.db.patch("activeRooms", current._id, { info: snapshot.info });
    return current.lastEventId;
  },
});

const version = {
  name: v.string(),
  sid: v.string(),
  revision: v.string(),
  observedAt: v.number(),
};
async function currentSnapshot(
  ctx: QueryCtx,
  args: ObjectType<typeof version>,
) {
  if (!(await readSettings(ctx)).autoReconcile) return false;
  const current = await getRoomByName(ctx, args.name);
  return current?.sid === args.sid && current.lastEventId === args.revision;
}
export const upsert = internalMutation({
  args: { ...version, participants: v.array(participant) },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    if (
      Date.now() - args.observedAt >= sweepMs ||
      !(await currentSnapshot(ctx, args))
    )
      return false;
    for (const member of args.participants) {
      await projectParticipant(ctx, "participant_joined", member, true);
    }
    return true;
  },
});

const memberKey = v.object({
  _id: v.id("participants"),
  identity: v.string(),
  sid: v.string(),
});
export const members = internalQuery({
  args: { ...version, after: v.string() },
  returns: v.array(memberKey),
  handler: async (ctx, args) => {
    if (!(await currentSnapshot(ctx, args))) return [];
    const { name, sid, after } = args;
    const rows = await ctx.db
      .query("participants")
      .withIndex("by_roomName_and_roomSid_and_identity", (q) =>
        q.eq("roomName", name).eq("roomSid", sid).gt("identity", after),
      )
      .take(100);
    return rows.map(({ _id, identity, sid }) => ({ _id, identity, sid }));
  },
});

export const removeMissing = internalMutation({
  args: { ...version, missing: v.array(memberKey) },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (
      Date.now() - args.observedAt >= sweepMs ||
      !(await currentSnapshot(ctx, args))
    )
      return null;
    for (const candidate of args.missing) {
      const row = await ctx.db.get("participants", candidate._id);
      if (
        row?.roomName === args.name &&
        row.roomSid === args.sid &&
        row.sid === candidate.sid &&
        row.lastEventAt < args.observedAt - 60_000
      )
        await ctx.db.delete("participants", row._id);
    }
    return null;
  },
});
