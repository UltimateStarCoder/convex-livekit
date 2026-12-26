/// <reference types="vite/client" />

import { describe, expect, test, vi } from "vitest";
import { initConvexTest } from "./setup.test.js";
import { api, internal } from "./_generated/api.js";
import { normalizeEvent } from "./events.js";

let eventSequence = 0;
function makeEvent(event: string, overrides: Record<string, unknown> = {}) {
  const payload = normalizeEvent({
    id: `evt-${++eventSequence}`,
    event,
    createdAt: Math.floor(Date.now() / 1000),
    ...overrides,
  });
  if (!payload) throw new Error(`Invalid fixture: ${event}`);
  return payload;
}

describe("events.handleEvent — projection", () => {
  test("room_started adds an active room", async () => {
    const t = initConvexTest();
    const payload = makeEvent("room_started", {
      room: { sid: "RM_1", name: "demo", numParticipants: 0 },
    });
    await t.mutation(internal.events.handleEvent, { payload });

    const room = await t.query(api.rooms.get, { name: "demo" });
    expect(room).not.toBeNull();
    expect(room?.sid).toBe("RM_1");
    expect(room?.name).toBe("demo");
  });

  test("participant_joined and participant_left maintain the participants row", async () => {
    const t = initConvexTest();
    await t.mutation(internal.events.handleEvent, {
      payload: makeEvent("room_started", {
        room: { sid: "RM_1", name: "demo" },
      }),
    });
    await t.mutation(internal.events.handleEvent, {
      payload: makeEvent("participant_joined", {
        room: { sid: "RM_1", name: "demo" },
        participant: { sid: "PA_1", identity: "alice", name: "Alice" },
      }),
    });

    let participants = await t.query(api.participants.list, {
      roomName: "demo",
    });
    expect(participants).toHaveLength(1);
    expect(participants[0].identity).toBe("alice");
    expect(participants[0].name).toBe("Alice");

    await t.mutation(internal.events.handleEvent, {
      payload: makeEvent("participant_left", {
        room: { sid: "RM_1", name: "demo" },
        participant: { sid: "PA_1", identity: "alice" },
      }),
    });
    participants = await t.query(api.participants.list, { roomName: "demo" });
    expect(participants).toHaveLength(0);
  });

  test("room_finished deletes the room and any lingering participants", async () => {
    const t = initConvexTest();
    await t.mutation(internal.events.handleEvent, {
      payload: makeEvent("room_started", {
        room: { sid: "RM_2", name: "doomed" },
      }),
    });
    await t.mutation(internal.events.handleEvent, {
      payload: makeEvent("participant_joined", {
        room: { sid: "RM_2", name: "doomed" },
        participant: { sid: "PA_X", identity: "bob" },
      }),
    });
    await t.mutation(internal.events.handleEvent, {
      payload: makeEvent("room_finished", {
        room: { sid: "RM_2", name: "doomed" },
      }),
    });
    expect(await t.query(api.rooms.get, { name: "doomed" })).toBeNull();
    expect(
      await t.query(api.participants.list, { roomName: "doomed" }),
    ).toHaveLength(0);
  });

  test("idempotency: replaying the same eventId is a no-op", async () => {
    const t = initConvexTest();
    const payload = makeEvent("room_started", {
      id: "stable-event-id",
      room: { sid: "RM_3", name: "dedup" },
    });
    await t.mutation(internal.events.handleEvent, { payload });
    const second = await t.mutation(internal.events.handleEvent, { payload });
    expect(second.handled).toBe(false);

    const events = await t.query(api.events.list, { roomName: "dedup" });
    expect(events).toHaveLength(1);
  });

  test("track_published logs to events but does not mutate state tables", async () => {
    const t = initConvexTest();
    await t.mutation(internal.events.handleEvent, {
      payload: makeEvent("track_published", {
        room: { sid: "RM_4", name: "tracky" },
        participant: { sid: "PA_T", identity: "carol" },
        track: { sid: "TR_1" },
      }),
    });
    expect(await t.query(api.rooms.get, { name: "tracky" })).toBeNull();
    const events = await t.query(api.events.list, { roomName: "tracky" });
    expect(events).toHaveLength(1);
    expect(events[0].trackSid).toBe("TR_1");
  });
});

