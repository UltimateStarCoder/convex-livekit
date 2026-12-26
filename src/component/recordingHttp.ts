import type { Id } from "./_generated/dataModel.js";
import { internal } from "./_generated/api.js";
import { httpAction } from "./_generated/server.js";
import { digest, playlist, segment } from "./recordings.js";
import {
  parsePlaylist,
  rewritePlaylist,
  verifyPlaybackToken,
} from "./playback.js";

const denied = () =>
  new Response(null, {
    status: 403,
    headers: { "Cache-Control": "private, no-store" },
  });
function target(url: URL) {
  const match = /\/recordings\/([a-z0-9]{16,64})\/([^/]+)$/.exec(url.pathname);
  if (!match || (match[2] !== playlist && !segment.test(match[2]))) return null;
  return { recordingId: match[1] as Id<"recordings">, file: match[2] };
}

// A reverse proxy may report a reset (HTTP 520) if the handler finishes
// while a sized PUT is still in flight. Discard only bounded input, without
// collecting, hashing or persisting any of an unauthorized request's bytes.
async function rejectUpload(request: Request, limit: number) {
  const length = Number(request.headers.get("content-length"));
  if (
    request.body &&
    Number.isSafeInteger(length) &&
    length > 0 &&
    length <= limit
  ) {
    const reader = request.body.getReader();
    let remaining = length;
    try {
      while (remaining > 0) {
        const { value, done } = await reader.read();
        if (done) break;
        remaining -= value.byteLength;
      }
    } catch {
      // The sender may disconnect before the upload has finished.
    } finally {
      reader.releaseLock();
    }
  }
  return denied();
}

// Only the single-object PUT subset used by LiveKit HLS. Each job receives
// a scoped, high-entropy bearer credential in the S3 session-token header.
// No AWS keys are issued or accepted and this is not a general S3 server.
export const upload = httpAction(async (ctx, request) => {
  const dest = target(new URL(request.url));
  const token = request.headers.get("x-amz-security-token");
  if (!dest) return denied();
  const { recordingId, file } = dest;
  const limit = file === playlist ? 1024 * 1024 : 6 * 1024 * 1024;
  if (!token || !/^[0-9a-f]{64}$/.test(token))
    return rejectUpload(request, limit);
  const uploadHash = await digest(token);
  let allowed;
  try {
    allowed = await ctx.runQuery(internal.recordings.accept, {
      recordingId,
      uploadHash,
      now: Date.now(),
    });
  } catch {
    // Preserve LiveKit's retries for temporary database failures.
    return new Response(null, { status: 503, headers: { "Retry-After": "1" } });
  }
  if (!allowed) return rejectUpload(request, limit);
  const length = Number(request.headers.get("content-length"));
  if (!Number.isSafeInteger(length) || length < 0)
    return new Response(null, { status: 400 });
  if (length > limit) return new Response(null, { status: 413 });
  if (!request.body) return new Response(null, { status: 400 });
  const reader = request.body.getReader();
  // For sized PUTs, copy directly into a bounded buffer so we don't retain
  // the entire request twice while serializing it for the storage mutation.
  const sized = length ? new Uint8Array(length) : null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    const next = size + value.byteLength;
    if (next > limit || (sized && next > length)) {
      await reader.cancel();
      return new Response(null, { status: next > limit ? 413 : 400 });
    }
    if (sized) sized.set(value, size);
    else chunks.push(value);
    size = next;
  }
  if (!size || (length && length !== size))
    return new Response(null, { status: 400 });
  const bytes = sized ?? new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  chunks.length = 0;
  const hash = await digest(bytes.buffer);
  const response = (status: number) =>
    new Response(null, {
      status,
      headers: status === 200 ? { ETag: '"' + hash + '"' } : {},
    });
  let expected;
  if (file === playlist) {
    try {
      const { segments, complete } = parsePlaylist(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      );
      // Egress uploads a growing playlist. Only store its final version.
      if (!complete) return response(200);
      if (
        !segments.length ||
        segments.some(
          (s, i) => s !== "part_" + String(i).padStart(5, "0") + ".ts",
        )
      )
        return response(400);
      expected = segments.length;
    } catch {
      return response(400);
    }
  } else if (bytes[0] !== 0x47 || bytes.length % 188 !== 0)
    return response(400);
  return response(
    await ctx.runMutation(internal.recordings.store, {
      recordingId,
      file,
      uploadHash,
      data: bytes.buffer,
      digest: hash,
      expected,
    }),
  );
});

export const download = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const dest = target(url);
  const token = url.searchParams.get("token");
  if (
    !dest ||
    !token ||
    token.length > 2048 ||
    !(await verifyPlaybackToken(dest.recordingId, token))
  )
    return denied();
  const file = await ctx.runQuery(internal.recordings.readFile, dest);
  if (!file || Date.now() >= file.expiresAt) return denied();
  const blob = await ctx.storage.get(file.storageId);
  if (!blob) return denied();
  const isPlaylist = dest.file === playlist;
  const body = isPlaylist ? rewritePlaylist(await blob.text(), token) : blob;
  return new Response(body, {
    headers: {
      "Content-Type": isPlaylist
        ? "application/vnd.apple.mpegurl"
        : "video/mp2t",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
