import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";

export const mediaKey = {
  kind: v.union(v.literal("egress"), v.literal("ingress")),
  id: v.string(),
};

const session = {
  ...mediaKey,
  status: v.string(),
  roomName: v.optional(v.string()),
  roomSid: v.optional(v.string()),
  participantIdentity: v.optional(v.string()),
  startedAt: v.optional(v.number()),
  updatedAt: v.optional(v.number()),
  endedAt: v.optional(v.number()),
};

export const mediaInfo = v.object(session);
export const mediaEventValidator = v.object({ ...session, ended: v.boolean() });
export const mediaSessionFields = { ...session, lastEventAt: v.number() };
export const mediaTables = {
  mediaSessions: defineTable(mediaSessionFields)
    .index("by_kind_and_id", ["kind", "id"])
    .index("by_roomName_and_lastEventAt", ["roomName", "lastEventAt"])
    .index("by_lastEventAt", ["lastEventAt"]),
};

const statuses = {
  egress: [
    "EGRESS_STARTING",
    "EGRESS_ACTIVE",
    "EGRESS_ENDING",
    "EGRESS_COMPLETE",
    "EGRESS_FAILED",
    "EGRESS_ABORTED",
    "EGRESS_LIMIT_REACHED",
  ],
  ingress: [
    "ENDPOINT_INACTIVE",
    "ENDPOINT_BUFFERING",
    "ENDPOINT_PUBLISHING",
    "ENDPOINT_ERROR",
    "ENDPOINT_COMPLETE",
  ],
};

function text(value: unknown) {
  return typeof value === "string" && value ? value : undefined;
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

// LiveKit returns nanoseconds as int64 decimal strings. Divide before converting.
function millis(value: unknown) {
  if (typeof value === "string" && /^\d{1,19}$/.test(value)) {
    const ms = Number(BigInt(value) / 1_000_000n);
    return ms || undefined;
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.floor(value / 1_000_000);
  }
  return undefined;
}

// Whitelist fields for both RPC results and webhooks. LiveKit's nested request,
// results and error strings may contain credentials or signed URLs.
export function summarizeMedia(
  kind: "ingress" | "egress",
  value: unknown,
): Infer<typeof mediaInfo> | undefined {
  const info = object(value);
  const id = text(kind === "egress" ? info.egressId : info.ingressId);
  if (!id) return undefined;
  const state = kind === "egress" ? info : object(info.state);
  const names = statuses[kind];
  const raw = state.status ?? 0;
  const status =
    typeof raw === "number"
      ? names[raw]
      : typeof raw === "string" && names.includes(raw)
        ? raw
        : undefined;
  return {
    kind,
    id,
    status: status ?? "UNKNOWN",
    roomName: text(info.roomName),
    roomSid: text(state.roomId),
    participantIdentity:
      text(info.participantIdentity) ??
      (kind === "egress" ? text(object(info.participant).identity) : undefined),
    startedAt: millis(state.startedAt),
    updatedAt: millis(state.updatedAt),
    endedAt: millis(state.endedAt),
  };
}

export function normalizeMediaEvent(
  raw: Record<string, unknown>,
): Infer<typeof mediaEventValidator> | undefined {
  const event = raw.event;
  const info =
    event === "egress_started" ||
    event === "egress_updated" ||
    event === "egress_ended"
      ? summarizeMedia("egress", raw.egressInfo)
      : event === "ingress_started" || event === "ingress_ended"
        ? summarizeMedia("ingress", raw.ingressInfo)
        : undefined;
  if (!info) return undefined;
  return {
    ...info,
    ended: event === "egress_ended" || event === "ingress_ended",
  };
}
