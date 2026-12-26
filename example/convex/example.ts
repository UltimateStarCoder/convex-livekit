import type { Auth } from "convex/server";
import { v } from "convex/values";
import { LiveKit } from "convex-livekit";
import { components } from "./_generated/api.js";
import { action, env, query } from "./_generated/server.js";

const livekit = new LiveKit(components.convexLivekit);
// All signed-in demo users share this room. Never let a caller choose a room
// without first checking their access to it.
const roomName = "demo-room";

async function requireUser(ctx: { auth: Auth }) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not authenticated");
  return {
    identity,
    isAdmin: identity.tokenIdentifier === env.LIVEKIT_DEMO_ADMIN,
  };
}

async function requireAdmin(ctx: { auth: Auth }) {
  const { isAdmin } = await requireUser(ctx);
  if (!isAdmin) throw new Error("Administrator access required");
}

export const joinRoom = action({
  args: {},
  returns: v.object({
    token: v.string(),
    identity: v.string(),
    expiresAt: v.number(),
    url: v.string(),
  }),
  handler: async (ctx) => {
    const { identity } = await requireUser(ctx);
    return livekit.mintToken(ctx, {
      identity: identity.tokenIdentifier,
      name: identity.name,
      ttlSeconds: 600,
      grant: {
        room: roomName,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      },
    });
  },
});

export const watchRoom = query({
  args: {},
  returns: v.object({
    roomName: v.string(),
    active: v.boolean(),
    isAdmin: v.boolean(),
    participants: v.array(
      v.object({
        sid: v.string(),
        name: v.optional(v.string()),
        joinedAt: v.number(),
        identity: v.optional(v.string()),
      }),
    ),
  }),
  handler: async (ctx) => {
    const { isAdmin } = await requireUser(ctx);
    const [room, participants] = await Promise.all([
      livekit.getRoom(ctx, roomName),
      livekit.listParticipants(ctx, roomName),
    ]);
    return {
      roomName,
      active: room !== null,
      isAdmin,
      participants: participants
        .filter((participant) => isAdmin || !participant.permission?.hidden)
        .map(({ sid, name, joinedAt, identity }) => ({
          sid,
          name,
          joinedAt,
          identity: isAdmin ? identity : undefined,
        })),
    };
  },
});

export const listRoomEvents = query({
  args: {},
  returns: v.array(
    v.object({ eventId: v.string(), event: v.string(), createdAt: v.number() }),
  ),
  handler: async (ctx) => {
    await requireUser(ctx);
    const events = await livekit.listEvents(ctx, { roomName, limit: 20 });
    return events.map(({ eventId, event, createdAt }) => ({
      eventId,
      event,
      createdAt,
    }));
  },
});

export const kickParticipant = action({
  args: { identity: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    return livekit.removeParticipant(ctx, {
      roomName,
      identity: args.identity,
    });
  },
});

export const endRoom = action({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return livekit.deleteRoom(ctx, roomName);
  },
});
