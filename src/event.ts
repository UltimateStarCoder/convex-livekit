import { type Infer, v } from "convex/values";

// Only store identifiers in history. Raw webhooks can contain TURN passwords,
// stream keys, participant metadata and storage credentials.
export const liveKitEvent = v.object({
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
  mediaStartedAt: v.optional(v.number()),
  jobId: v.optional(v.string()),
  dispatchId: v.optional(v.string()),
});

export type LiveKitEvent = Infer<typeof liveKitEvent>;
