/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { LiveKit } from "convex-livekit";
import component from "convex-livekit/test";
import { decodeJwt } from "jose";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api.js";
import schema from "./schema.js";

const modules = import.meta.glob(["./**/*.*s", "!./**/*.test.ts"]);
const member = { demoKey: "demo-member-for-tests" };
const admin = { demoKey: "demo-admin-for-tests" };
const paginationOpts = { numItems: 20, cursor: null };

function initConvexTest() {
  const t = convexTest(schema, modules);
  component.register(t);
  return t;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const testRoom = "convex-livekit-test-dde57549-8fb9-4556-8257-697ca745bed7";
test("recording cleanup rejects unrelated files and is safe to run again", async () => {
  const t = initConvexTest();
  const runId = testRoom.slice(-36);
  const storageId = await t.run(async (ctx) =>
    ctx.storage.store(new Blob(["clip"], { type: "video/mp4; test=" + runId })),
  );
  await expect(
    t.mutation(internal.liveTest.removeClip, {
      runId: "ed423bd8-427d-4da8-b078-7d384cfc8099",
      storageId,
    }),
  ).rejects.toThrow("Unrelated file");
  expect(
    await t.mutation(internal.liveTest.removeClip, { runId }),
  ).toMatchObject({ size: 4, sha256: expect.any(String) });
  expect(
    await t.mutation(internal.liveTest.removeClip, { runId, storageId }),
  ).toBeNull();
});

const mockRelay = (url: string) => {
  vi.spyOn(LiveKit.prototype, "getLiveParticipant").mockResolvedValue({
    sid: "PA_test",
    identity: "synthetic-source",
    tracks: [
      { sid: "TR_v", mimeType: "video/VP8" },
      { sid: "TR_a", mimeType: "audio/opus" },
    ],
  });
  const ingress = {
    kind: "ingress" as const,
    id: "IN_test",
    status: "ENDPOINT_INACTIVE",
  };
  vi.spyOn(LiveKit.prototype, "createIngress").mockResolvedValue({
    ...ingress,
    url,
    streamKey: "dummy-stream-key",
  });
  return {
    start: vi
      .spyOn(LiveKit.prototype, "startTrackCompositeEgress")
      .mockResolvedValue({
        kind: "egress",
        id: "EG_test",
        status: "EGRESS_STARTING",
      }),
    cleanup: vi
      .spyOn(LiveKit.prototype, "deleteIngress")
      .mockResolvedValue(ingress),
  };
};

test("the internal relay isolates synthetic tracks and keeps stream keys server-side", async () => {
  const t = initConvexTest();
  const { start } = mockRelay("rtmps://relay.invalid/input/");
  await expect(
    t.action(internal.liveTest.relay, { roomName: "demo-room" }),
  ).rejects.toThrow("synthetic test room");
  expect(LiveKit.prototype.getLiveParticipant).not.toHaveBeenCalled();
  expect(
    await t.action(internal.liveTest.relay, { roomName: testRoom }),
  ).toEqual({ ingressId: "IN_test", egressId: "EG_test" });
  expect(start).toHaveBeenCalledWith(expect.anything(), {
    roomName: testRoom,
    audioTrackId: "TR_a",
    videoTrackId: "TR_v",
    streamUrls: ["rtmps://relay.invalid/input/dummy-stream-key"],
  });
});

test.each(["rtmp://relay.invalid/input", "rtmps://relay.invalid/input"])(
  "a failed relay at %s removes only the endpoint it just created",
  async (url) => {
    const t = initConvexTest();
    const { start, cleanup } = mockRelay(url);
    start.mockRejectedValue(new Error("Egress unavailable"));
    const secure = url.startsWith("rtmps:");
    await expect(
      t.action(internal.liveTest.relay, { roomName: testRoom }),
    ).rejects.toThrow(secure ? "Egress unavailable" : "secure LiveKit RTMPS");
    expect(start).toHaveBeenCalledTimes(secure ? 1 : 0);
    expect(cleanup).toHaveBeenCalledWith(expect.anything(), {
      ingressId: "IN_test",
    });
  },
);

test.each(["", "wrong", "demo-member-for-tests"])(
  "a disabled demo denies access with %j",
  async (demoKey) => {
    vi.stubEnv("LIVEKIT_DEMO_KEY", undefined);
    vi.stubEnv("LIVEKIT_DEMO_ADMIN_KEY", undefined);
    const t = initConvexTest();
    await expect(t.action(api.example.joinRoom, { demoKey })).rejects.toThrow(
      "Demo access required",
    );
    expect(await t.query(api.example.watchRoom, { demoKey })).toBeNull();
    expect(
      await t.query(api.example.listRoomEvents, { demoKey, paginationOpts }),
    ).toEqual({
      page: [],
      isDone: true,
      continueCursor: "",
    });
    await expect(t.action(api.example.endRoom, { demoKey })).rejects.toThrow(
      "Administrator access required",
    );
  },
);

test("join tokens have a fresh server identity and only allow demo presence", async () => {
  const t = initConvexTest();
  await expect(
    t.action(api.example.joinRoom, { demoKey: "wrong" }),
  ).rejects.toThrow("Demo access required");
  const result = await t.action(api.example.joinRoom, member);
  expect(result.identity).not.toBe(
    (await t.action(api.example.joinRoom, member)).identity,
  );
  expect(result.url).toBe(process.env.LIVEKIT_URL);
  const claims = decodeJwt(result.token);
  expect(claims.sub).toBe(result.identity);
  expect(JSON.stringify(claims)).not.toContain(member.demoKey);
  expect(claims.video).toEqual({
    room: "demo-room",
    roomJoin: true,
    canPublish: false,
    canSubscribe: false,
    canPublishData: false,
  });
  expect(result.expiresAt).toBe(claims.iat! + 600);
});

test("participants only receive the fields needed to render the dashboard", async () => {
  const t = initConvexTest();
  const participants = vi
    .spyOn(LiveKit.prototype, "listParticipants")
    .mockResolvedValue([
      {
        _id: "participant",
        _creationTime: 0,
        roomName: "demo-room",
        roomSid: "RM",
        sid: "PA",
        identity: "other",
        joinedAt: 123,
        lastEventAt: 123,
        metadata: "private",
        name: "Alex",
      },
      {
        _id: "hidden",
        _creationTime: 0,
        roomName: "demo-room",
        roomSid: "RM",
        sid: "PA_hidden",
        identity: "recorder",
        joinedAt: 125,
        lastEventAt: 125,
        permission: { hidden: true },
      },
    ]);
  const state = await t.query(api.example.watchRoom, member);
  expect(state?.isAdmin).toBe(false);
  expect(state?.participants).toEqual([
    { sid: "PA", joinedAt: 123, name: "Alex" },
  ]);
  expect(participants).toHaveBeenCalledWith(expect.anything(), "demo-room");
});

test("event pagination checks access on each page and exposes only the event summary", async () => {
  const t = initConvexTest();
  const events = vi
    .spyOn(LiveKit.prototype, "paginateEvents")
    .mockResolvedValue({
      page: [
        {
          _id: "event",
          _creationTime: 0,
          eventId: "EV",
          event: "participant_joined",
          createdAt: 123,
          participantIdentity: "other",
          roomName: "demo-room",
        },
      ],
      continueCursor: "next",
      isDone: false,
    });
  const nextPage = { ...paginationOpts, cursor: "previous" };
  expect(
    await t.query(api.example.listRoomEvents, {
      demoKey: "wrong",
      paginationOpts: nextPage,
    }),
  ).toEqual({
    page: [],
    isDone: true,
    continueCursor: "",
  });
  expect(events).not.toHaveBeenCalled();
  expect(
    await t.query(api.example.listRoomEvents, {
      ...member,
      paginationOpts: nextPage,
    }),
  ).toEqual({
    page: [{ eventId: "EV", event: "participant_joined", createdAt: 123 }],
    continueCursor: "next",
    isDone: false,
  });
  expect(events).toHaveBeenCalledWith(expect.anything(), {
    roomName: "demo-room",
    paginationOpts: nextPage,
  });
});

test("only a distinct moderator key can moderate the demo room", async () => {
  const fetch = vi.fn(async (_url: string, _options: RequestInit) =>
    Response.json({}),
  );
  vi.stubGlobal("fetch", fetch);
  const t = initConvexTest();
  vi.stubEnv("LIVEKIT_DEMO_ADMIN_KEY", member.demoKey);
  await expect(t.action(api.example.endRoom, member)).rejects.toThrow(
    "Administrator access required",
  );
  vi.unstubAllEnvs();
  await expect(
    t.action(api.example.kickParticipant, { ...member, identity: "target" }),
  ).rejects.toThrow("Administrator access required");
  expect(fetch).not.toHaveBeenCalled();
  expect((await t.query(api.example.watchRoom, admin))?.isAdmin).toBe(true);
  await t.action(api.example.kickParticipant, { ...admin, identity: "target" });
  await t.action(api.example.endRoom, admin);
  expect(
    fetch.mock.calls.map(([, options]) => JSON.parse(String(options.body))),
  ).toEqual([{ room: "demo-room", identity: "target" }, { room: "demo-room" }]);
});
