import { v } from "convex/values";
import { internal } from "./_generated/api.js";
import {
  type MutationCtx,
  action,
  internalMutation,
  query,
} from "./_generated/server.js";
import { verifyWebhook } from "./lk.js";

const PURGE_BATCH = 200;

const eventDocValidator = v.object({
  _id: v.id("events"),
  _creationTime: v.number(),
  eventId: v.string(),
  event: v.string(),
  createdAt: v.number(),
  roomName: v.optional(v.string()),
  roomSid: v.optional(v.string()),
  participantIdentity: v.optional(v.string()),
  participantSid: v.optional(v.string()),
  trackSid: v.optional(v.string()),
  egressId: v.optional(v.string()),
  ingressId: v.optional(v.string()),
  payload: v.any(),
});

export const list = query({
  args: {
    roomName: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  returns: v.array(eventDocValidator),
  handler: async (ctx, args) => {
    const limit = args.limit ?? 100;
    if (args.roomName) {
      const roomName = args.roomName;
      return await ctx.db
        .query("events")
        .withIndex("by_room", (q) => q.eq("roomName", roomName))
        .order("desc")
        .take(limit);
    }
    return await ctx.db.query("events").order("desc").take(limit);
  },
});

export const ingest = action({
  args: {
    apiKey: v.string(),
    apiSecret: v.string(),
    body: v.string(),
    authHeader: v.string(),
  },
  returns: v.object({
    handled: v.boolean(),
    eventId: v.string(),
    event: v.string(),
    verified: v.boolean(),
    error: v.optional(v.string()),
  }),
  handler: async (ctx, args) => {
    let event;
    try {
      event = await verifyWebhook(
        args.apiKey,
        args.apiSecret,
        args.body,
        args.authHeader,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("[convex-livekit] webhook signature failed:", message);
      return {
        handled: false,
        eventId: "",
        event: "",
        verified: false,
        error: message,
      };
    }
    const result: { handled: boolean } = await ctx.runMutation(
      internal.events.handleEvent,
      { payload: event as unknown as Record<string, unknown> },
    );
    return {
      handled: result.handled,
      eventId: event.id ?? "",
      event: event.event ?? "",
      verified: true,
    };
  },
});

export const purge = internalMutation({
  args: { olderThanDays: v.number() },
  returns: v.object({ deleted: v.number(), more: v.boolean() }),
  handler: async (ctx, args) => {
    const cutoff = Date.now() - args.olderThanDays * 24 * 60 * 60 * 1000;
    const batch = await ctx.db
      .query("events")
      .withIndex("by_createdAt", (q) => q.lt("createdAt", cutoff))
      .take(PURGE_BATCH);
    for (const row of batch) {
      await ctx.db.delete("events", row._id);
    }
    const more = batch.length === PURGE_BATCH;
    if (more) {
      await ctx.scheduler.runAfter(0, internal.events.purge, {
        olderThanDays: args.olderThanDays,
      });
    }
    return { deleted: batch.length, more };
  },
});

export const handleEvent = internalMutation({
  args: { payload: v.any() },
  returns: v.object({ handled: v.boolean() }),
  handler: async (ctx, { payload }) => {
    const eventId: string = payload.id ?? "";
    const eventName: string = payload.event ?? "";
    const createdAt: number =
      typeof payload.createdAt === "number" ? payload.createdAt : Date.now();

    if (!eventId || !eventName) {
      return { handled: false };
    }

    const existing = await ctx.db
      .query("events")
      .withIndex("by_event_id", (q) => q.eq("eventId", eventId))
      .unique();
    if (existing) {
      return { handled: false };
    }

    const room = payload.room as
      | { sid?: string; name?: string; [k: string]: unknown }
      | undefined;
    const participant = payload.participant as
      | { sid?: string; identity?: string; [k: string]: unknown }
      | undefined;
    const track = payload.track as { sid?: string } | undefined;
    const egressInfo = payload.egressInfo as { egressId?: string } | undefined;
    const ingressInfo = payload.ingressInfo as
      | { ingressId?: string }
      | undefined;

    const nowMs = Date.now();

    switch (eventName) {
      case "room_started":
        if (room?.name) {
          await upsertRoom(ctx, room, nowMs);
        }
        break;
      case "room_finished":
        if (room?.name) {
          const existingRoom = await ctx.db
            .query("rooms")
            .withIndex("by_name", (q) => q.eq("name", room.name as string))
            .unique();
          if (existingRoom) {
            await ctx.db.delete("rooms", existingRoom._id);
          }
          // 200-row cap per webhook keeps us under mutation transaction
          // limits; reconcileRooms catches anything bigger.
          const lingering = await ctx.db
            .query("participants")
            .withIndex("by_room", (q) =>
              q.eq("roomName", room.name as string),
            )
            .take(200);
          for (const p of lingering) {
            await ctx.db.delete("participants", p._id);
          }
        }
        break;
      case "participant_joined":
        if (room?.name && participant?.identity) {
          await upsertParticipant(ctx, room, participant, nowMs);
        }
        break;
      case "participant_left":
      case "participant_connection_aborted":
        if (room?.name && participant?.identity) {
          const existingPart = await ctx.db
            .query("participants")
            .withIndex("by_room_and_identity", (q) =>
              q
                .eq("roomName", room.name as string)
                .eq("identity", participant.identity as string),
            )
            .unique();
          if (existingPart) {
            await ctx.db.delete("participants", existingPart._id);
          }
        }
        break;
      default:
        break;
    }

    await ctx.db.insert("events", {
      eventId,
      event: eventName,
      createdAt,
      roomName: room?.name,
      roomSid: room?.sid,
      participantIdentity: participant?.identity,
      participantSid: participant?.sid,
      trackSid: track?.sid,
      egressId: egressInfo?.egressId,
      ingressId: ingressInfo?.ingressId,
      payload,
    });

    return { handled: true };
  },
});

async function upsertRoom(
  ctx: MutationCtx,
  room: Record<string, unknown>,
  nowMs: number,
) {
  const info = sanitizeRoomInfo(room);
  const existing = await ctx.db
    .query("rooms")
    .withIndex("by_name", (q) => q.eq("name", info.name))
    .unique();
  if (existing) {
    await ctx.db.patch("rooms", existing._id, {
      sid: info.sid,
      info,
      lastEventAt: nowMs,
    });
    return;
  }
  await ctx.db.insert("rooms", {
    name: info.name,
    sid: info.sid,
    info,
    startedAt: nowMs,
    lastEventAt: nowMs,
  });
}

async function upsertParticipant(
  ctx: MutationCtx,
  room: Record<string, unknown>,
  participant: Record<string, unknown>,
  nowMs: number,
) {
  const roomName = String(room.name);
  const roomSid = String(room.sid ?? "");
  const identity = String(participant.identity);
  const sid = String(participant.sid ?? "");
  const existing = await ctx.db
    .query("participants")
    .withIndex("by_room_and_identity", (q) =>
      q.eq("roomName", roomName).eq("identity", identity),
    )
    .unique();
  const fields = {
    roomName,
    roomSid,
    identity,
    sid,
    name: typeof participant.name === "string" ? participant.name : undefined,
    state: typeof participant.state === "number" ? participant.state : undefined,
    metadata:
      typeof participant.metadata === "string"
        ? participant.metadata
        : undefined,
    attributes: sanitizeAttributes(participant.attributes),
    kind: typeof participant.kind === "number" ? participant.kind : undefined,
    permission: sanitizePermission(participant.permission),
    lastEventAt: nowMs,
  };
  if (existing) {
    await ctx.db.patch("participants", existing._id, fields);
    return;
  }
  await ctx.db.insert("participants", { ...fields, joinedAt: nowMs });
}

function sanitizeRoomInfo(room: Record<string, unknown>) {
  return {
    sid: String(room.sid ?? ""),
    name: String(room.name ?? ""),
    emptyTimeout: numberOrUndef(room.emptyTimeout),
    departureTimeout: numberOrUndef(room.departureTimeout),
    maxParticipants: numberOrUndef(room.maxParticipants),
    creationTime: numberOrUndef(room.creationTime),
    turnPassword: stringOrUndef(room.turnPassword),
    metadata: stringOrUndef(room.metadata),
    numParticipants: numberOrUndef(room.numParticipants),
    numPublishers: numberOrUndef(room.numPublishers),
    activeRecording:
      typeof room.activeRecording === "boolean"
        ? room.activeRecording
        : undefined,
  };
}

function sanitizeAttributes(
  v: unknown,
): Record<string, string> | undefined {
  if (v == null || typeof v !== "object") return undefined;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === "string") out[k] = val;
  }
  return Object.keys(out).length ? out : undefined;
}

function sanitizePermission(v: unknown) {
  if (v == null || typeof v !== "object") return undefined;
  const p = v as Record<string, unknown>;
  return {
    canSubscribe: boolOrUndef(p.canSubscribe),
    canPublish: boolOrUndef(p.canPublish),
    canPublishData: boolOrUndef(p.canPublishData),
    canPublishSources: Array.isArray(p.canPublishSources)
      ? (p.canPublishSources.filter((x) => typeof x === "number") as number[])
      : undefined,
    canUpdateMetadata: boolOrUndef(p.canUpdateMetadata),
    hidden: boolOrUndef(p.hidden),
    recorder: boolOrUndef(p.recorder),
    agent: boolOrUndef(p.agent),
  };
}

function numberOrUndef(v: unknown): number | undefined {
  if (typeof v === "number") return v;
  if (typeof v === "bigint") return Number(v);
  return undefined;
}
function stringOrUndef(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}
function boolOrUndef(v: unknown): boolean | undefined {
  return typeof v === "boolean" ? v : undefined;
}