describe("webhook normalization and retention", () => {
  test("projects protobuf timestamps and enums without persisting credentials or invalid attribute keys", async () => {
    const t = initConvexTest();
    const payload = makeEvent("participant_joined", {
      createdAt: "1700000001",
      room: {
        name: "demo",
        sid: "RM_1",
        creationTime: "1700000000",
        turnPassword: "private",
      },
      participant: {
        sid: "PA_1",
        identity: "alice",
        state: "ACTIVE",
        kind: "AGENT",
        joinedAtMs: "1700000000123",
        attributes: { team: "blue", _invalid: "x", $invalid: "x", "🎤": "x" },
        permission: { canPublishSources: ["CAMERA", 2] },
      },
    });
    expect(payload.room?.info).not.toHaveProperty("turnPassword");
    await t.mutation(internal.events.handleEvent, { payload });
    expect(await t.query(api.rooms.get, { name: "demo" })).toMatchObject({
      startedAt: 1700000000000,
      lastEventAt: 1700000001000,
    });
    expect(
      await t.query(api.participants.get, {
        roomName: "demo",
        identity: "alice",
      }),
    ).toMatchObject({
      joinedAt: 1700000000123,
      state: "ACTIVE",
      kind: "AGENT",
      permission: { canPublishSources: ["CAMERA", 2] },
    });
    expect(payload.participant?.attributes).toEqual({ team: "blue" });
    const [event] = await t.query(api.events.list, {});
    expect(event.createdAt).toBe(1700000001000);
    expect(event).not.toHaveProperty("payload");
    expect(event).not.toHaveProperty("participant");
  });

  test("scopes ingress and egress to their room and only keeps identifiers", async () => {
    const t = initConvexTest();
    await t.mutation(internal.events.handleEvent, {
      payload: makeEvent("ingress_started", {
        ingressInfo: {
          ingressId: "IN_1",
          roomName: "demo",
          streamKey: "private",
        },
      }),
    });
    await t.mutation(internal.events.handleEvent, {
      payload: makeEvent("egress_ended", {
        egressInfo: {
          egressId: "EG_1",
          roomName: "demo",
          roomId: "RM_1",
          url: "private",
        },
      }),
    });
    const events = await t.query(api.events.list, { roomName: "demo" });
    expect(events).toMatchObject([
      { egressId: "EG_1", roomSid: "RM_1" },
      { ingressId: "IN_1" },
    ]);
    expect(JSON.stringify(events)).not.toContain("private");
  });

  test("orders by event time and keeps recent events at the hourly purge", async () => {
    const t = initConvexTest();
    const now = Math.floor(Date.now() / 1000);
    for (const createdAt of [now, now - 8 * 86400, String(now - 3600)]) {
      await t.mutation(internal.events.handleEvent, {
        payload: makeEvent("track_published", { createdAt }),
      });
    }
    const result = await t.mutation(internal.events.purge, {
      olderThanDays: 7,
    });
    expect(result).toEqual({ deleted: 1, more: false });
    const events = await t.query(api.events.list, {});
    expect(events.map((event) => event.createdAt)).toEqual([
      now * 1000,
      (now - 3600) * 1000,
    ]);
  });

  test("rejects malformed envelopes and ambiguous lifecycle events", () => {
    expect(normalizeEvent(null)).toBeNull();
    expect(
      normalizeEvent({ id: "id", event: "other", createdAt: "bad" }),
    ).toBeNull();
    expect(
      normalizeEvent({
        id: "id",
        event: "room_finished",
        createdAt: "123",
        room: { name: "demo" },
      }),
    ).toBeNull();
  });
});

