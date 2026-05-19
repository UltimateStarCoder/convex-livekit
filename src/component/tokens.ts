import { v } from "convex/values";
import { action } from "./_generated/server.js";
import { signAccessToken } from "./lk.js";

export const videoGrantValidator = v.object({
  room: v.optional(v.string()),
  roomJoin: v.optional(v.boolean()),
  roomList: v.optional(v.boolean()),
  roomRecord: v.optional(v.boolean()),
  roomAdmin: v.optional(v.boolean()),
  roomCreate: v.optional(v.boolean()),
  ingressAdmin: v.optional(v.boolean()),
  canPublish: v.optional(v.boolean()),
  canSubscribe: v.optional(v.boolean()),
  canPublishData: v.optional(v.boolean()),
  canPublishSources: v.optional(v.array(v.string())),
  canUpdateOwnMetadata: v.optional(v.boolean()),
  hidden: v.optional(v.boolean()),
  recorder: v.optional(v.boolean()),
  agent: v.optional(v.boolean()),
});

export const agentDispatchValidator = v.object({
  agentName: v.string(),
  metadata: v.optional(v.string()),
});

export const mint = action({
  args: {
    apiKey: v.string(),
    apiSecret: v.string(),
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
  }),
  handler: async (_ctx, args) => {
    const ttlSeconds = args.ttlSeconds ?? 6 * 60 * 60;
    const token = await signAccessToken({
      apiKey: args.apiKey,
      apiSecret: args.apiSecret,
      identity: args.identity,
      name: args.name,
      metadata: args.metadata,
      attributes: args.attributes,
      ttlSeconds,
      video: args.videoGrant,
      roomConfig:
        args.agentDispatch && args.agentDispatch.length > 0
          ? {
              agents: args.agentDispatch,
              ...(args.roomConfigRoomName
                ? { name: args.roomConfigRoomName }
                : {}),
            }
          : undefined,
    });
    return {
      token,
      identity: args.identity,
      expiresAt: Math.floor(Date.now() / 1000) + ttlSeconds,
    };
  },
});
