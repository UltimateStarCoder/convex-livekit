import { v } from "convex/values";
import { AccessToken, TrackSource } from "livekit-server-sdk";
import { action } from "./_generated/server.js";

const SOURCE_BY_NAME: Record<string, TrackSource> = {
  camera: TrackSource.CAMERA,
  microphone: TrackSource.MICROPHONE,
  screen_share: TrackSource.SCREEN_SHARE,
  screen_share_audio: TrackSource.SCREEN_SHARE_AUDIO,
  unknown: TrackSource.UNKNOWN,
};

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

    const at = new AccessToken(args.apiKey, args.apiSecret, {
      identity: args.identity,
      name: args.name,
      metadata: args.metadata,
      attributes: args.attributes,
      ttl: ttlSeconds,
    });

    if (args.videoGrant) {
      const { canPublishSources, ...rest } = args.videoGrant;
      at.addGrant({
        ...rest,
        canPublishSources: canPublishSources
          ?.map((s) => SOURCE_BY_NAME[s.toLowerCase()])
          .filter((s): s is TrackSource => s !== undefined),
      });
    }

    if (args.agentDispatch && args.agentDispatch.length > 0) {
      at.roomConfig = {
        agents: args.agentDispatch.map((d) => ({
          agentName: d.agentName,
          metadata: d.metadata,
        })),
        ...(args.roomConfigRoomName ? { name: args.roomConfigRoomName } : {}),
      } as never;
    }

    const token = await at.toJwt();

    return {
      token,
      identity: args.identity,
      expiresAt: Math.floor(Date.now() / 1000) + ttlSeconds,
    };
  },
});
