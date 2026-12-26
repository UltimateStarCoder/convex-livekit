import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server.js";
import { eventCallback } from "./schema.js";

export async function readSettings(ctx: QueryCtx) {
  return (
    (await ctx.db.query("settings").unique()) ?? {
      retentionDays: 7,
      autoReconcile: false,
      onEvent: undefined,
    }
  );
}

// Opt in to periodic project-wide reads. Components may share a LiveKit project
// and a token-only installation should never start importing rooms on its own.
export const configure = mutation({
  args: {
    retentionDays: v.optional(v.number()),
    autoReconcile: v.optional(v.boolean()),
    onEvent: v.optional(v.union(eventCallback, v.null())),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const current = await ctx.db.query("settings").unique();
    const days = args.retentionDays ?? current?.retentionDays ?? 7;
    if (!Number.isSafeInteger(days) || days < 1)
      throw new Error("retentionDays must be a positive integer");
    const settings = {
      retentionDays: days,
      autoReconcile: args.autoReconcile ?? current?.autoReconcile ?? false,
      onEvent:
        args.onEvent === null ? undefined : (args.onEvent ?? current?.onEvent),
    };
    if (current) await ctx.db.replace("settings", current._id, settings);
    else await ctx.db.insert("settings", settings);
    return null;
  },
});

export const get = query({
  args: {},
  returns: v.object({
    retentionDays: v.number(),
    autoReconcile: v.boolean(),
    hasCallback: v.boolean(),
  }),
  handler: async (ctx) => {
    const { retentionDays, autoReconcile, onEvent } = await readSettings(ctx);
    return { retentionDays, autoReconcile, hasCallback: !!onEvent };
  },
});
