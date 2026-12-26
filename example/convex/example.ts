import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import { LiveKit } from "convex-livekit";
import { components } from "./_generated/api.js";
import { action, env, query } from "./_generated/server.js";

const livekit = new LiveKit(components.convexLivekit);
// This opt-in gate is only for the example. Applications should authorize
// room membership with their own identities and access rules.
const roomName = "demo-room";
const access = { demoKey: v.string() };

function demoRole(key: string) {
  if (!key.trim()) return null;
  const { LIVEKIT_DEMO_KEY: member, LIVEKIT_DEMO_ADMIN_KEY: admin } = env;
  if (key === member) return "member";
  if (key === admin) return "admin";
  return null;
}

function requireAdmin(key: string) {
  if (demoRole(key) !== "admin")
    throw new Error("Administrator access required");
}

export const joinRoom = action({
  args: access,
  returns: v.object({
    token: v.string(),
    identity: v.string(),
    expiresAt: v.number(),
    url: v.string(),
  }),
  handler: async (ctx, { demoKey }) => {
    if (!demoRole(demoKey)) throw new Error("Demo access required");
    const identity = crypto.randomUUID();
    return livekit.mintToken(ctx, {
      identity,
      name: `Guest ${identity.slice(0, 8)}`,
      ttlSeconds: 600,
      grant: {
        room: roomName,
        roomJoin: true,
        canPublish: false,
        canSubscribe: false,
        canPublishData: false,
      },
    });
  },
});

export const watchRoom = query({
  args: access,
  returns: v.union(
    v.null(),
    v.object({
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
  ),
  handler: async (ctx, { demoKey }) => {
    const role = demoRole(demoKey);
    if (!role) return null;
    const isAdmin = role === "admin";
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
  args: { ...access, paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({ eventId: v.string(), event: v.string(), createdAt: v.number() }),
  ),
  handler: async (ctx, { demoKey, paginationOpts }) => {
    if (!demoRole(demoKey))
      return { page: [], isDone: true, continueCursor: "" };
    const events = await livekit.paginateEvents(ctx, {
      roomName,
      paginationOpts,
    });
    return {
      ...events,
      page: events.page.map(({ eventId, event, createdAt }) => ({
        eventId,
        event,
        createdAt,
      })),
    };
  },
});

export const kickParticipant = action({
  args: { ...access, identity: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    requireAdmin(args.demoKey);
    return livekit.removeParticipant(ctx, {
      roomName,
      identity: args.identity,
    });
  },
});

export const endRoom = action({
  args: access,
  returns: v.null(),
  handler: async (ctx, { demoKey }) => {
    requireAdmin(demoKey);
    return livekit.deleteRoom(ctx, roomName);
  },
});
