import { Room, ListAgentDispatchResponse } from "@livekit/protocol";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api.js";
import { initConvexTest } from "./setup.test.js";
import { normalizeEvent } from "./events.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const room = { sid: "RM_1", name: "studio" };
async function runRefreshes(t: ReturnType<typeof initConvexTest>) {
  // Advance the queue without jumping to Workpool's future watchdog timer
  // and making the snapshots expire while a participant read is in flight.
  for (let i = 0; i < 20; i++) {
    await vi.advanceTimersByTimeAsync(100);
    await t.finishInProgressScheduledFunctions();
  }
}
const options = { numItems: 1, cursor: null };
test("cursor pagination preserves ordering and scope across all four projections", async () => {
  const t = initConvexTest();
  for (let i = 0; i < 3; i++) {
    const payload = normalizeEvent({
      id: "EV" + i,
      event: "participant_joined",
      createdAt: 1000 + i,
      participant: { sid: "PA" + i, identity: "alice" + i },
      room: i === 2 ? { sid: "RM_2", name: "other" } : room,
    })!;
    await t.mutation(internal.events.handleEvent, { payload });
    await t.run((ctx) =>
      ctx.db.insert("mediaSessions", {
        kind: "egress",
        id: "EG" + i,
        status: "EGRESS_ACTIVE",
        roomName: payload.roomName,
        lastEventAt: i,
      }),
    );
  }
  const scope = { roomName: room.name, paginationOpts: options };
  const first = await t.query(api.pages.events, scope);
  expect(first.page.map((e) => e.eventId)).toEqual(["EV1"]);
  const second = await t.query(api.pages.events, {
    ...scope,
    paginationOpts: { ...options, cursor: first.continueCursor },
  });
  expect(second.page.map((e) => e.eventId)).toEqual(["EV0"]);
  expect((await t.query(api.pages.participants, scope)).page[0].identity).toBe(
    "alice0",
  );
  expect(
    (await t.query(api.pages.participants, { ...scope, roomName: "absent" }))
      .isDone,
  ).toBe(true);
  expect(
    (await t.query(api.pages.rooms, { paginationOpts: options })).page,
  ).toHaveLength(1);
  expect((await t.query(api.pages.media, scope)).page[0].id).toBe("EG1");
  await expect(
    t.query(api.pages.events, { paginationOpts: { ...options, numItems: 0 } }),
  ).rejects.toThrow("Page size");
});

test("retention is per instance, positive and applied by the hourly purge", async () => {
  const t = initConvexTest();
  expect(await t.query(api.settings.get)).toEqual({
    retentionDays: 7,
    autoReconcile: false,
    hasCallback: false,
  });
  await expect(
    t.mutation(api.settings.configure, { retentionDays: 0 }),
  ).rejects.toThrow("retentionDays");
  await t.mutation(api.settings.configure, { retentionDays: 2 });
  await t.mutation(api.settings.configure, { autoReconcile: true });
  expect(await t.query(api.settings.get)).toMatchObject({
    retentionDays: 2,
    autoReconcile: true,
  });
  for (const days of [1, 3])
    await t.run((ctx) =>
      ctx.db.insert("events", {
        event: "track_published",
        eventId: "key" + days,
        createdAt: Date.now() - days * 86400000,
      }),
    );
  expect(await t.mutation(internal.events.purge, {})).toEqual({
    deleted: 1,
    more: false,
  });
  expect((await t.query(api.events.list, {}))[0].eventId).toBe("key1");
});

test("opt-in sync repairs missed room and membership changes without synthetic events", async () => {
  vi.useFakeTimers();
  const t = initConvexTest();
  let rooms = [new Room(room).toJson()];
  let people = [
    { sid: "PA1", identity: "alice", attributes: { customer_id: "123" } },
  ];
  const fetch = vi.fn(async (url: string) =>
    url.endsWith("/ListRooms")
      ? Response.json({ rooms })
      : Response.json({ participants: people }),
  );
  vi.stubGlobal("fetch", fetch);
  const tick = async () => {
    await t.action(internal.sync.tick);
    await runRefreshes(t);
  };
  await tick();
  expect(fetch).not.toHaveBeenCalled();
  await t.mutation(api.settings.configure, { autoReconcile: true });
  await tick();
  expect((await t.query(api.rooms.get, { name: room.name }))?.sid).toBe(
    room.sid,
  );
  expect(
    await t.query(api.participants.list, { roomName: room.name }),
  ).toMatchObject([{ identity: "alice", attributes: { customer_id: "123" } }]);
  vi.advanceTimersByTime(610000);
  people = [];
  await tick();
  expect(await t.query(api.participants.list, { roomName: room.name })).toEqual(
    [],
  );
  rooms = [];
  await tick();
  expect(await t.query(api.rooms.get, { name: room.name })).toBeNull();
  expect(await t.query(api.events.list, {})).toEqual([]);
});

