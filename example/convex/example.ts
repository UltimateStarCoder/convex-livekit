import { Auth } from "convex/server";
import { v } from "convex/values";
import { LiveKit } from "convex-livekit";
import { components } from "./_generated/api.js";
import { action, query } from "./_generated/server.js";

const livekit = new LiveKit(components.convexLivekit);

async function requireAuth(ctx: { auth: Auth }) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new Error("Not authenticated");
  }
  return identity;
}

/**
 * Mint a join token. The user's LiveKit `identity` is derived from
 * `ctx.auth.getUserIdentity()` — never accept it as a function argument.
 */
export const joinRoom = action({
  args: { room: v.string() },
  returns: v.object({
    token: v.string(),
    identity: v.string(),
    expiresAt: v.number(),
    url: v.string(),
  }),
  handler: async (ctx, args) => {
    const identity = await requireAuth(ctx);
    const result = await livekit.mintToken(ctx, {
      identity: identity.tokenIdentifier,
      name: identity.name ?? undefined,
      grant: {
        room: args.room,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      },
    });
    const url = process.env.LIVEKIT_URL!;
    return { ...result, url };
  },
});

/** Reactive: who's in the room right now (powered by webhook ingestion). */
export const watchRoom = query({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    const room = await livekit.getRoom(ctx, args.name);
    const participants = await livekit.listParticipants(ctx, args.name);
    return { room, participants };
  },
});

export const listActiveRooms = query({
  args: {},
  handler: async (ctx) => {
    await requireAuth(ctx);
    return livekit.listRooms(ctx);
  },
});

export const listRoomEvents = query({
  args: { name: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    return livekit.listEvents(ctx, { roomName: args.name, limit: args.limit });
  },
});

/**
 * Admin: kick a participant. In a real app, gate this on a role check too
 * (e.g. is the caller the room owner or a moderator).
 */
export const kickParticipant = action({
  args: { room: v.string(), identity: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    await livekit.removeParticipant(ctx, {
      roomName: args.room,
      identity: args.identity,
    });
    return null;
  },
});

/** Admin: end the call for everyone. Same role-check warning applies. */
export const endRoom = action({
  args: { room: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    await livekit.deleteRoom(ctx, args.room);
    return null;
  },
});
