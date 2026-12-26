import { CreateRoomRequest } from "@livekit/protocol";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api.js";
import { initConvexTest } from "./setup.test.js";

const name = "recorded";
const args = { name, consentConfirmed: true as const, retentionDays: 1 };
const part = (i: number) => "part_" + String(i).padStart(5, "0") + ".ts";
const frame = (value = 0) =>
  new Uint8Array([0x47, ...new Array(187).fill(value)]);
const playlist = (n: number, end = true) =>
  "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXT-X-TARGETDURATION:4\n#EXT-X-MEDIA-SEQUENCE:0\n" +
  Array.from({ length: n }, (_, i) => "#EXTINF:4.0,\n" + part(i) + "\n").join(
    "",
  ) +
  (end ? "#EXT-X-ENDLIST\n" : "");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function setup() {
  vi.useFakeTimers();
  vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site/livekit/");
  const t = initConvexTest();
  const fetch = vi.fn(async (url: string, _options: RequestInit) =>
    url.endsWith("/ListRooms")
      ? Response.json({})
      : Response.json({ sid: "RM", name }),
  );
  vi.stubGlobal("fetch", fetch);
  const { recordingId } = await t.action(api.recordings.createRoom, args);
  const request = CreateRoomRequest.fromJson(
    JSON.parse(String(fetch.mock.calls[1][1].body)),
  );
  const config = request.egress!.roomEgress!;
  const s3 = config.storage!.provider;
  if (s3.case !== "s3") throw new Error("Expected automatic upload");
  const root = "/recordings/" + recordingId + "/";
  const put = (
    file: string,
    body: string | Uint8Array<ArrayBuffer>,
    token = s3.value.sessionToken,
  ) =>
    t.fetch(root + file, {
      method: "PUT",
      body,
      headers: { "x-amz-security-token": token },
    });
  const key = { recordingId };
  const get = () => t.query(api.recordings.get, key);
  const play = () => t.action(api.recordings.playback, key);
  return { t, key, config, s3: s3.value, put, get, play, root };
}

test("automatic capture uses per-room credentials, a mounted path and native room egress", async () => {
  const { t, key, config, s3, get, play } = await setup();
  expect(s3).toMatchObject({
    endpoint: "https://example.convex.site/livekit",
    forcePathStyle: true,
    bucket: "recordings",
  });
  expect(s3.sessionToken).toMatch(/^[a-f0-9]{64}$/);
  expect(config.outputs[0].config.case).toBe("segments");
  expect(config.outputs[0].config.value).toMatchObject({
    filenamePrefix: key.recordingId + "/part",
    segmentDuration: 4,
    disableManifest: true,
  });
  expect(await get()).toMatchObject({
    status: "pending",
    roomName: name,
    roomSid: "RM",
    bytes: 0,
  });
  const history = await t.query(api.recordings.list, {
    roomName: name,
    paginationOpts: { cursor: null, numItems: 10 },
  });
  expect(history.page).toEqual([await get()]);
  expect(JSON.stringify(history)).not.toContain(s3.sessionToken);
  expect(history.page[0]).not.toHaveProperty("uploadHash");
  await expect(play()).rejects.toThrow("unavailable");
  await expect(t.action(api.recordings.createRoom, args)).rejects.toThrow(
    "already reserved",
  );
});

