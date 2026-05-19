import { v } from "convex/values";
import { LiveKit } from "convex-livekit";
import { components } from "./_generated/api.js";
import { action, mutation, query } from "./_generated/server.js";

const livekit = new LiveKit(components.convexLivekit);

/**
 * Mint a join token for an end user. In a real app, derive `identity` from
 * `ctx.auth.getUserIdentity()` instead of taking it as an argument.
 */
export const joinRoom = action({
  args: {
    room: v.string(),
    identity: v.string(),
    name: v.optional(v.string()),
  },
  returns: v.object({
    token: v.string(),
    identity: v.string(),
    expiresAt: v.number(),
    url: v.string(),
  }),
  handler: async (ctx, args) => {
    const result = await livekit.mintToken(ctx, {
      identity: args.identity,
      name: args.name,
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
    const room = await livekit.getRoom(ctx, args.name);
    const participants = await livekit.listParticipants(ctx, args.name);
    return { room, participants };
  },
});

export const listActiveRooms = query({
  args: {},
  handler: async (ctx) => livekit.listRooms(ctx),
});

export const listRoomEvents = query({
  args: { name: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) =>
    livekit.listEvents(ctx, { roomName: args.name, limit: args.limit }),
});

/** Server-side admin: kick a participant. */
export const kickParticipant = action({
  args: { room: v.string(), identity: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await livekit.removeParticipant(ctx, {
      roomName: args.room,
      identity: args.identity,
    });
    return null;
  },
});

/** Server-side admin: end the call for everyone. */
export const endRoom = action({
  args: { room: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await livekit.deleteRoom(ctx, args.room);
    return null;
  },
});

/**
 * Trivial mutation showing that you can mix component-backed state with
 * your own app tables — the example app schema is empty by default, so
 * this is here purely as a template hook.
 */
export const noop = mutation({
  args: {},
  returns: v.null(),
  handler: async () => null,
});
