import { SignJWT, jwtVerify } from "jose";
import { env } from "./_generated/server.js";

// Allow only the tags emitted for plain MPEG-TS media. Unknown extensions
// can cause a player to fetch a key, another playlist or a remote resource.
const segment = /^part[_-]?[0-9]+\.ts$/;
const segmentLines = new RegExp(segment.source, "gm");
const tags = [
  /^#EXT-X-(?:VERSION|TARGETDURATION|MEDIA-SEQUENCE|DISCONTINUITY-SEQUENCE):[0-9]+$/,
  /^#EXT-X-PLAYLIST-TYPE:(?:EVENT|VOD)$/,
  /^#EXT-X-ALLOW-CACHE:NO$/,
  /^#EXT-X-(?:INDEPENDENT-SEGMENTS|DISCONTINUITY)$/,
  /^#EXT-X-PROGRAM-DATE-TIME:\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/,
];

function invalidPlaylist(): never {
  throw new Error("Invalid LiveKit HLS playlist");
}

export function parsePlaylist(text: string) {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== "#EXTM3U") invalidPlaylist();
  const segments = new Set<string>();
  let complete = false;
  let pendingDuration = false;
  for (const line of lines.slice(1)) {
    if (!line) continue;
    if (complete) invalidPlaylist();
    if (segment.test(line)) {
      if (!pendingDuration || segments.has(line)) invalidPlaylist();
      segments.add(line);
      pendingDuration = false;
    } else if (/^#EXTINF:[0-9]+(?:\.[0-9]+)?,?$/.test(line)) {
      if (pendingDuration) invalidPlaylist();
      pendingDuration = true;
    } else if (line === "#EXT-X-ENDLIST") {
      if (!segments.size) invalidPlaylist();
      complete = true;
    } else if (!tags.some((tag) => tag.test(line))) {
      invalidPlaylist();
    }
  }
  if (pendingDuration) invalidPlaylist();
  return { segments: [...segments], complete };
}

export function rewritePlaylist(text: string, token: string) {
  parsePlaylist(text);
  const suffix = "?token=" + encodeURIComponent(token);
  // Match only media lines. The token is URL-encoded, so it cannot inject
  // replacement patterns such as $&. Leave all metadata and line endings intact.
  return text.replace(segmentLines, "$&" + suffix);
}

const audience = "convex-livekit:playback";
const purpose = "hls";
const algorithm = "HS256";
const tokenType = "convex-livekit-playback+jwt";

async function playbackKey() {
  // A distinct HMAC key prevents room tokens and playback tokens from being
  // accepted interchangeably, even if token claims happen to overlap.
  const encoder = new TextEncoder();
  const root = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.LIVEKIT_API_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(
    await crypto.subtle.sign(
      "HMAC",
      root,
      encoder.encode("convex-livekit/hls/playback-key/v1"),
    ),
  );
}

function validLifetime(seconds: number) {
  return Number.isSafeInteger(seconds) && seconds >= 30 && seconds <= 3600;
}

export async function mintPlaybackToken(
  id: string,
  ttlSeconds: number,
): Promise<string> {
  if (!id.trim()) throw new Error("A recording ID is required");
  if (!validLifetime(ttlSeconds))
    throw new Error("ttlSeconds must be an integer from 30 to 3600");
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ purpose })
    .setProtectedHeader({ alg: algorithm, typ: tokenType })
    .setAudience(audience)
    .setSubject(id)
    .setIssuedAt(now)
    .setNotBefore(now)
    .setExpirationTime(now + ttlSeconds)
    .sign(await playbackKey());
}

export async function verifyPlaybackToken(
  id: string,
  token: string,
): Promise<boolean> {
  if (!id.trim() || !token) return false;
  try {
    const { payload } = await jwtVerify(token, await playbackKey(), {
      algorithms: [algorithm],
      typ: tokenType,
      audience,
      subject: id,
      requiredClaims: ["iat", "nbf", "exp", "purpose"],
    });
    return (
      payload.purpose === purpose &&
      payload.nbf === payload.iat &&
      typeof payload.iat === "number" &&
      typeof payload.exp === "number" &&
      validLifetime(payload.exp - payload.iat)
    );
  } catch {
    return false;
  }
}
