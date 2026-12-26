import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api.js";
import type { Doc, Id } from "./_generated/dataModel.js";
import {
  action,
  env,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server.js";
import { roomOptions, roomServiceRpc } from "./lk.js";
import { mintPlaybackToken } from "./playback.js";
import { recordingFields } from "./recordingSchema.js";

const key = { recordingId: v.id("recordings") };
const summary = v.object({
  _id: v.id("recordings"),
  _creationTime: v.number(),
  ...recordingFields,
});
const HOUR = 3600000;
const DAY = 24 * HOUR;
const maxSegments = 12000;
export const playlist = "index.m3u8";
export const segment = /^part_(\d{5})\.ts$/;

function view(row: Doc<"recordings">) {
  const {
    _id,
    _creationTime,
    roomName,
    roomSid,
    status,
    segmentCount,
    bytes,
    expiresAt,
  } = row;
  return {
    _id,
    _creationTime,
    roomName,
    roomSid,
    status,
    segmentCount,
    bytes,
    expiresAt,
  };
}

export const get = query({
  args: key,
  returns: v.union(summary, v.null()),
  handler: async (ctx, { recordingId }) => {
    const row = await ctx.db.get("recordings", recordingId);
    return row ? view(row) : null;
  },
});
export const list = query({
  args: { roomName: v.string(), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(summary),
  handler: async (ctx, { roomName, paginationOpts }) => {
    if (
      !Number.isSafeInteger(paginationOpts.numItems) ||
      paginationOpts.numItems < 1
    )
      throw new Error("Page size must be a positive integer");
    const result = await ctx.db
      .query("recordings")
      .withIndex("by_roomName", (q) => q.eq("roomName", roomName))
      .order("desc")
      .paginate({
        ...paginationOpts,
        numItems: Math.min(100, paginationOpts.numItems),
      });
    return { ...result, page: result.page.map(view) };
  },
});

function site() {
  const base = env.CONVEX_SITE_URL?.replace(/\/+$/, "");
  if (!base?.startsWith("https://"))
    throw new Error("Mount LiveKit at a public HTTPS httpPrefix");
  return base;
}

function randomCredential() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
export async function digest(data: string | ArrayBuffer) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    typeof data === "string" ? new TextEncoder().encode(data) : data,
  );
  return Array.from(new Uint8Array(hash), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}

export const reserve = internalMutation({
  args: {
    roomName: v.string(),
    retentionDays: v.number(),
    uploadHash: v.string(),
  },
  returns: v.id("recordings"),
  handler: async (ctx, { roomName, retentionDays, uploadHash }) => {
    const last = await ctx.db
      .query("recordings")
      .withIndex("by_roomName", (q) => q.eq("roomName", roomName))
      .order("desc")
      .first();
    if (last && (last.status === "pending" || last.status === "recording"))
      throw new Error("Recording already reserved");
    const expiresAt = Date.now() + retentionDays * DAY;
    const uploadUntil = Date.now() + 13 * HOUR;
    const recordingId = await ctx.db.insert("recordings", {
      roomName,
      uploadHash,
      uploadUntil,
      expiresAt,
      status: "pending",
      segmentCount: 0,
      bytes: 0,
    });
    const retention = await ctx.scheduler.runAt(
      expiresAt,
      internal.recordings.purge,
      {
        recordingId,
      },
    );
    const deadline = await ctx.scheduler.runAt(
      uploadUntil,
      internal.recordings.failIncomplete,
      {
        recordingId,
      },
    );
    // Schedule this in the reservation transaction, even if the caller is
    // interrupted before CreateRoom returns or the room SID is saved.
    const reservation = await ctx.scheduler.runAfter(
      180_000,
      internal.recordings.failIncomplete,
      {
        recordingId,
        onlyUnbound: true,
      },
    );
    await ctx.db.patch("recordings", recordingId, {
      cleanupJobs: [retention, deadline, reservation],
    });
    return recordingId;
  },
});

export const bind = internalMutation({
  args: { ...key, roomSid: v.string() },
  returns: v.null(),
  handler: async (ctx, { recordingId, roomSid }) => {
    const row = await ctx.db.get("recordings", recordingId);
    if (
      !row ||
      row.roomSid ||
      row.status === "failed" ||
      row.status === "deleting"
    )
      throw new Error("Recording reservation unavailable");
    await ctx.db.patch("recordings", recordingId, {
      roomSid,
      status: hasAllSegments(
        row.expected,
        row.segmentCount,
        row.first,
        row.last,
      )
        ? "ready"
        : row.status,
    });
    return null;
  },
});

export const failIncomplete = internalMutation({
  args: { ...key, onlyUnbound: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { recordingId, onlyUnbound }) => {
    const row = await ctx.db.get("recordings", recordingId);
    if (
      row &&
      (!onlyUnbound || !row.roomSid) &&
      (row.status === "pending" || row.status === "recording")
    ) {
      await ctx.db.patch("recordings", recordingId, {
        status: "failed",
        uploadHash: "",
      });
      await ctx.scheduler.runAfter(0, internal.recordings.discardPartial, {
        recordingId,
      });
    }
    return null;
  },
});

// Auto Egress is part of CreateRoom. A disconnected creator cannot interrupt
// capture, and a retried webhook can never start a second recording.
export const createRoom = action({
  args: {
    name: v.string(),
    consentConfirmed: v.literal(true),
    retentionDays: v.optional(v.number()),
    ...roomOptions,
  },
  returns: v.object({
    name: v.string(),
    sid: v.string(),
    recordingId: v.id("recordings"),
  }),
  handler: async (
    ctx,
    { name, retentionDays = 7, consentConfirmed, ...options },
  ): Promise<{ name: string; sid: string; recordingId: Id<"recordings"> }> => {
    if (!consentConfirmed || !name.trim())
      throw new Error("Recording requires consent and a new room name");
    if (
      !Number.isSafeInteger(retentionDays) ||
      retentionDays < 1 ||
      retentionDays > 365
    )
      throw new Error("Retention must be 1–365 days");
    const endpoint = site();
    const current = await roomServiceRpc<{ rooms?: unknown[] }>({
      method: "ListRooms",
      body: { names: [name] },
    });
    if (
      !current ||
      (current.rooms !== undefined && !Array.isArray(current.rooms))
    )
      throw new Error("Invalid LiveKit room list");
    if (current.rooms?.length)
      throw new Error("Use a new room name for automatic recording");
    const sessionToken = randomCredential();
    const recordingId = await ctx.runMutation(internal.recordings.reserve, {
      roomName: name,
      retentionDays,
      uploadHash: await digest(sessionToken),
    });
    const s3 = {
      endpoint,
      forcePathStyle: true,
      bucket: "recordings",
      region: "us-east-1",
      // These credentials exist solely for this upload. The HTTPS receiver
      // authenticates the per-recording session token, independently of AWS.
      accessKey: "convex-recorder",
      secret: randomCredential(),
      sessionToken,
    };
    const segments = {
      protocol: "HLS_PROTOCOL",
      filenamePrefix: recordingId + "/part",
      playlistName: playlist,
      segmentDuration: 4,
      filenameSuffix: "INDEX",
      disableManifest: true,
    };
    const room = await roomServiceRpc<{ name: string; sid: string }>({
      method: "CreateRoom",
      body: {
        ...options,
        name,
        egress: {
          roomEgress: {
            template: { layout: "grid" },
            outputs: [{ segments }],
            storage: { s3 },
          },
        },
      },
    });
    if (!room.sid || room.name !== name)
      throw new Error("Unexpected recording room");
    await ctx.runMutation(internal.recordings.bind, {
      recordingId,
      roomSid: room.sid,
    });
    return { name, sid: room.sid, recordingId };
  },
});

export const playback = action({
  args: { ...key, ttlSeconds: v.optional(v.number()) },
  returns: v.object({ url: v.string() }),
  handler: async (
    ctx,
    { recordingId, ttlSeconds = 900 },
  ): Promise<{ url: string }> => {
    const file = await ctx.runQuery(internal.recordings.readFile, {
      recordingId,
      file: playlist,
    });
    if (!file || Date.now() >= file.expiresAt)
      throw new Error("Recording unavailable");
    const token = await mintPlaybackToken(recordingId, ttlSeconds);
    return {
      url:
        site() +
        "/recordings/" +
        recordingId +
        "/" +
        playlist +
        "?token=" +
        token,
    };
  },
});

// Share a cache key across viewers. Actions compare the absolute expiration
// against their own clocks, even when the retention job is delayed.
export const readFile = internalQuery({
  args: { ...key, file: v.string() },
  returns: v.union(
    v.null(),
    v.object({ storageId: v.id("_storage"), expiresAt: v.number() }),
  ),
  handler: async (ctx, { recordingId, file }) => {
    const row = await ctx.db.get("recordings", recordingId);
    if (!row?.roomSid || row.status !== "ready") return null;
    const entry = await ctx.db
      .query("recordingFiles")
      .withIndex("by_recording_file", (q) =>
        q.eq("recordingId", recordingId).eq("file", file),
      )
      .unique();
    return entry
      ? { storageId: entry.storageId, expiresAt: row.expiresAt }
      : null;
  },
});

export const accept = internalQuery({
  args: { recordingId: v.string(), uploadHash: v.string(), now: v.number() },
  returns: v.boolean(),
  handler: async (ctx, { recordingId, uploadHash, now }) => {
    const id = ctx.db.normalizeId("recordings", recordingId);
    if (!id) return false;
    const row = await ctx.db.get("recordings", id);
    return (
      !!row &&
      row.uploadHash === uploadHash &&
      !!uploadHash &&
      row.uploadUntil > now &&
      row.status !== "deleting"
    );
  },
});

function hasAllSegments(
  expected: number | undefined,
  count: number,
  first: number | undefined,
  last: number | undefined,
) {
  return expected === count && first === 0 && last === count - 1;
}

export const store = internalMutation({
  args: {
    ...key,
    uploadHash: v.string(),
    file: v.string(),
    data: v.bytes(),
    digest: v.string(),
    expected: v.optional(v.number()),
  },
  returns: v.number(),
  handler: async (
    ctx,
    { recordingId, uploadHash, file, data, digest, expected },
  ) => {
    const row = await ctx.db.get("recordings", recordingId);
    if (
      !row ||
      row.status === "deleting" ||
      !uploadHash ||
      row.uploadHash !== uploadHash ||
      Date.now() >= row.uploadUntil
    )
      return 403;
    const existing = await ctx.db
      .query("recordingFiles")
      .withIndex("by_recording_file", (q) =>
        q.eq("recordingId", recordingId).eq("file", file),
      )
      .unique();
    if (existing) return existing.digest === digest ? 200 : 409;
    if (row.status === "ready") return 409;
    const isPlaylist = file === playlist;
    const index = segment.exec(file);
    if (
      isPlaylist
        ? !expected ||
          expected > maxSegments ||
          (row.last !== undefined && row.last >= expected)
        : !index || Number(index[1]) >= (row.expected ?? maxSegments)
    )
      return 400;
    const storageId = await ctx.storage.store(
      new Blob([data], {
        type: isPlaylist ? "application/vnd.apple.mpegurl" : "video/mp2t",
      }),
    );
    await ctx.db.insert("recordingFiles", {
      recordingId,
      file,
      storageId,
      digest,
    });
    const segmentCount = row.segmentCount + (isPlaylist ? 0 : 1);
    const count = expected ?? row.expected;
    const first = index
      ? Math.min(row.first ?? Infinity, Number(index[1]))
      : row.first;
    const last = index ? Math.max(row.last ?? -1, Number(index[1])) : row.last;
    const complete =
      row.roomSid && hasAllSegments(count, segmentCount, first, last);
    await ctx.db.patch("recordings", recordingId, {
      expected: count,
      segmentCount,
      first,
      last,
      bytes: row.bytes + data.byteLength,
      status: complete ? "ready" : "recording",
    });
    return 200;
  },
});

async function deleteBatch(ctx: MutationCtx, recordingId: Id<"recordings">) {
  const batch = await ctx.db
    .query("recordingFiles")
    .withIndex("by_recording_file", (q) => q.eq("recordingId", recordingId))
    .take(8);
  for (const entry of batch) {
    await ctx.storage.delete(entry.storageId);
    await ctx.db.delete("recordingFiles", entry._id);
  }
  return batch.length === 8;
}

export const discardPartial = internalMutation({
  args: key,
  returns: v.null(),
  handler: async (ctx, { recordingId }) => {
    const row = await ctx.db.get("recordings", recordingId);
    if (row?.status !== "failed") return null;
    if (await deleteBatch(ctx, recordingId))
      await ctx.scheduler.runAfter(0, internal.recordings.discardPartial, {
        recordingId,
      });
    else
      await ctx.db.patch("recordings", recordingId, {
        bytes: 0,
        segmentCount: 0,
      });
    return null;
  },
});

async function erase(ctx: MutationCtx, recordingId: Id<"recordings">) {
  const row = await ctx.db.get("recordings", recordingId);
  if (!row) return null;
  if (await deleteBatch(ctx, recordingId)) {
    if (row.status !== "deleting")
      await ctx.db.patch("recordings", recordingId, {
        status: "deleting",
        uploadHash: "",
      });
    await ctx.scheduler.runAfter(0, internal.recordings.purge, { recordingId });
  } else await ctx.db.delete("recordings", recordingId);
  return null;
}
export const purge = internalMutation({
  args: key,
  returns: v.null(),
  handler: (ctx, { recordingId }) => erase(ctx, recordingId),
});
export const remove = mutation({
  args: key,
  returns: v.null(),
  handler: async (ctx, { recordingId }) => {
    const row = await ctx.db.get("recordings", recordingId);
    if (!row || row.status === "deleting") return null;
    // Only an explicit deletion may cancel the retention job. A scheduled
    // purge must never cancel itself or its continuation.
    for (const id of [...(row.cleanupJobs ?? []), row.finishJob]) {
      if (!id) continue;
      const job = await ctx.db.system.get("_scheduled_functions", id);
      if (job?.state.kind === "pending") await ctx.scheduler.cancel(id);
    }
    return erase(ctx, recordingId);
  },
});
