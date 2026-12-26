import { type Infer, v } from "convex/values";
import {
  action,
  env,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server.js";
import { listLimit } from "./limits.js";
import { liveKitRpc } from "./lk.js";
import {
  mediaEventValidator,
  mediaInfo,
  mediaKey,
  mediaSessionFields,
  summarizeMedia,
} from "./mediaSchema.js";

const sessionDoc = v.object({
  _id: v.id("mediaSessions"),
  _creationTime: v.number(),
  ...mediaSessionFields,
});

function findSession(ctx: QueryCtx, kind: "ingress" | "egress", id: string) {
  return ctx.db
    .query("mediaSessions")
    .withIndex("by_kind_and_id", (q) => q.eq("kind", kind).eq("id", id))
    .unique();
}

export const getMediaSession = query({
  args: mediaKey,
  returns: v.union(v.null(), sessionDoc),
  handler: (ctx, { kind, id }) => findSession(ctx, kind, id),
});

export const listMediaSessions = query({
  args: { roomName: v.optional(v.string()), limit: v.optional(v.number()) },
  returns: v.array(sessionDoc),
  handler: async (ctx, { roomName, limit }) => {
    const sessions = ctx.db.query("mediaSessions");
    const byTime =
      roomName === undefined
        ? sessions.withIndex("by_lastEventAt")
        : sessions.withIndex("by_roomName_and_lastEventAt", (q) =>
            q.eq("roomName", roomName),
          );
    return await byTime.order("desc").take(listLimit(limit, 100));
  },
});

export async function applyMediaEvent(
  ctx: MutationCtx,
  media: Infer<typeof mediaEventValidator>,
  createdAt: number,
) {
  const { ended, ...info } = media;
  const { kind, id } = info;
  const existing = await findSession(ctx, kind, id);
  if (existing) {
    // Egress IDs are unique. Ingress IDs can be reused for a later broadcast.
    // Compare like timestamps, since createdAt has only second precision.
    if (
      kind === "ingress" &&
      existing.startedAt &&
      info.startedAt &&
      existing.startedAt !== info.startedAt
    ) {
      if (existing.startedAt > info.startedAt) return;
    } else if (!ended || kind === "ingress") {
      const older =
        existing.updatedAt &&
        info.updatedAt &&
        existing.updatedAt !== info.updatedAt
          ? existing.updatedAt > info.updatedAt
          : existing.lastEventAt > createdAt;
      if (older) return;
    }
    if (ended) {
      await ctx.db.delete("mediaSessions", existing._id);
    } else {
      await ctx.db.replace("mediaSessions", existing._id, {
        ...info,
        lastEventAt: createdAt,
      });
    }
    return;
  }
  if (ended) return;
  // Keep terminal deliveries authoritative even when a start/update arrives later.
  const finished =
    kind === "egress"
      ? await ctx.db
          .query("events")
          .withIndex("by_egressId_and_event", (q) =>
            q.eq("egressId", id).eq("event", "egress_ended"),
          )
          .first()
      : await ctx.db
          .query("events")
          .withIndex(
            "by_ingressId_and_event_and_createdAt_and_mediaStartedAt",
            (q) =>
              q
                .eq("ingressId", id)
                .eq("event", "ingress_ended")
                .gte("createdAt", createdAt),
          )
          .order("desc")
          .first();
  // A reusable endpoint can begin another broadcast in the very same
  // webhook second. Only a strictly newer session start breaks that tie.
  const restarted =
    kind === "ingress" &&
    finished?.createdAt === createdAt &&
    finished.mediaStartedAt !== undefined &&
    info.startedAt !== undefined &&
    info.startedAt > finished.mediaStartedAt;
  if (!finished || restarted)
    await ctx.db.insert("mediaSessions", { ...info, lastEventAt: createdAt });
}

type Kind = "egress" | "ingress";
type Body = Record<string, unknown>;

function mediaRpc<T>(kind: Kind, method: string, body: Body, readOnly = false) {
  const egress = kind === "egress";
  return liveKitRpc<T>({
    service: egress ? "Egress" : "Ingress",
    video: egress ? { roomRecord: true } : { ingressAdmin: true },
    method,
    body,
    readOnly,
  });
}

function summary(kind: Kind, value: unknown) {
  const info = summarizeMedia(kind, value);
  if (!info) throw new Error("Invalid LiveKit media response");
  return info;
}

async function write(kind: Kind, method: string, body: Body) {
  return summary(kind, await mediaRpc(kind, method, body));
}

const listArgs = {
  roomName: v.optional(v.string()),
  pageToken: v.optional(v.string()),
};
const page = v.object({
  items: v.array(mediaInfo),
  nextPageToken: v.optional(v.string()),
});
async function list(kind: Kind, { pageToken, ...filters }: Body) {
  const response = await mediaRpc<{
    items?: unknown[];
    nextPageToken?: { token?: string };
  }>(
    kind,
    kind === "egress" ? "ListEgress" : "ListIngress",
    { ...filters, pageToken: pageToken ? { token: pageToken } : undefined },
    true,
  );
  return {
    items: (response.items ?? []).map((item) => summary(kind, item)),
    nextPageToken: response.nextPageToken?.token || undefined,
  };
}

export const listEgress = action({
  args: { ...listArgs, active: v.optional(v.boolean()) },
  returns: page,
  handler: (_ctx, args) => list("egress", args),
});
export const listIngress = action({
  args: listArgs,
  returns: page,
  handler: (_ctx, args) => list("ingress", args),
});

const egressKey = { egressId: v.string() };
const ingressKey = { ingressId: v.string() };
async function lookup(kind: Kind, id: string) {
  if (!id.trim()) throw new Error("Media ID required");
  const result = await list(
    kind,
    kind === "ingress" ? { ingressId: id } : { egressId: id },
  );
  return result.items.find((item) => item.id === id) ?? null;
}
export const getEgress = action({
  args: egressKey,
  returns: v.union(v.null(), mediaInfo),
  handler: (_ctx, { egressId }) => lookup("egress", egressId),
});
export const getIngress = action({
  args: ingressKey,
  returns: v.union(v.null(), mediaInfo),
  handler: (_ctx, { ingressId }) => lookup("ingress", ingressId),
});

const directFile = v.object({
  filepath: v.string(),
  s3: v.optional(v.object({ bucket: v.string(), region: v.string() })),
});
const outputs = {
  file: v.optional(
    v.object({
      ...directFile.fields,
      fileType: v.optional(
        v.union(v.literal("MP4"), v.literal("OGG"), v.literal("MP3")),
      ),
    }),
  ),
  streamUrls: v.optional(v.array(v.string())),
};

function checkStreamUrls(urls: string[]) {
  if (urls.some((url) => !/^rtmps?:\/\/[^/\s]+\/\S+$/i.test(url))) {
    throw new Error("Expected RTMP or RTMPS destinations");
  }
}

function fileOutput(file: Infer<typeof directFile>) {
  if (!file.filepath.trim()) throw new Error("A file path is required");
  let s3;
  if (file.s3) {
    if (
      !/^[a-z0-9.-]+$/.test(file.s3.bucket) ||
      !/^[a-z0-9-]+$/.test(file.s3.region)
    ) {
      throw new Error("Invalid S3 destination");
    }
    const accessKey = env.LIVEKIT_S3_ACCESS_KEY;
    const secret = env.LIVEKIT_S3_SECRET;
    const sessionToken = env.LIVEKIT_S3_SESSION_TOKEN;
    if (!!accessKey !== !!secret || (sessionToken && !secret))
      throw new Error("Incomplete S3 credentials");
    s3 = { ...file.s3, accessKey, secret, sessionToken };
  }
  return { ...file, s3 };
}

function outputOptions(
  file: Infer<typeof outputs.file>,
  streamUrls: string[] = [],
) {
  if (!file && !streamUrls.length)
    throw new Error("Provide a file or streamUrls");
  checkStreamUrls(streamUrls);
  return {
    fileOutputs: file ? [fileOutput(file)] : undefined,
    streamOutputs: streamUrls.length
      ? [{ protocol: "RTMP", urls: streamUrls }]
      : undefined,
  };
}

export const startRoomCompositeEgress = action({
  args: {
    roomName: v.string(),
    layout: v.optional(v.string()),
    audioOnly: v.optional(v.boolean()),
    videoOnly: v.optional(v.boolean()),
    ...outputs,
  },
  returns: mediaInfo,
  handler: (_ctx, { file, streamUrls, ...room }) => {
    if (room.audioOnly && room.videoOnly)
      throw new Error("Choose audio only or video only");
    return write("egress", "StartRoomCompositeEgress", {
      ...room,
      ...outputOptions(file, streamUrls),
    });
  },
});

export const startParticipantEgress = action({
  args: {
    roomName: v.string(),
    identity: v.string(),
    screenShare: v.optional(v.boolean()),
    ...outputs,
  },
  returns: mediaInfo,
  handler: (_ctx, { file, streamUrls, ...participant }) =>
    write("egress", "StartParticipantEgress", {
      ...participant,
      ...outputOptions(file, streamUrls),
    }),
});

export const startTrackCompositeEgress = action({
  args: {
    roomName: v.string(),
    audioTrackId: v.optional(v.string()),
    videoTrackId: v.optional(v.string()),
    ...outputs,
  },
  returns: mediaInfo,
  handler: (_ctx, { file, streamUrls, ...tracks }) => {
    if (!tracks.audioTrackId?.trim() && !tracks.videoTrackId?.trim())
      throw new Error("Provide an audio or video track ID");
    return write("egress", "StartTrackCompositeEgress", {
      ...tracks,
      ...outputOptions(file, streamUrls),
    });
  },
});

export const startTrackEgress = action({
  args: { roomName: v.string(), trackId: v.string(), file: directFile },
  returns: mediaInfo,
  handler: (_ctx, { file, ...track }) => {
    if (!track.trackId.trim()) throw new Error("Provide a track ID");
    return write("egress", "StartTrackEgress", {
      ...track,
      file: fileOutput(file),
    });
  },
});

export const startWebEgress = action({
  args: {
    url: v.string(),
    audioOnly: v.optional(v.boolean()),
    videoOnly: v.optional(v.boolean()),
    awaitStartSignal: v.optional(v.boolean()),
    ...outputs,
  },
  returns: mediaInfo,
  handler: (_ctx, { file, streamUrls, ...page }) => {
    if (page.audioOnly && page.videoOnly)
      throw new Error("Choose audio only or video only");
    let url;
    try {
      url = new URL(page.url);
    } catch {
      throw new Error("Expected a trusted HTTPS page URL");
    }
    if (url.protocol !== "https:" || url.username || url.password)
      throw new Error("Expected a trusted HTTPS page URL");
    return write("egress", "StartWebEgress", {
      ...page,
      ...outputOptions(file, streamUrls),
    });
  },
});

export const updateEgressLayout = action({
  args: { ...egressKey, layout: v.string() },
  returns: mediaInfo,
  handler: (_ctx, args) => write("egress", "UpdateLayout", args),
});

export const updateEgressStream = action({
  args: {
    ...egressKey,
    addOutputUrls: v.optional(v.array(v.string())),
    removeOutputUrls: v.optional(v.array(v.string())),
  },
  returns: mediaInfo,
  handler: (_ctx, args) => {
    const urls = [
      ...(args.addOutputUrls ?? []),
      ...(args.removeOutputUrls ?? []),
    ];
    if (!urls.length) throw new Error("Provide destinations to add or remove");
    checkStreamUrls(urls);
    return write("egress", "UpdateStream", args);
  },
});

export const stopEgress = action({
  args: egressKey,
  returns: mediaInfo,
  handler: (_ctx, args) => write("egress", "StopEgress", args),
});

const ingressOptions = {
  name: v.optional(v.string()),
  participantName: v.optional(v.string()),
  participantMetadata: v.optional(v.string()),
  enableTranscoding: v.optional(v.boolean()),
  enabled: v.optional(v.boolean()),
};
export const createIngress = action({
  args: {
    inputType: v.union(
      v.literal("RTMP_INPUT"),
      v.literal("WHIP_INPUT"),
      v.literal("URL_INPUT"),
    ),
    roomName: v.string(),
    participantIdentity: v.string(),
    url: v.optional(v.string()),
    ...ingressOptions,
  },
  returns: v.object({
    ...mediaInfo.fields,
    url: v.optional(v.string()),
    streamKey: v.optional(v.string()),
  }),
  handler: async (_ctx, args) => {
    if (!args.roomName.trim() || !args.participantIdentity.trim())
      throw new Error("Room and participant identity required");
    const pull = args.inputType === "URL_INPUT";
    if (
      pull
        ? !args.url || !/^https?:\/\/[^/\s]+/i.test(args.url)
        : args.url !== undefined
    ) {
      throw new Error("Supply an HTTP(S) source URL only for URL_INPUT");
    }
    const result = await mediaRpc<{ url?: string; streamKey?: string }>(
      "ingress",
      "CreateIngress",
      args,
    );
    // Only creation of a push endpoint returns encoder credentials to the caller.
    return {
      ...summary("ingress", result),
      ...(pull ? {} : { url: result.url, streamKey: result.streamKey }),
    };
  },
});

export const updateIngress = action({
  args: {
    ...ingressKey,
    ...ingressOptions,
    roomName: v.optional(v.string()),
    participantIdentity: v.optional(v.string()),
  },
  returns: mediaInfo,
  handler: (_ctx, args) => write("ingress", "UpdateIngress", args),
});

export const deleteIngress = action({
  args: ingressKey,
  returns: mediaInfo,
  handler: (_ctx, args) => write("ingress", "DeleteIngress", args),
});
