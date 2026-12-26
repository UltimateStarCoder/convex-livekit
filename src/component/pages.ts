import {
  type PaginationOptions,
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import { query } from "./_generated/server.js";
import { getRoomByName } from "./rooms.js";
import schema from "./schema.js";

function bounded(options: PaginationOptions) {
  if (!Number.isSafeInteger(options.numItems) || options.numItems <= 0)
    throw new Error("Page size must be a positive integer");
  return { ...options, numItems: Math.min(options.numItems, 500) };
}

export const rooms = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(schema.doc("activeRooms")),
  handler: (ctx, { paginationOpts }) =>
    ctx.db.query("activeRooms").order("desc").paginate(bounded(paginationOpts)),
});

export const participants = query({
  args: { roomName: v.string(), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(schema.doc("participants")),
  handler: async (ctx, { roomName, paginationOpts }) => {
    const options = bounded(paginationOpts);
    const room = await getRoomByName(ctx, roomName);
    if (!room) return { page: [], isDone: true, continueCursor: "" };
    return ctx.db
      .query("participants")
      .withIndex("by_roomName_and_roomSid_and_identity", (q) =>
        q.eq("roomName", roomName).eq("roomSid", room.sid),
      )
      .paginate(options);
  },
});

const scope = {
  roomName: v.optional(v.string()),
  paginationOpts: paginationOptsValidator,
};
export const events = query({
  args: scope,
  returns: paginationResultValidator(schema.doc("events")),
  handler: (ctx, { roomName, paginationOpts }) => {
    const events = ctx.db.query("events");
    const filtered =
      roomName === undefined
        ? events.withIndex("by_createdAt")
        : events.withIndex("by_roomName_and_createdAt", (q) =>
            q.eq("roomName", roomName),
          );
    return filtered.order("desc").paginate(bounded(paginationOpts));
  },
});

export const media = query({
  args: scope,
  returns: paginationResultValidator(schema.doc("mediaSessions")),
  handler: (ctx, { roomName, paginationOpts }) => {
    const media = ctx.db.query("mediaSessions");
    const filtered =
      roomName === undefined
        ? media.withIndex("by_lastEventAt")
        : media.withIndex("by_roomName_and_lastEventAt", (q) =>
            q.eq("roomName", roomName),
          );
    return filtered.order("desc").paginate(bounded(paginationOpts));
  },
});