test("the recovery pool processes more than a batch of active rooms with at most four concurrent reads", async () => {
  vi.useFakeTimers();
  const t = initConvexTest();
  const rooms = Array.from({ length: 29 }, (_, i) => ({
    name: "room-" + i,
    sid: "RM_" + i,
  }));
  let pending = 0;
  let peak = 0;
  const seen = new Set<string>();
  const fetch = vi.fn(async (url: string, request: RequestInit) => {
    if (url.endsWith("/ListRooms")) return Response.json({ rooms });
    expect(url.endsWith("/ListParticipants")).toBe(true);
    const { room } = JSON.parse(String(request.body));
    seen.add(room);
    pending++;
    peak = Math.max(peak, pending);
    await new Promise((resolve) => setTimeout(resolve, 25));
    pending--;
    return Response.json({ participants: [] });
  });
  vi.stubGlobal("fetch", fetch);
  await t.mutation(api.settings.configure, { autoReconcile: true });
  await t.action(internal.sync.tick);
  await vi.advanceTimersByTimeAsync(3000);
  await runRefreshes(t);
  expect(seen.size).toBe(rooms.length);
  expect(peak).toBe(4);
  expect(await t.query(api.rooms.list, { limit: 50 })).toHaveLength(
    rooms.length,
  );
  expect(await t.query(api.events.list, {})).toEqual([]);
});

test("disabling reconciliation skips queued room reads and an expired snapshot", async () => {
  vi.useFakeTimers();
  const t = initConvexTest();
  const fetch = vi.fn(async () => Response.json({ rooms: [room] }));
  vi.stubGlobal("fetch", fetch);
  await t.mutation(api.settings.configure, { autoReconcile: true });
  await t.action(internal.sync.tick);
  await t.mutation(api.settings.configure, { autoReconcile: false });
  await runRefreshes(t);
  expect(fetch).toHaveBeenCalledTimes(1);
  await t.mutation(api.settings.configure, { autoReconcile: true });
  const snapshot = normalizeEvent({
    room,
    event: "room_started",
    id: "stale",
    createdAt: Math.floor(Date.now() / 1000) - 601,
  })!.room!;
  await t.action(internal.sync.refresh, { snapshot });
  expect(await t.query(api.rooms.get, { name: room.name })).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});

test.each([0, 30])(
  "a queued snapshot cannot overwrite a webhook received during the wait (event delayed %i seconds)",
  async (delay) => {
    vi.useFakeTimers();
    const t = initConvexTest();
    const observed = Math.floor(Date.now() / 1000);
    let metadata = "old";
    const fetch = vi.fn(async (url: string) =>
      url.endsWith("/ListRooms")
        ? Response.json({ rooms: [{ ...room, metadata }] })
        : Response.json({ participants: [] }),
    );
    vi.stubGlobal("fetch", fetch);
    await t.mutation(api.settings.configure, { autoReconcile: true });
    await t.action(internal.sync.tick);
    const payload = normalizeEvent({
      room: { ...room, metadata: "new" },
      event: "participant_joined",
      id: "joined",
      createdAt: observed - delay,
      participant: { identity: "alice", sid: "PA1" },
    })!;
    await t.mutation(internal.events.handleEvent, { payload });
    await runRefreshes(t);
    expect(
      (await t.query(api.rooms.get, { name: room.name }))?.info.metadata,
    ).toBe("new");
    vi.advanceTimersByTime(610000);
    metadata = "next";
    await t.action(internal.sync.tick);
    await runRefreshes(t);
    expect(
      (await t.query(api.rooms.get, { name: room.name }))?.info.metadata,
    ).toBe("next");
  },
);

