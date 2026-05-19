import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const participantPermissionValidator = v.object({
  canSubscribe: v.optional(v.boolean()),
  canPublish: v.optional(v.boolean()),
  canPublishData: v.optional(v.boolean()),
  canPublishSources: v.optional(v.array(v.number())),
  canUpdateMetadata: v.optional(v.boolean()),
  hidden: v.optional(v.boolean()),
  recorder: v.optional(v.boolean()),
  agent: v.optional(v.boolean()),
});

export const roomInfoValidator = v.object({
  sid: v.string(),
  name: v.string(),
  emptyTimeout: v.optional(v.number()),
  departureTimeout: v.optional(v.number()),
  maxParticipants: v.optional(v.number()),
  creationTime: v.optional(v.number()),
  turnPassword: v.optional(v.string()),
  metadata: v.optional(v.string()),
  numParticipants: v.optional(v.number()),
  numPublishers: v.optional(v.number()),
  activeRecording: v.optional(v.boolean()),
});

export const trackInfoValidator = v.object({
  sid: v.string(),
  type: v.optional(v.number()),
  name: v.optional(v.string()),
  muted: v.optional(v.boolean()),
  width: v.optional(v.number()),
  height: v.optional(v.number()),
  simulcast: v.optional(v.boolean()),
  disableDtx: v.optional(v.boolean()),
  source: v.optional(v.number()),
  mimeType: v.optional(v.string()),
  mid: v.optional(v.string()),
  encryption: v.optional(v.number()),
  stream: v.optional(v.string()),
});

export default defineSchema({
  // One row per active LiveKit room. Replaced on room_started, removed on
  // room_finished. Keyed by room name so app queries can look up by name.
  rooms: defineTable({
    name: v.string(),
    sid: v.string(),
    info: roomInfoValidator,
    startedAt: v.number(),
    lastEventAt: v.number(),
  })
    .index("by_name", ["name"])
    .index("by_sid", ["sid"]),

  // One row per (room, identity) pair while the participant is connected.
  // Inserted on participant_joined, removed on participant_left.
  participants: defineTable({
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
  })
    .index("by_room_and_identity", ["roomName", "identity"])
    .index("by_room", ["roomName"])
    .index("by_identity", ["identity"]),

  // Append-only audit log of every webhook event LiveKit has delivered.
  // Useful for debugging, analytics, and reactive UIs that want a feed.
  events: defineTable({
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
  })
    .index("by_event_id", ["eventId"])
    .index("by_room", ["roomName"])
    .index("by_event_name", ["event"])
    .index("by_createdAt", ["createdAt"]),
});