test("uploads are scoped, idempotent and require a complete consecutive segment set", async () => {
  const { t, key, put, get, play, root } = await setup();
  expect((await put(part(0), frame(), "0".repeat(64))).status).toBe(403);
  expect((await put("other.ts", frame())).status).toBe(403);
  expect((await put(part(0), "invalid")).status).toBe(400);
  expect(
    (await put("index.m3u8", "#EXTM3U\nhttps://other.invalid")).status,
  ).toBe(400);
  expect((await put("index.m3u8", playlist(1, false))).status).toBe(200);
  expect((await put(part(1), frame())).status).toBe(200);
  expect((await put(part(1), frame())).status).toBe(200);
  expect((await put(part(1), frame(1))).status).toBe(409);
  // A stale final playlist must not permanently displace the correct one.
  expect((await put("index.m3u8", playlist(1))).status).toBe(400);
  expect((await put("index.m3u8", playlist(2))).status).toBe(200);
  expect(await get()).toMatchObject({ status: "recording", segmentCount: 1 });
  await expect(play()).rejects.toThrow("unavailable");
  expect((await put(part(0), frame())).status).toBe(200);
  expect(await get()).toMatchObject({ status: "ready", segmentCount: 2 });
  const { url } = await play();
  const index = root + "index.m3u8" + new URL(url).search;
  expect((await t.fetch(root + "index.m3u8")).status).toBe(403);
  const signed = (await (await t.fetch(index)).text())
    .split("\n")
    .find((x) => x.startsWith(part(0)))!;
  expect(signed).toContain("?token=");
  expect((await t.fetch(root + signed)).status).toBe(200);
  expect((await t.fetch(root + part(0))).status).toBe(403);
  await t.mutation(api.recordings.remove, key);
  expect((await t.fetch(root + signed)).status).toBe(403);
  expect(await get()).toBeNull();
  expect((await put(part(0), frame())).status).toBe(403);
  expect(await t.run((ctx) => ctx.db.system.query("_storage").take(1))).toEqual(
    [],
  );
});

test("retention denies a valid link even before the purge job executes", async () => {
  const { t, get, put, root, play } = await setup();
  await put(part(0), frame());
  await put("index.m3u8", playlist(1));
  const { expiresAt } = (await get())!;
  vi.setSystemTime(expiresAt - 30_000);
  const link = root + part(0) + new URL((await play()).url).search;
  expect((await t.fetch(link)).status).toBe(200);
  vi.setSystemTime(expiresAt);
  expect((await get())?.status).toBe("ready");
  expect((await t.fetch(link)).status).toBe(403);
  await expect(play()).rejects.toThrow("unavailable");
});

test("sized uploads reject truncated, oversized or trailing data without storing it", async () => {
  const { t, root, get, s3 } = await setup();
  const sized = async (length: number) =>
    (
      await t.fetch(root + part(0), {
        method: "PUT",
        headers: {
          "x-amz-security-token": s3.sessionToken,
          "content-length": String(length),
        },
        body: frame(),
      })
    ).status;
  expect(await sized(6 * 1024 * 1024 + 1)).toBe(413);
  expect(await sized(187)).toBe(400);
  expect(await sized(189)).toBe(400);
  expect((await get())?.bytes).toBe(0);
  expect(await sized(188)).toBe(200);
  expect((await get())?.bytes).toBe(188);
});

test("manual removal cancels only this recording's pending timers", async () => {
  const { t, key } = await setup();
  const other = await t.mutation(internal.recordings.reserve, {
    roomName: "other",
    retentionDays: 1,
    uploadHash: "other",
  });
  const jobs = (id: typeof other) =>
    t.run(async (ctx) => (await ctx.db.get("recordings", id))!.cleanupJobs!);
  const own = await jobs(key.recordingId);
  const unrelated = await jobs(other);
  await t.mutation(api.recordings.remove, key);
  const states = async (ids: typeof own) =>
    t.run(async (ctx) =>
      Promise.all(
        ids.map(
          async (id) =>
            (await ctx.db.system.get("_scheduled_functions", id))?.state.kind,
        ),
      ),
    );
  expect(await states(own)).toEqual(["canceled", "canceled", "canceled"]);
  expect(await states(unrelated)).toEqual(["pending", "pending", "pending"]);
});

test("a lost room response never exposes unbound uploads and discards their files", async () => {
  const { t, key, put, get, play } = await setup();
  await t.run((ctx) =>
    ctx.db.patch("recordings", key.recordingId, { roomSid: undefined }),
  );
  expect((await put(part(0), frame())).status).toBe(200);
  expect((await put("index.m3u8", playlist(1))).status).toBe(200);
  expect((await get())?.status).toBe("recording");
  await expect(play()).rejects.toThrow("unavailable");
  vi.advanceTimersByTime(181000);
  await t.finishInProgressScheduledFunctions();
  vi.advanceTimersByTime(1);
  await t.finishInProgressScheduledFunctions();
  expect(await get()).toMatchObject({
    status: "failed",
    bytes: 0,
    segmentCount: 0,
  });
  expect(await t.run((ctx) => ctx.db.system.query("_storage").take(1))).toEqual(
    [],
  );
  expect((await put(part(0), frame())).status).toBe(403);
});