describe("session-aware cleanup", () => {
  test.each(["participant_left", "participant_connection_aborted"])(
    "a delayed same-second join followed by %s cannot displace a newer connection",
    async (terminalEvent) => {
      const t = initConvexTest();
      const room = { name: "demo", sid: "RM_1", creationTime: 90 };
      const old = { identity: "alice", sid: "PA_1", joinedAt: 100 };
      const current = { ...old, sid: "PA_2" };
      for (const [participant, createdAt] of [
        [current, 103],
        [old, 101],
      ] as const) {
        await t.mutation(internal.events.handleEvent, {
          payload: makeEvent("participant_joined", {
            room,
            participant,
            createdAt,
          }),
        });
      }
      await t.mutation(internal.events.handleEvent, {
        payload: makeEvent(terminalEvent, {
          room,
          participant: old,
          createdAt: 104,
        }),
      });
      expect(
        await t.query(api.participants.list, { roomName: room.name }),
      ).toMatchObject([{ sid: "PA_2", joinedAt: 100000, lastEventAt: 103000 }]);
      expect(
        await t.query(api.events.list, { roomName: room.name }),
      ).toHaveLength(3);
    },
  );

  test("fresh join times outrank event delivery, while older updates cannot roll back a session", async () => {
    const t = initConvexTest();
    const room = { name: "demo", sid: "RM_1" };
    const join = async (
      sid: string,
      joinedAtMs: number,
      createdAt: number,
      name: string,
    ) =>
      t.mutation(internal.events.handleEvent, {
        payload: makeEvent("participant_joined", {
          room,
          createdAt,
          participant: { identity: "alice", sid, joinedAtMs, name },
        }),
      });
    await join("PA_1", 100100, 105, "first");
    await join("PA_2", 100900, 103, "second");
    await join("PA_1", 100100, 106, "late");
    await join("PA_2", 100900, 102, "stale");
    const list = () => t.query(api.participants.list, { roomName: room.name });
    expect(await list()).toMatchObject([
      { sid: "PA_2", name: "second", joinedAt: 100900, lastEventAt: 103000 },
    ]);
    await join("PA_3", 100900, 107, "third");
    expect(await list()).toMatchObject([{ sid: "PA_3", name: "third" }]);
  });

  test("a join for a provably newer room can arrive before its room_started webhook", async () => {
    const t = initConvexTest();
    const old = { name: "demo", sid: "RM_1", creationTimeMs: "100100" };
    const room = { ...old, sid: "RM_2", creationTimeMs: "100900" };
    const participant = { identity: "alice", sid: "PA_2" };
    const send = (event: string, data: Record<string, unknown>) =>
      t.mutation(internal.events.handleEvent, {
        payload: makeEvent(event, { createdAt: 100, ...data }),
      });
    await send("room_started", { room: old });
    await send("participant_joined", {
      room: { ...room, numParticipants: 1 },
      participant,
    });
    await send("room_started", { room: { ...room, numParticipants: 0 } });
    await send("participant_joined", {
      room: old,
      participant: { ...participant, sid: "PA_1" },
    });
    await send("room_finished", { room: old });
    expect(
      await t.query(api.participants.list, { roomName: room.name }),
    ).toMatchObject([participant]);
    expect(await t.query(api.rooms.get, { name: room.name })).toMatchObject({
      sid: room.sid,
      info: { numParticipants: 1 },
    });
  });

  test("delayed leaves, aborts and room finishes cannot remove rejoined participants", async () => {
    const t = initConvexTest();
    const room = { name: "demo", sid: "RM_2" };
    const old = { identity: "alice", sid: "PA_1" };
    const current = { identity: "alice", sid: "PA_2" };
    for (const participant of [old, current]) {
      await t.mutation(internal.events.handleEvent, {
        payload: makeEvent("participant_joined", { room, participant }),
      });
    }
    for (const event of [
      "participant_left",
      "participant_connection_aborted",
    ]) {
      await t.mutation(internal.events.handleEvent, {
        payload: makeEvent(event, { room, participant: old }),
      });
    }
    await t.mutation(internal.events.handleEvent, {
      payload: makeEvent("room_finished", { room: { ...room, sid: "RM_1" } }),
    });
    expect(await t.query(api.rooms.get, { name: room.name })).toMatchObject(
      room,
    );
    expect(
      await t.query(api.participants.list, { roomName: room.name }),
    ).toMatchObject([current]);
  });

  test.each(["participant_left", "participant_connection_aborted"])(
    "late starts and joins after %s do not revive closed sessions",
    async (terminalEvent) => {
      const t = initConvexTest();
      const room = { name: "demo", sid: "RM_1" };
      const participant = { identity: "alice", sid: "PA_1" };
      for (const event of [
        "participant_joined",
        terminalEvent,
        "participant_joined",
      ]) {
        await t.mutation(internal.events.handleEvent, {
          payload: makeEvent(event, { room, participant }),
        });
      }
      expect(
        await t.query(api.participants.list, { roomName: room.name }),
      ).toEqual([]);
      for (const event of [
        "room_finished",
        "room_started",
        "participant_joined",
      ]) {
        await t.mutation(internal.events.handleEvent, {
          payload: makeEvent(event, {
            room,
            participant: { ...participant, sid: "PA_2" },
          }),
        });
      }
      expect(await t.query(api.rooms.get, { name: room.name })).toBeNull();
      expect(
        await t.query(api.events.list, { roomName: room.name }),
      ).toHaveLength(6);
    },
  );

  test("cleans all batches even if a room name is reused before cleanup runs", async () => {
    vi.useFakeTimers();
    try {
      const t = initConvexTest();
      const room = { name: "demo", sid: "RM_1" };
      const participant = { identity: "alice", sid: "PA_1" };
      await t.mutation(internal.events.handleEvent, {
        payload: makeEvent("room_started", { room }),
      });
      await t.run(async (ctx) => {
        for (let i = 0; i < 205; ++i) {
          await ctx.db.insert("participants", {
            roomName: room.name,
            roomSid: room.sid,
            sid: `PA_old_${i}`,
            identity: `user${i}`,
            joinedAt: Date.now(),
            lastEventAt: Date.now(),
          });
        }
      });
      await t.mutation(internal.events.handleEvent, {
        payload: makeEvent("room_finished", { room }),
      });
      await t.mutation(internal.events.handleEvent, {
        payload: makeEvent("participant_joined", {
          room: { ...room, sid: "RM_2" },
          participant,
        }),
      });
      expect(
        await t.query(api.participants.list, { roomName: room.name }),
      ).toMatchObject([participant]);
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      const remaining = await t.run((ctx) =>
        ctx.db.query("participants").take(2),
      );
      expect(remaining).toMatchObject([{ ...participant, roomSid: "RM_2" }]);
    } finally {
      vi.useRealTimers();
    }
  });
});
