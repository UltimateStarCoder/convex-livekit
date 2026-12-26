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
    await t.finishAllScheduledFunctions(vi.runAllTimers);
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

test("a delayed snapshot cannot remove a participant after a newer webhook", async () => {
  const t = initConvexTest();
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
  await t.mutation(internal.sync.removeMissing, {
    ...room,
    revision: "a",
    after: "",
    before: Date.now(),
    liveSids: [],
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
