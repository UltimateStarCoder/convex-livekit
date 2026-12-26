import { convexToJson, v } from "convex/values";
import { internal } from "./_generated/api.js";
import {
  internalAction,
  internalMutation,
  internalQuery,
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
    const rooms = await listLiveRooms();
    const observedAt = Math.floor(Date.now() / 1000);
    for (const live of rooms) {
      const snapshot = normalizeEvent({
        event: "room_started",
        id: "sync:" + live.sid,
        createdAt: observedAt,
        room: live,
      })?.room;
      if (!snapshot) throw new Error("Invalid LiveKit room snapshot");
      await ctx.scheduler.runAfter(0, internal.sync.refresh, { snapshot });
    }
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
    for (let i = 0; i < participants.length; i += 50) {
      await ctx.runMutation(internal.sync.upsert, {
        name,
        sid,
        revision: applied,
        participants: participants.slice(i, i + 50),
      });
    }
    await ctx.runMutation(internal.sync.removeMissing, {
      name,
      sid,
      revision: applied,
      liveSids: participants.map((p) => p.sid),
      after: "",
      before: snapshot.lastEventAt - 60_000,
    });
    return null;
  },
});

export const begin = internalMutation({
  args: { snapshot: room, revision: v.union(v.string(), v.null()) },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { snapshot, revision }) => {
    const current = await getRoomByName(ctx, snapshot.name);
    if ((current?.lastEventId ?? null) !== revision) return null;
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

const version = { name: v.string(), sid: v.string(), revision: v.string() };
export const upsert = internalMutation({
  args: { ...version, participants: v.array(participant) },
  returns: v.null(),
  handler: async (ctx, { name, sid, revision, participants }) => {
    const current = await getRoomByName(ctx, name);
    if (current?.sid !== sid || current.lastEventId !== revision) return null;
    for (const member of participants) {
      await projectParticipant(ctx, "participant_joined", member, true);
    }
    return null;
  },
});

export const removeMissing = internalMutation({
  args: {
    ...version,
    liveSids: v.array(v.string()),
    after: v.string(),
    before: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { name, sid, revision, after, before } = args;
    const current = await getRoomByName(ctx, name);
    if (current?.sid !== sid || current.lastEventId !== revision) return null;
    const active = new Set(args.liveSids);
    const rows = await ctx.db
      .query("participants")
      .withIndex("by_roomName_and_roomSid_and_identity", (q) =>
        q.eq("roomName", name).eq("roomSid", sid).gt("identity", after),
      )
      .take(100);
    for (const row of rows) {
      if (row.lastEventAt < before && !active.has(row.sid))
        await ctx.db.delete("participants", row._id);
    }
    if (rows.length === 100)
      await ctx.scheduler.runAfter(0, internal.sync.removeMissing, {
        ...args,
        after: rows[rows.length - 1].identity,
      });
    return null;
  },
});
