import {
  sanitizeAttributes,
  sanitizePermission,
  record,
  text,
  bool,
  number,
  enumValue,
} from "./sanitize.js";
import { convexToJson, type Infer, v } from "convex/values";
import { internal } from "./_generated/api.js";
import {
  type MutationCtx,
  internalMutation,
  query,
} from "./_generated/server.js";
import { applyMediaEvent } from "./media.js";
import { mediaEventValidator, normalizeMediaEvent } from "./mediaSchema.js";
import { readSettings } from "./settings.js";
import { listLimit } from "./limits.js";
import { eventFields, participantFields, roomFields } from "./schema.js";

const PURGE_BATCH = 200;
const PARTICIPANT_BATCH = 50;

export const list = query({
  args: {
    roomName: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  returns: v.array(
    v.object({
      _id: v.id("events"),
      _creationTime: v.number(),
      ...eventFields,
    }),
  ),
  handler: async (ctx, { roomName, limit }) => {
    const events = ctx.db.query("events");
    const byTime =
      roomName === undefined
        ? events.withIndex("by_createdAt")
        : events.withIndex("by_roomName_and_createdAt", (q) =>
            q.eq("roomName", roomName),
          );
    return await byTime.order("desc").take(listLimit(limit, 100));
  },
});

export const purge = internalMutation({
  args: { olderThanDays: v.optional(v.number()) },
  returns: v.object({ deleted: v.number(), more: v.boolean() }),
  handler: async (ctx, args) => {
    const days = args.olderThanDays ?? (await readSettings(ctx)).retentionDays;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const batch = await ctx.db
      .query("events")
      .withIndex("by_createdAt", (q) => q.lt("createdAt", cutoff))
      .take(PURGE_BATCH);
    for (const row of batch) {
      await ctx.db.delete("events", row._id);
    }
    const more = batch.length === PURGE_BATCH;
    if (more) {
      await ctx.scheduler.runAfter(0, internal.events.purge, args);
    }
    return { deleted: batch.length, more };
  },
});

async function clearParticipants(
  ctx: MutationCtx,
  roomName: string,
  roomSid: string,
): Promise<void> {
  const batch = await ctx.db
    .query("participants")
    .withIndex("by_roomName_and_roomSid_and_identity", (q) =>
      q.eq("roomName", roomName).eq("roomSid", roomSid),
    )
    .take(PARTICIPANT_BATCH);
  for (const participant of batch) {
    await ctx.db.delete("participants", participant._id);
  }
  if (batch.length === PARTICIPANT_BATCH) {
    await ctx.scheduler.runAfter(0, internal.events.clearParticipantsBatch, {
      roomName,
      roomSid,
    });
  }
}

export const clearParticipantsBatch = internalMutation({
  args: { roomName: v.string(), roomSid: v.string() },
  returns: v.null(),
  handler: async (ctx, { roomName, roomSid }) => {
    await clearParticipants(ctx, roomName, roomSid);
    return null;
  },
});

const normalizedEvent = v.object({
  ...eventFields,
  media: v.optional(mediaEventValidator),
  room: v.optional(v.object(roomFields)),
  participant: v.optional(v.object(participantFields)),
});
type NormalizedEvent = Infer<typeof normalizedEvent>;

export const handleEvent = internalMutation({
  args: { payload: normalizedEvent },
  returns: v.object({ handled: v.boolean() }),
  handler: async (ctx, { payload }) => {
    const { room, participant, media, ...event } = payload;
    const existing = await ctx.db
      .query("events")
      .withIndex("by_eventId", (q) => q.eq("eventId", event.eventId))
      .unique();
    if (existing) return { handled: false };

    if (room) {
      await projectRoomEvent(ctx, event.event, room, participant);
    }
    if (media) await applyMediaEvent(ctx, media, event.createdAt);
    await ctx.db.insert("events", event);
    const { onEvent } = await readSettings(ctx);
    if (onEvent) await ctx.scheduler.runAfter(0, onEvent, { event });
    return { handled: true };
  },
});

export async function projectRoomEvent(
  ctx: MutationCtx,
  event: string,
  room: NonNullable<NormalizedEvent["room"]>,
  participant: NormalizedEvent["participant"],
) {
  const current = await ctx.db
    .query("activeRooms")
    .withIndex("by_name", (q) => q.eq("name", room.name))
    .unique();
  if (event === "room_finished") {
    // Egress can deliver its last few objects after the room closes. Scope
    // the timeout to this session so a reused room name is never affected.
    const capture = await ctx.db
      .query("recordings")
      .withIndex("by_roomSid", (q) => q.eq("roomSid", room.sid))
      .first();
    if (
      capture &&
      !capture.finishJob &&
      (capture.status === "pending" || capture.status === "recording")
    ) {
      const finishJob = await ctx.scheduler.runAfter(
        180_000,
        internal.recordings.failIncomplete,
        {
          recordingId: capture._id,
        },
      );
      await ctx.db.patch("recordings", capture._id, { finishJob });
    }
    if (current?.sid === room.sid)
      await ctx.db.delete("activeRooms", current._id);
    await clearParticipants(ctx, room.name, room.sid);
    return;
  }

  // Never let an old webhook replace a newer session under the same name.
  if (current?.sid !== room.sid) {
    if (event !== "room_started" && event !== "participant_joined") return;
    if (current && room.startedAt < current.startedAt) return;
    // A join may arrive before room_started. Only replace an existing room
    // when the join carries an explicitly newer creation time.
    if (
      current &&
      event === "participant_joined" &&
      (!room.info.creationTime || room.startedAt === current.startedAt)
    ) {
      return;
    }
    const finished = await ctx.db
      .query("events")
      .withIndex("by_roomSid_and_event", (q) =>
        q.eq("roomSid", room.sid).eq("event", "room_finished"),
      )
      .first();
    if (finished) return;
  } else if (
    event === "room_started" &&
    room.lastEventAt <= current.lastEventAt
  ) {
    // A delayed initial snapshot must not reset same-second membership counts.
    return;
  }
  if (participant) {
    const changed = await projectParticipant(ctx, event, participant);
    if (!changed) return;
  }

  if (!current) {
    await ctx.db.insert("activeRooms", room);
  } else if (current.sid !== room.sid) {
    await clearParticipants(ctx, current.name, current.sid);
    await ctx.db.replace("activeRooms", current._id, room);
  } else {
    // Even an older participant event can change membership. Track the
    // applied event separately from LiveKit's second-resolution timestamp.
    await ctx.db.patch("activeRooms", current._id, {
      lastEventId: room.lastEventId,
      ...(room.lastEventAt >= current.lastEventAt
        ? { info: room.info, lastEventAt: room.lastEventAt }
        : {}),
    });
  }
}

export async function projectParticipant(
  ctx: MutationCtx,
  event: string,
  participant: NonNullable<NormalizedEvent["participant"]>,
  fromSnapshot = false,
) {
  const { roomName, roomSid, identity, sid } = participant;
  const current = await ctx.db
    .query("participants")
    .withIndex("by_roomName_and_roomSid_and_identity", (q) =>
      q
        .eq("roomName", roomName)
        .eq("roomSid", roomSid)
        .eq("identity", identity),
    )
    .unique();

  if (event !== "participant_joined") {
    if (current?.sid !== sid) return false;
    await ctx.db.delete("participants", current._id);
    return true;
  }
  // Prefer the actual join time. If LiveKit only supplies whole seconds,
  // use the webhook timestamp to order reconnects sharing that second.
  if (
    current &&
    (participant.joinedAt < current.joinedAt ||
      (participant.joinedAt === current.joinedAt &&
        participant.lastEventAt < current.lastEventAt))
  )
    return false;
  if (fromSnapshot && current?.sid === sid) {
    // A fresh read is not a new webhook. Avoid writing the same participant
    // every ten minutes and invalidating subscriptions in quiet rooms.
    const { _id, _creationTime, ...stored } = current;
    const updated = {
      ...participant,
      joinedAt: current.joinedAt,
      lastEventAt: current.lastEventAt,
    };
    if (
      JSON.stringify(convexToJson(stored)) !==
      JSON.stringify(convexToJson(updated))
    )
      await ctx.db.replace("participants", _id, updated);
    return true;
  }
  for (const end of participantEndEvents) {
    const closed = await ctx.db
      .query("events")
      .withIndex("by_participantSid_and_event", (q) =>
        q.eq("participantSid", sid).eq("event", end),
      )
      .first();
    if (closed) return false;
  }
  if (current) {
    await ctx.db.replace("participants", current._id, participant);
  } else {
    await ctx.db.insert("participants", participant);
  }
  return true;
}

const participantEndEvents = [
  "participant_left",
  "participant_connection_aborted",
];

// Select known fields before crossing the HTTP action -> mutation boundary.
// Protobuf JSON encodes 64-bit timestamps as decimal strings. All projection
// times use Unix milliseconds, including the timestamp used for retention.
export function normalizeEvent(input: unknown): NormalizedEvent | null {
  const raw = record(input);
  const eventId = text(raw.id);
  const event = text(raw.event);
  const createdAt = timestamp(undefined, raw.createdAt);
  if (!eventId || !event || !createdAt) return null;

  const room = record(raw.room);
  const participant = record(raw.participant);
  const egress = record(raw.egressInfo);
  const ingress = record(raw.ingressInfo);
  const job = record(raw.job);
  const jobRoom = record(job.room);
  const media = normalizeMediaEvent(raw);
  const payload: NormalizedEvent = {
    media,
    mediaStartedAt: media?.startedAt,
    eventId,
    event,
    createdAt,
    roomName:
      text(room.name) ??
      text(jobRoom.name) ??
      text(egress.roomName) ??
      text(ingress.roomName),
    roomSid:
      text(room.sid) ??
      text(jobRoom.sid) ??
      text(egress.roomId) ??
      text(record(ingress.state).roomId),
    participantIdentity:
      text(participant.identity) ?? text(ingress.participantIdentity),
    participantSid: text(participant.sid),
    trackSid: text(record(raw.track).sid),
    egressId: text(egress.egressId),
    ingressId: text(ingress.ingressId),
    jobId: text(job.id),
    dispatchId: text(job.dispatchId),
  };

  const participantEvent =
    event === "participant_joined" || participantEndEvents.includes(event);
  if (
    !participantEvent &&
    event !== "room_started" &&
    event !== "room_finished"
  ) {
    return payload;
  }

  const name = text(room.name);
  const sid = text(room.sid);
  if (!name || !sid) return null;
  const creationTime = timestamp(room.creationTimeMs, room.creationTime);
  payload.room = {
    name,
    sid,
    startedAt: creationTime ?? createdAt,
    lastEventAt: createdAt,
    lastEventId: eventId,
    info: {
      name,
      sid,
      creationTime,
      emptyTimeout: number(room.emptyTimeout),
      departureTimeout: number(room.departureTimeout),
      maxParticipants: number(room.maxParticipants),
      metadata: text(room.metadata),
      numParticipants: number(room.numParticipants),
      numPublishers: number(room.numPublishers),
      activeRecording: bool(room.activeRecording),
    },
  };
  if (participantEvent) {
    const identity = text(participant.identity);
    const participantSid = text(participant.sid);
    if (!identity || !participantSid) return null;
    payload.participant = {
      roomName: name,
      roomSid: sid,
      identity,
      sid: participantSid,
      name: text(participant.name),
      state: enumValue(participant.state),
      metadata: text(participant.metadata),
      attributes: sanitizeAttributes(participant.attributes),
      kind: enumValue(participant.kind),
      permission: sanitizePermission(participant.permission),
      joinedAt:
        timestamp(participant.joinedAtMs, participant.joinedAt) ?? createdAt,
      lastEventAt: createdAt,
    };
  }
  return payload;
}

function timestamp(ms: unknown, seconds: unknown): number | undefined {
  const numeric = (value: unknown) =>
    typeof value === "string" && /^\d+$/.test(value)
      ? Number(value)
      : number(value);
  const result = numeric(ms) || (numeric(seconds) ?? 0) * 1000;
  return Number.isSafeInteger(result) && result > 0 ? result : undefined;
}
