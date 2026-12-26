import { defineTable } from "convex/server";
import { v } from "convex/values";

export const recordingFields = {
  roomName: v.string(),
  roomSid: v.optional(v.string()),
  status: v.union(
    v.literal("pending"),
    v.literal("recording"),
    v.literal("ready"),
    v.literal("failed"),
    v.literal("deleting"),
  ),
  segmentCount: v.number(),
  bytes: v.number(),
  expiresAt: v.number(),
};

export const recordingTables = {
  recordings: defineTable({
    ...recordingFields,
    uploadHash: v.string(),
    uploadUntil: v.number(),
    cleanupJobs: v.optional(v.array(v.id("_scheduled_functions"))),
    finishJob: v.optional(v.id("_scheduled_functions")),
    expected: v.optional(v.number()),
    first: v.optional(v.number()),
    last: v.optional(v.number()),
  })
    .index("by_roomName", ["roomName"])
    .index("by_roomSid", ["roomSid"]),
  recordingFiles: defineTable({
    recordingId: v.id("recordings"),
    file: v.string(),
    storageId: v.id("_storage"),
    digest: v.string(),
  }).index("by_recording_file", ["recordingId", "file"]),
};
