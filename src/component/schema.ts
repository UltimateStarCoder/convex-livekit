import { liveKitEvent } from "../event.js";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { mediaTables } from "./mediaSchema.js";
import { recordingTables } from "./recordingSchema.js";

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

export const eventFields = liveKitEvent.fields;

export const eventCallback = v.function({
  fnType: "mutation",
  args: { event: liveKitEvent },
  returns: v.null(),
});

export default defineSchema({
  ...mediaTables,
  ...recordingTables,
  settings: defineTable({
    retentionDays: v.number(),
    autoReconcile: v.boolean(),
    onEvent: v.optional(eventCallback),
  }),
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
    .index("by_egressId_and_event", ["egressId", "event"])
    .index("by_ingressId_and_event_and_createdAt_and_mediaStartedAt", [
      "ingressId",
      "event",
      "createdAt",
      "mediaStartedAt",
    ])
    .index("by_createdAt", ["createdAt"]),
});
