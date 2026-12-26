import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Protobuf JSON accepts both enum names and their numeric values.
const enumValue = v.union(v.number(), v.string());
const participantPermission = v.object({
  canSubscribe: v.optional(v.boolean()),
  canPublish: v.optional(v.boolean()),
  canPublishData: v.optional(v.boolean()),
  canPublishSources: v.optional(v.array(enumValue)),
  canUpdateMetadata: v.optional(v.boolean()),
  canSubscribeMetrics: v.optional(v.boolean()),
  canManageAgentSession: v.optional(v.boolean()),
  canReceiveSensitiveData: v.optional(v.array(enumValue)),
  hidden: v.optional(v.boolean()),
  recorder: v.optional(v.boolean()),
  agent: v.optional(v.boolean()),
});

export const roomFields = {
  name: v.string(),
  sid: v.string(),
  info: v.object({
    sid: v.string(),
    name: v.string(),
    emptyTimeout: v.optional(v.number()),
    departureTimeout: v.optional(v.number()),
    maxParticipants: v.optional(v.number()),
    creationTime: v.optional(v.number()),
    metadata: v.optional(v.string()),
    numParticipants: v.optional(v.number()),
    numPublishers: v.optional(v.number()),
    activeRecording: v.optional(v.boolean()),
  }),
  startedAt: v.number(),
  lastEventAt: v.number(),
  lastEventId: v.string(),
};

export const participantFields = {
  roomName: v.string(),
  roomSid: v.string(),
  identity: v.string(),
  sid: v.string(),
  name: v.optional(v.string()),
  state: v.optional(enumValue),
  metadata: v.optional(v.string()),
  attributes: v.optional(v.record(v.string(), v.string())),
  kind: v.optional(enumValue),
  permission: v.optional(participantPermission),
  joinedAt: v.number(),
  lastEventAt: v.number(),
};

// Only store identifiers in history. Raw webhooks can contain TURN passwords,
// stream keys, participant metadata and storage credentials.
export const eventFields = {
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
  jobId: v.optional(v.string()),
  dispatchId: v.optional(v.string()),
};

export default defineSchema({
  activeRooms: defineTable(roomFields).index("by_name", ["name"]),
  // Scope reads and deferred cleanup to a single incarnation of the room.
  participants: defineTable(participantFields).index(
    "by_roomName_and_roomSid_and_identity",
    ["roomName", "roomSid", "identity"],
  ),
  events: defineTable(eventFields)
    .index("by_eventId", ["eventId"])
    .index("by_roomName_and_createdAt", ["roomName", "createdAt"])
    .index("by_roomSid_and_event", ["roomSid", "event"])
    .index("by_participantSid_and_event", ["participantSid", "event"])
    .index("by_createdAt", ["createdAt"]),
});
