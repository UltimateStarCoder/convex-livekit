import { type Infer, v } from "convex/values";
import { action, query } from "./_generated/server.js";
import { listLimit } from "./limits.js";
import { roomServiceRpc } from "./lk.js";
import { getRoomByName } from "./rooms.js";
import { sanitizeAttributes, sanitizePermission } from "./sanitize.js";
import { participantFields } from "./schema.js";

const participantDocValidator = v.object({
  _id: v.id("participants"),
  _creationTime: v.number(),
  ...participantFields,
});

// Participants from a previous session can still be awaiting batch cleanup.
export const get = query({
  args: { roomName: v.string(), identity: v.string() },
  returns: v.union(v.null(), participantDocValidator),
  handler: async (ctx, args) => {
    const room = await getRoomByName(ctx, args.roomName);
    if (!room) return null;
    return await ctx.db
      .query("participants")
      .withIndex("by_roomName_and_roomSid_and_identity", (q) =>
        q
          .eq("roomName", room.name)
          .eq("roomSid", room.sid)
          .eq("identity", args.identity),
      )
      .unique();
  },
});

export const list = query({
  args: { roomName: v.string(), limit: v.optional(v.number()) },
  returns: v.array(participantDocValidator),
  handler: async (ctx, args) => {
    const limit = listLimit(args.limit, 200);
    const room = await getRoomByName(ctx, args.roomName);
    if (!room) return [];
    return await ctx.db
      .query("participants")
      .withIndex("by_roomName_and_roomSid_and_identity", (q) =>
        q.eq("roomName", room.name).eq("roomSid", room.sid),
      )
      .take(limit);
  },
});

const target = { roomName: v.string(), identity: v.string() };
const destination = { ...target, destinationRoom: v.string() };
const enumValue = v.union(v.number(), v.string());
const liveParticipant = v.object({
  sid: v.string(),
  identity: v.string(),
  name: participantFields.name,
  metadata: participantFields.metadata,
  attributes: participantFields.attributes,
  permission: participantFields.permission,
  state: participantFields.state,
  kind: participantFields.kind,
  joinedAt: v.optional(v.number()),
  tracks: v.array(
    v.object({
      sid: v.string(),
      name: v.optional(v.string()),
      type: v.optional(enumValue),
      source: v.optional(enumValue),
      muted: v.optional(v.boolean()),
      mimeType: v.optional(v.string()),
    }),
  ),
});

type Snapshot = Infer<typeof liveParticipant>;
type ParticipantInfo = Omit<Snapshot, "joinedAt" | "tracks"> & {
  joinedAt?: string | number;
  joinedAtMs?: string | number;
  tracks?: Snapshot["tracks"];
};

function snapshot(info: ParticipantInfo): Snapshot {
  if (!info?.sid || !info.identity)
    throw new Error("Invalid LiveKit participant");
  const { sid, identity, name, metadata, attributes, permission, state, kind } =
    info;
  const joinedAt = Number(info.joinedAtMs) || Number(info.joinedAt) * 1000;
  return {
    sid,
    identity,
    name,
    metadata,
    attributes: sanitizeAttributes(attributes),
    permission: sanitizePermission(permission),
    state,
    kind,
    joinedAt: Number.isSafeInteger(joinedAt) ? joinedAt : undefined,
    tracks: (info.tracks ?? []).map(
      ({ sid, name, type, source, muted, mimeType }) => ({
        sid,
        name,
        type,
        source,
        muted,
        mimeType,
      }),
    ),
  };
}

export const getLiveParticipant = action({
  args: target,
  returns: liveParticipant,
  handler: async (_ctx, { roomName, identity }) =>
    snapshot(
      await roomServiceRpc<ParticipantInfo>({
        method: "GetParticipant",
        body: { room: roomName, identity },
      }),
    ),
});

export const listLiveParticipants = action({
  args: { roomName: v.string() },
  returns: v.array(liveParticipant),
  handler: async (_ctx, { roomName }) => {
    const result = await roomServiceRpc<{ participants?: ParticipantInfo[] }>({
      method: "ListParticipants",
      body: { room: roomName },
    });
    return (result.participants ?? []).map(snapshot);
  },
});

export const moveParticipant = action({
  args: destination,
  returns: v.null(),
  handler: async (_ctx, { roomName, identity, destinationRoom }) => {
    await roomServiceRpc({
      method: "MoveParticipant",
      body: { room: roomName, identity, destinationRoom },
    });
    return null;
  },
});

export const forwardParticipant = action({
  args: destination,
  returns: v.null(),
  handler: async (_ctx, { roomName, identity, destinationRoom }) => {
    await roomServiceRpc({
      method: "ForwardParticipant",
      body: { room: roomName, identity, destinationRoom },
    });
    return null;
  },
});

export const updateSubscriptions = action({
  args: {
    ...target,
    subscribe: v.boolean(),
    trackSids: v.optional(v.array(v.string())),
    participantTracks: v.optional(
      v.array(
        v.object({
          participantSid: v.string(),
          trackSids: v.array(v.string()),
        }),
      ),
    ),
  },
  returns: v.null(),
  handler: async (_ctx, { roomName, ...args }) => {
    if (!args.trackSids?.length && !args.participantTracks?.length) {
      throw new Error("Provide trackSids or participantTracks");
    }
    await roomServiceRpc({
      method: "UpdateSubscriptions",
      body: { room: roomName, ...args },
    });
    return null;
  },
});

export const removeParticipant = action({
  args: { ...target, revokeTokenTs: v.optional(v.int64()) },
  returns: v.null(),
  handler: async (_ctx, args) => {
    await roomServiceRpc({
      method: "RemoveParticipant",
      body: {
        room: args.roomName,
        identity: args.identity,
        revokeTokenTs: args.revokeTokenTs?.toString(),
      },
    });
    return null;
  },
});

export const mutePublishedTrack = action({
  args: {
    roomName: v.string(),
    identity: v.string(),
    trackSid: v.string(),
    muted: v.boolean(),
  },
  returns: v.null(),
  handler: async (_ctx, { roomName, ...track }) => {
    await roomServiceRpc({
      method: "MutePublishedTrack",
      body: { room: roomName, ...track },
    });
    return null;
  },
});

export const updateParticipant = action({
  args: {
    roomName: v.string(),
    identity: v.string(),
    metadata: v.optional(v.string()),
    name: v.optional(v.string()),
    attributes: v.optional(v.record(v.string(), v.string())),
    permission: v.optional(
      v.object({
        canSubscribe: v.optional(v.boolean()),
        canPublish: v.optional(v.boolean()),
        canPublishData: v.optional(v.boolean()),
        canPublishSources: v.optional(
          v.array(
            v.union(
              v.literal("CAMERA"),
              v.literal("MICROPHONE"),
              v.literal("SCREEN_SHARE"),
              v.literal("SCREEN_SHARE_AUDIO"),
            ),
          ),
        ),
        canUpdateMetadata: v.optional(v.boolean()),
        canSubscribeMetrics: v.optional(v.boolean()),
        canManageAgentSession: v.optional(v.boolean()),
        canReceiveSensitiveData: v.optional(
          v.array(v.literal("SC_CALL_INPUT")),
        ),
        hidden: v.optional(v.boolean()),
      }),
    ),
  },
  returns: v.null(),
  handler: async (_ctx, { roomName, ...participant }) => {
    await roomServiceRpc({
      method: "UpdateParticipant",
      body: { room: roomName, ...participant },
    });
    return null;
  },
});
