import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api.js";
import { digest } from "./recordings.js";
import { initConvexTest } from "./setup.test.js";

type Backend = ReturnType<typeof initConvexTest>;
const start = Date.UTC(2026, 0, 1);
const index = "index.m3u8";
const part = (i: number) => "part_" + String(i).padStart(5, "0") + ".ts";

// Mark each synthetic transport packet with its room and segment number so a
// successful response from the wrong recording can't satisfy a playback test.
function packet(room: number, i: number) {
  const bytes = new Uint8Array(188);
  bytes.set([0x47, room, i >> 8, i & 255]);
  return bytes;
}

function playlist(count: number, complete = true) {
  const lines = [
    "#EXTM3U",
    "#EXT-X-VERSION:3",
    "#EXT-X-PLAYLIST-TYPE:EVENT",
    "#EXT-X-TARGETDURATION:4",
    "#EXT-X-MEDIA-SEQUENCE:0",
  ];
  for (let i = 0; i < count; i++) {
    const time = new Date(start + i * 3750).toISOString();
    lines.push("#EXT-X-PROGRAM-DATE-TIME:" + time, "#EXTINF:3.750,", part(i));
  }
  if (complete) lines.push("#EXT-X-ENDLIST");
  return lines.join("\n") + "\n";
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(start);
  vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function reserve(t: Backend, room: number) {
  const token = room.toString(16).padStart(64, "0");
  const recordingId = await t.mutation(internal.recordings.reserve, {
    roomName: "load-" + room,
    retentionDays: 1,
    uploadHash: await digest(token),
  });
  const key = { recordingId };
  await t.mutation(internal.recordings.bind, { ...key, roomSid: "RM_" + room });
  const root = "/recordings/" + recordingId + "/";
  const put = async (file: string, body: string | Uint8Array<ArrayBuffer>) =>
    (
      await t.fetch(root + file, {
        method: "PUT",
        body,
        headers: { "x-amz-security-token": token },
      })
    ).status;
  const play = async () =>
    new URL((await t.action(api.recordings.playback, key)).url);
  return {
    root,
    put,
    play,
    get: () => t.query(api.recordings.get, key),
    remove: () => t.mutation(api.recordings.remove, key),
    upload: (i: number) => put(part(i), packet(room, i)),
  };
}

async function expectEmpty(t: Backend) {
  await t.run(async (ctx) => {
    expect(await ctx.db.query("recordings").first()).toBeNull();
    expect(await ctx.db.query("recordingFiles").first()).toBeNull();
    expect(await ctx.db.system.query("_storage").first()).toBeNull();
  });
}

test("a 16-minute simulated recording survives playback renewal and multi-batch deletion", async () => {
  const t = initConvexTest();
  const room = await reserve(t, 1);
  const count = 256;
  for (let i = 0; i < count; i++) {
    vi.advanceTimersByTime(3750);
    if (i % 32 === 0) {
      await t.finishInProgressScheduledFunctions();
      expect(await room.put(index, playlist(i + 1, false))).toBe(200);
    }
    expect(await room.upload(i)).toBe(200);
  }
  const final = playlist(count);
  expect(await room.put(index, final)).toBe(200);
  expect(await room.get()).toMatchObject({
    status: "ready",
    segmentCount: count,
    bytes: count * 188 + final.length,
  });
  const original = await room.play();
  const contents = await (
    await t.fetch(original.pathname + original.search)
  ).text();
  const paths = contents.split("\n").filter((line) => line.startsWith("part_"));
  expect(paths).toEqual(
    Array.from({ length: count }, (_, i) => part(i) + original.search),
  );
  const last = room.root + paths[count - 1];
  expect((await t.fetch(last)).status).toBe(200);
  vi.advanceTimersByTime(900_000);
  expect((await t.fetch(last)).status).toBe(403);
  const renewed = room.root + part(count - 1) + (await room.play()).search;
  expect(new Uint8Array(await (await t.fetch(renewed)).arrayBuffer())).toEqual(
    packet(1, count - 1),
  );

  await room.remove();
  expect((await room.get())?.status).toBe("deleting");
  expect((await t.fetch(renewed)).status).toBe(403);
  // Only advance immediate cleanup jobs. The 24-hour retention job must not
  // hide errors in the remove path.
  for (let i = 0; i < count / 8; i++) {
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
  }
  await expectEmpty(t);
});

test("simultaneous uploads, retries and private playback stay isolated across 24 rooms", async () => {
  const t = initConvexTest();
  const rooms = await Promise.all(
    Array.from({ length: 24 }, (_, i) => reserve(t, i)),
  );
  const final = playlist(3);
  await Promise.all(
    rooms.map(async (room, i) => {
      const results = await Promise.all([
        room.upload(2),
        room.upload(0),
        room.upload(2),
        room.put(index, final),
      ]);
      expect(results).toEqual([200, 200, 200, 200]);
      expect(await room.get()).toMatchObject({
        status: "recording",
        segmentCount: 2,
      });
      expect(await room.put(part(2), packet(i + 1, 2))).toBe(409);
      expect(await room.upload(1)).toBe(200);
      expect(await room.get()).toMatchObject({
        status: "ready",
        segmentCount: 3,
        bytes: 3 * 188 + final.length,
      });
    }),
  );
  const links = await Promise.all(rooms.map((room) => room.play()));
  await Promise.all(
    rooms.map(async (room, i) => {
      const url = room.root + part(1);
      const other = links[(i + 1) % links.length];
      expect((await t.fetch(url + other.search)).status).toBe(403);
      const own = await t.fetch(url + links[i].search);
      expect(new Uint8Array(await own.arrayBuffer())).toEqual(packet(i, 1));
    }),
  );
  await Promise.all(
    rooms.filter((_, i) => i % 2 === 0).map((room) => room.remove()),
  );
  await Promise.all(
    links.map(async (link, i) => {
      const response = await t.fetch(link.pathname + link.search);
      expect(response.status).toBe(i % 2 === 0 ? 403 : 200);
    }),
  );
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  await expectEmpty(t);
});

test("the 12,000-segment playlist limit rejects overflow and a missing segment set times out", async () => {
  const t = initConvexTest();
  const room = await reserve(t, 1);
  const final = playlist(12000);
  expect(await room.put(index, playlist(12001))).toBe(400);
  expect(await room.upload(12000)).toBe(400);
  expect(await room.upload(11999)).toBe(200);
  expect(await room.put(index, final)).toBe(200);
  expect(await room.get()).toMatchObject({
    status: "recording",
    segmentCount: 1,
    bytes: 188 + final.length,
  });
  vi.advanceTimersByTime(13 * 3600_000);
  await t.finishInProgressScheduledFunctions();
  expect(await room.upload(0)).toBe(403);
  vi.advanceTimersByTime(1);
  await t.finishInProgressScheduledFunctions();
  expect(await room.get()).toMatchObject({
    status: "failed",
    bytes: 0,
    segmentCount: 0,
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  await expectEmpty(t);
});
