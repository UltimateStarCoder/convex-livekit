import { decodeJwt, decodeProtectedHeader, jwtVerify, SignJWT } from "jose";
import { afterEach, expect, test, vi } from "vitest";
import {
  mintPlaybackToken,
  parsePlaylist,
  rewritePlaylist,
  verifyPlaybackToken,
} from "./playback.js";
import { testEnv } from "./setup.test.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const index = [
  "#EXTM3U",
  "#EXT-X-VERSION:4",
  "#EXT-X-PLAYLIST-TYPE:EVENT",
  "#EXT-X-ALLOW-CACHE:NO",
  "#EXT-X-TARGETDURATION:6",
  "#EXT-X-MEDIA-SEQUENCE:0",
  "#EXT-X-PROGRAM-DATE-TIME:2026-03-04T05:06:07.809Z",
  "#EXTINF:5.998,",
  "part_00000.ts",
  "#EXT-X-PROGRAM-DATE-TIME:2026-03-04T05:06:13Z",
  "#EXTINF:1.123,",
  "part_00001.ts",
].join("\n");

test("recognizes the LiveKit event index before and after finalization", () => {
  const segments = ["part_00000.ts", "part_00001.ts"];
  expect(parsePlaylist(index)).toEqual({ segments, complete: false });
  expect(parsePlaylist(index + "\n#EXT-X-ENDLIST\n")).toEqual({
    segments,
    complete: true,
  });
});

test("rewrites only segment lines, escaping the token and preserving CRLF", () => {
  const header = "#EXTM3U\r\n#EXT-X-PLAYLIST-TYPE:VOD\r\n";
  const names = ["part0.ts", "part_1.ts", "part-2.ts"];
  const duration = "#EXTINF:4.0,\r\n";
  const text = header + names.map((name) => duration + name).join("\r\n");
  expect(rewritePlaylist(text, "a+/&b=1")).toBe(
    header +
      names
        .map((name) => duration + name + "?token=a%2B%2F%26b%3D1")
        .join("\r\n"),
  );
});

test("replacement patterns inside a token cannot alter media paths", () => {
  const signed = rewritePlaylist(index, "$&$1$$");
  expect(signed).toBe(index.replaceAll(".ts", ".ts?token=%24%26%241%24%24"));
});

test.each([
  "part_00001.ts",
  "part_00002.ts",
  "#EXTINF:4.0,\npart_00001.ts",
  "part_00002.ts?token=other",
  "../part_00002.ts",
  "part_00002.ts#frag",
  "https://example.invalid/part_00002.ts",
  "//example.invalid/part_00002.ts",
  "part_%2f02.ts",
  "file.ts",
  "part-7.ts\rpart-8.ts",
  "part-7.ts\u2028part-8.ts",
  '#EXT-X-KEY:METHOD=AES-128,URI="other"',
  '#EXT-X-MAP:URI="init.mp4"',
  '#EXT-X-MEDIA:TYPE=AUDIO,URI="sound.m3u8"',
  "#EXT-X-STREAM-INF:BANDWIDTH=256000\npart_00003.ts",
  '#EXT-X-PRELOAD-HINT:TYPE=PART,URI="part_00003.ts"',
  '#EXT-X-RENDITION-REPORT:URI="other.m3u8"',
  '#EXT-X-UNKNOWN:URI="other"',
  "#EXTINF:4.000,",
  "#EXT-X-ENDLIST\npart_00002.ts",
])(
  "rejects unsupported playlist content %j before adding credentials",
  (line) => {
    const text = index + "\n" + line;
    expect(() => parsePlaylist(text)).toThrow("Invalid LiveKit HLS playlist");
    expect(() => rewritePlaylist(text, "private")).toThrow(
      "Invalid LiveKit HLS playlist",
    );
  },
);

test("rejects a missing header and an empty finalized playlist", () => {
  expect(() => parsePlaylist("part1.ts")).toThrow();
  expect(() => parsePlaylist("#EXTM3U\n#EXT-X-ENDLIST")).toThrow();
});

test.each([30, 3600])(
  "binds a %i second playback token to a single recording until expiration",
  async (ttl) => {
    vi.useFakeTimers();
    const now = Date.UTC(2026, 3, 4);
    vi.setSystemTime(now);
    const token = await mintPlaybackToken("recording-1", ttl);
    expect(await verifyPlaybackToken("recording-1", token)).toBe(true);
    expect(await verifyPlaybackToken("recording-2", token)).toBe(false);
    expect(await verifyPlaybackToken("recording-1", "bad")).toBe(false);
    vi.setSystemTime(now - 1000);
    expect(await verifyPlaybackToken("recording-1", token)).toBe(false);
    vi.setSystemTime(now + ttl * 1000);
    expect(await verifyPlaybackToken("recording-1", token)).toBe(false);
  },
);

test("LiveKit API and HLS playback signing keys stay separate", async () => {
  const token = await mintPlaybackToken("recording", 120);
  const secret = new TextEncoder().encode(testEnv.LIVEKIT_API_SECRET);
  const claims = decodeJwt(token);
  expect(claims).toMatchObject({
    aud: "convex-livekit:playback",
    purpose: "hls",
  });
  expect(decodeProtectedHeader(token).alg).toBe("HS256");
  await expect(jwtVerify(token, secret)).rejects.toThrow();
  const apiToken = await new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256", typ: "convex-livekit-playback+jwt" })
    .sign(secret);
  expect(await verifyPlaybackToken("recording", apiToken)).toBe(false);
  vi.stubEnv("LIVEKIT_API_SECRET", "rotated-development-secret-for-playback");
  expect(await verifyPlaybackToken("recording", token)).toBe(false);
});

test.each([29, 3601, 30.5, NaN, Infinity])(
  "rejects invalid lifetimes (%s)",
  async (ttl) => {
    await expect(mintPlaybackToken("recording", ttl)).rejects.toThrow(
      /ttlSeconds/,
    );
  },
);
