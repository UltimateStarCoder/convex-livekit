import { v } from "convex/values";
import { action, env } from "./_generated/server.js";
import {
  agentDispatchValidator,
  signAccessToken,
  videoGrantValidator,
} from "./lk.js";

export const mint = action({
  args: {
    identity: v.string(),
    name: v.optional(v.string()),
    metadata: v.optional(v.string()),
    attributes: v.optional(v.record(v.string(), v.string())),
    ttlSeconds: v.optional(v.number()),
    videoGrant: v.optional(videoGrantValidator),
    agentDispatch: v.optional(v.array(agentDispatchValidator)),
    roomConfigRoomName: v.optional(v.string()),
  },
  returns: v.object({
    token: v.string(),
    identity: v.string(),
    expiresAt: v.number(),
    url: v.string(),
  }),
  handler: async (_ctx, args) => {
    if (!args.identity.trim())
      throw new Error("A LiveKit identity is required");
    const { token, expiresAt } = await signAccessToken({
      identity: args.identity,
      name: args.name,
      metadata: args.metadata,
      attributes: args.attributes,
      ttlSeconds: args.ttlSeconds ?? 6 * 60 * 60,
      video: args.videoGrant,
      roomConfig:
        args.agentDispatch?.length || args.roomConfigRoomName
          ? { agents: args.agentDispatch, name: args.roomConfigRoomName }
          : undefined,
    });
    return { token, expiresAt, identity: args.identity, url: env.LIVEKIT_URL };
  },
});
