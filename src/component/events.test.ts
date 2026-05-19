/// <reference types="vite/client" />

import { describe, expect, test } from "vitest";
import { initConvexTest } from "./setup.test.js";
import { api, internal } from "./_generated/api.js";

function makeEvent(
  event: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: overrides.id ?? `evt-${Math.random().toString(36).slice(2)}`,
    event,
    createdAt: Math.floor(Date.now() / 1000),
    ...overrides,
  };
}

describe("events.handleEvent — projection", () => {
  test("room_started inserts a rooms row", async () => {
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