test("membership cleanup spans pages, preserves live members and respects opt-out", async () => {
  vi.useFakeTimers();
  const t = initConvexTest();
  await t.mutation(api.settings.configure, { autoReconcile: true });
  const now = Math.floor(Date.now() / 1000);
  const payload = normalizeEvent({
    room,
    id: "start",
    event: "room_started",
    createdAt: now,
  })!;
  await t.mutation(internal.events.handleEvent, { payload });
  await t.run(async (ctx) => {
    for (let i = 0; i < 207; i++) {
      await ctx.db.insert("participants", {
        identity: "user-" + i,
        sid: "PA" + i,
        roomName: room.name,
        roomSid: room.sid,
        joinedAt: now * 1000,
        lastEventAt: now * 1000,
      });
    }
  });
  vi.advanceTimersByTime(120000);
  const version = { ...room, revision: "start", observedAt: Date.now() };
  const missing = await t.query(internal.sync.members, {
    ...version,
    after: "",
  });
  expect(missing).toHaveLength(100);
  const stale = await t.query(internal.rooms.roomSessions, { after: "" });
  await t.mutation(api.settings.configure, { autoReconcile: false });
  await t.mutation(internal.sync.removeMissing, { ...version, missing });
  expect(
    await t.mutation(internal.rooms.pruneRooms, { stale, before: Date.now() }),
  ).toBe(0);
  const count = () =>
    t.run(async (ctx) => (await ctx.db.query("participants").take(208)).length);
  expect(await count()).toBe(207);
  await t.mutation(api.settings.configure, { autoReconcile: true });
  vi.advanceTimersByTime(610000);
  await t.mutation(internal.sync.removeMissing, { ...version, missing });
  expect(await count()).toBe(207);
  vi.stubGlobal("fetch", async () =>
    Response.json({ participants: [{ identity: "user-200", sid: "PA200" }] }),
  );
  const snapshot = normalizeEvent({
    room,
    id: "sync:" + room.sid,
    event: "room_started",
    createdAt: Math.floor(Date.now() / 1000),
  })!.room!;
  await t.action(internal.sync.refresh, { snapshot });
  expect(
    await t.query(api.participants.list, { roomName: room.name }),
  ).toMatchObject([{ identity: "user-200" }]);
});

test("a delayed snapshot cannot remove a participant after a newer webhook", async () => {
  const t = initConvexTest();
  await t.mutation(api.settings.configure, { autoReconcile: true });
  for (const identity of ["a", "b"]) {
    const payload = normalizeEvent({
      room,
      event: "participant_joined",
      id: identity,
      createdAt: 100,
      participant: { identity, sid: "PA" + identity },
    })!;
    await t.mutation(internal.events.handleEvent, { payload });
  }
  const missing = (
    await t.query(api.participants.list, { roomName: room.name })
  ).map(({ _id, identity, sid }) => ({ _id, identity, sid }));
  await t.mutation(internal.sync.removeMissing, {
    ...room,
    revision: "a",
    observedAt: Date.now(),
    missing,
  });
  expect(
    await t.query(api.participants.list, { roomName: room.name }),
  ).toHaveLength(2);
});

test("read retries recover from transient failures, but do not replay writes or rejected reads", async () => {
  const t = initConvexTest();
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error("secret"))
    .mockResolvedValueOnce(new Response("busy", { status: 503 }))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(new Response("private", { status: 429 }))
    .mockResolvedValueOnce(new Response("private", { status: 403 }));
  vi.stubGlobal("fetch", fetch);
  await expect(t.action(api.rooms.healthCheck)).resolves.toMatchObject({
    ok: true,
  });
  await expect(
    t.action(api.rooms.createRoom, { name: "example" }),
  ).rejects.toThrow("CreateRoom failed (429)");
  await expect(t.action(api.rooms.healthCheck)).rejects.toThrow(
    "ListRooms failed (403)",
  );
  expect(fetch).toHaveBeenCalledTimes(5);
});

test("protobuf field-name JSON preserves application map keys", async () => {
  const t = initConvexTest();
  const reply = new ListAgentDispatchResponse({
    agentDispatches: [
      {
        id: "AD1",
        room: "studio",
        agentName: "greeter",
        attributes: { customer_id: "Acme" },
      },
    ],
  });
  vi.stubGlobal("fetch", async () =>
    Response.json(reply.toJson({ useProtoFieldName: true })),
  );
  expect(
    await t.action(api.agents.listDispatch, { roomName: "studio" }),
  ).toMatchObject([
    { agentName: "greeter", attributes: { customer_id: "Acme" } },
  ]);
});

test("the live room listing filters names and discards TURN credentials", async () => {
  const t = initConvexTest();
  const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({
      rooms: [{ ...room, turnPassword: "private", numParticipants: 5 }],
    }),
  );
  vi.stubGlobal("fetch", fetch);
  expect(await t.action(api.rooms.listLive, { names: [] })).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
  expect(await t.action(api.rooms.listLive, { names: ["studio"] })).toEqual([
    { ...room, numParticipants: 5 },
  ]);
  expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toEqual({
    names: ["studio"],
  });
});
