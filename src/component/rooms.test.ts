import { jwtVerify } from "jose";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api.js";
import { initConvexTest, testEnv } from "./setup.test.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("RoomService signs each method with its required grant", async () => {
  const t = initConvexTest();
  const calls = new Map<string, { video: unknown; body: unknown }>();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(url).toMatch(
      /^https:\/\/test\.livekit\.invalid\/twirp\/livekit\.RoomService\//,
    );
    const method = url.slice(url.lastIndexOf("/") + 1);
    const auth = new Headers(init.headers).get("Authorization")!;
    expect(auth).toMatch(/^Bearer /);
    const { payload } = await jwtVerify(
      auth.slice("Bearer ".length),
      new TextEncoder().encode(testEnv.LIVEKIT_API_SECRET),
      { issuer: testEnv.LIVEKIT_API_KEY, algorithms: ["HS256"] },
    );
    expect(payload.exp).toBe(payload.iat! + 60);
    calls.set(method, {
      video: payload.video,
      body: JSON.parse(String(init.body)),
    });
    if (method === "ListRooms")
      return Response.json({ rooms: [{ sid: "RM_1" }] });
    return Response.json({ name: "demo", sid: "RM_1" });
  });

  const participant = { roomName: "demo", identity: "alice" };
  await t.action(api.rooms.createRoom, { name: "demo", emptyTimeout: 10 });
  await t.action(api.rooms.deleteRoom, { name: "demo" });
  expect(await t.action(api.rooms.healthCheck)).toEqual({
    ok: true,
    roomCount: 1,
  });
  await t.action(api.rooms.updateRoomMetadata, {
    roomName: "demo",
    metadata: "updated",
  });
  await t.action(api.rooms.sendData, {
    roomName: "demo",
    kind: "reliable",
    data: new Uint8Array([0, 255]).buffer,
    destinationIdentities: ["alice"],
  });
  await t.action(api.participants.mutePublishedTrack, {
    ...participant,
    trackSid: "TR_1",
    muted: true,
  });
  await t.action(api.participants.updateParticipant, {
    ...participant,
    permission: { canPublish: false },
  });
  await t.action(api.participants.removeParticipant, participant);

  expect(calls.get("ListRooms")?.video).toEqual({ roomList: true });
  expect(calls.get("CreateRoom")?.video).toEqual({ roomCreate: true });
  expect(calls.get("DeleteRoom")?.video).toEqual({ roomCreate: true });
  for (const method of [
    "UpdateRoomMetadata",
    "SendData",
    "MutePublishedTrack",
    "UpdateParticipant",
    "RemoveParticipant",
  ]) {
    expect(calls.get(method)?.video).toEqual({ roomAdmin: true, room: "demo" });
    expect(calls.get(method)?.body).toMatchObject({ room: "demo" });
  }
  expect(calls.get("SendData")?.body).toMatchObject({
    data: "AP8=",
    kind: 0,
    destinationIdentities: ["alice"],
  });
  expect(calls.get("UpdateParticipant")?.body).toMatchObject({
    identity: "alice",
    permission: { canPublish: false },
  });
});

function session(name: string, sid: string) {
  return {
    name,
    sid,
    info: { name, sid },
    startedAt: 1,
    lastEventAt: 1,
    lastEventId: "EV_1",
  };
}

test("reconciliation checks every batch and cleans participants of missing sessions", async () => {
  vi.useFakeTimers();
  const t = initConvexTest();
  await t.run(async (ctx) => {
    for (let i = 0; i < 50; i++) {
      await ctx.db.insert("activeRooms", session(`active-${i}`, `RM_${i}`));
    }
    await ctx.db.insert("activeRooms", session("stale", "RM_OLD"));
    await ctx.db.insert("participants", {
      roomName: "stale",
      roomSid: "RM_OLD",
      identity: "alice",
      sid: "PA_1",
      joinedAt: 1,
      lastEventAt: 1,
    });
  });
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const { names }: { names: string[] } = JSON.parse(String(init.body));
    const rooms = names
      .filter((name) => name.startsWith("active-"))
      .map((name) => ({ sid: name.replace("active-", "RM_") }));
    return Response.json({ rooms });
  });
  vi.stubGlobal("fetch", fetch);
  expect(await t.action(api.rooms.reconcileRooms)).toEqual({ pruned: 1 });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await t.query(api.rooms.get, { name: "stale" })).toBeNull();
  expect(await t.query(api.rooms.list, {})).toHaveLength(50);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(
    await t.query((ctx) => ctx.db.query("participants").first()),
  ).toBeNull();
});

test("reconciliation preserves a session updated or replaced during ListRooms", async () => {
  const t = initConvexTest();
  const id = await t.run((ctx) =>
    ctx.db.insert("activeRooms", session("demo", "RM_1")),
  );
  const stale = await t.query(internal.rooms.roomSessions, { after: "" });
  // Two events can have the same LiveKit timestamp.
  await t.run((ctx) =>
    ctx.db.patch("activeRooms", id, { lastEventId: "EV_2" }),
  );
  expect(await t.mutation(internal.rooms.pruneRooms, { stale })).toBe(0);
  await t.run((ctx) =>
    ctx.db.replace("activeRooms", id, session("demo", "RM_2")),
  );
  expect(await t.mutation(internal.rooms.pruneRooms, { stale })).toBe(0);
  expect((await t.query(api.rooms.get, { name: "demo" }))?.sid).toBe("RM_2");
});

test("reconciliation rejects malformed responses before pruning", async () => {
  const t = initConvexTest();
  await t.run((ctx) => ctx.db.insert("activeRooms", session("demo", "RM_1")));
  vi.stubGlobal("fetch", async () => Response.json({ rooms: [{}] }));
  await expect(t.action(api.rooms.reconcileRooms)).rejects.toThrow(
    /Invalid LiveKit/,
  );
  expect((await t.query(api.rooms.get, { name: "demo" }))?.sid).toBe("RM_1");
});