test("upload tokens cannot authorize a different recording or an invalid ID", async () => {
  const { t, s3 } = await setup();
  const other = await t.mutation(internal.recordings.reserve, {
    roomName: "second",
    retentionDays: 1,
    uploadHash: "unrelated",
  });
  for (const id of [other, "a".repeat(32)]) {
    const result = await t.fetch("/recordings/" + id + "/" + part(0), {
      method: "PUT",
      body: frame(),
      headers: { "x-amz-security-token": s3.sessionToken },
    });
    expect(result.status).toBe(403);
  }
  expect(await t.run((ctx) => ctx.db.system.query("_storage").take(1))).toEqual(
    [],
  );
});

test("incomplete jobs expire and scheduled cleanup is bounded", async () => {
  const { t, key, put, get } = await setup();
  for (let i = 0; i < 10; i++)
    expect((await put(part(i), frame())).status).toBe(200);
  await t.mutation(internal.recordings.failIncomplete, key);
  expect((await get())?.status).toBe("failed");
  expect((await put(part(10), frame())).status).toBe(403);
  await t.mutation(internal.recordings.purge, key);
  expect((await get())?.status).toBe("deleting");
  await t.mutation(internal.recordings.purge, key);
  expect(await get()).toBeNull();
  expect(await t.run((ctx) => ctx.db.system.query("_storage").take(1))).toEqual(
    [],
  );
});

test("cleanup after a room finish leaves time for the last upload and ignores old sessions", async () => {
  const { t, put, get } = await setup();
  const finish = async (sid: string) =>
    t.mutation(internal.events.handleEvent, {
      payload: {
        eventId: "EV_" + sid,
        event: "room_finished",
        createdAt: Date.now(),
        roomSid: sid,
        roomName: name,
        room: {
          sid,
          name,
          info: { sid, name },
          startedAt: Date.now(),
          lastEventAt: Date.now(),
          lastEventId: "EV_" + sid,
        },
      },
    });
  await finish("previous");
  vi.advanceTimersByTime(181000);
  await t.finishInProgressScheduledFunctions();
  expect((await get())?.status).toBe("pending");
  await finish("RM");
  expect((await put(part(0), frame())).status).toBe(200);
  vi.advanceTimersByTime(181000);
  await t.finishInProgressScheduledFunctions();
  expect((await get())?.status).toBe("failed");
});

test("retention automatically removes all saved segments and revokes playback", async () => {
  const { t, get, put, play, root } = await setup();
  for (let i = 0; i < 10; i++) await put(part(i), frame());
  await put("index.m3u8", playlist(10));
  const url = root + part(0) + new URL((await play()).url).search;
  expect((await t.fetch(url)).status).toBe(200);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await get()).toBeNull();
  expect((await t.fetch(url)).status).toBe(403);
  expect(await t.run((ctx) => ctx.db.system.query("_storage").take(1))).toEqual(
    [],
  );
});

test("never records an existing room or accepts invalid retention", async () => {
  vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site/livekit/");
  const t = initConvexTest();
  const mock = vi.fn(async () =>
    Response.json({ rooms: [{ name, sid: "existing" }] }),
  );
  vi.stubGlobal("fetch", mock);
  await expect(
    t.action(api.recordings.createRoom, { ...args, retentionDays: 0 }),
  ).rejects.toThrow("Retention");
  expect(mock).not.toHaveBeenCalled();
  await expect(t.action(api.recordings.createRoom, args)).rejects.toThrow(
    "new room",
  );
  expect(mock).toHaveBeenCalledOnce();
  expect(await t.run((ctx) => ctx.db.query("recordings").take(1))).toEqual([]);
});
