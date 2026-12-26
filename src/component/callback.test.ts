/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { createFunctionHandle, makeFunctionReference } from "convex/server";
import { v } from "convex/values";
import { expect, test, vi } from "vitest";
import { liveKitEvent, type LiveKitEvent } from "../event.js";
import { api, internal } from "./_generated/api.js";
import { internalMutation } from "./_generated/server.js";
import { normalizeEvent } from "./events.js";
import schema from "./schema.js";

test("callbacks are scheduled once per event, receive only identifiers, and can be cleared", async () => {
  vi.useFakeTimers();
  try {
    const notify = vi.fn();
    const t = convexTest({
      schema,
      modules: {
        ...import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]),
        "./receiver.ts": async () => ({
          receive: internalMutation({
            args: { event: liveKitEvent },
            returns: v.null(),
            handler: async (_ctx, { event }) => {
              notify(event);
              return null;
            },
          }),
        }),
      },
    });
    const receive = makeFunctionReference<
      "mutation",
      { event: LiveKitEvent },
      null
    >("receiver:receive");
    const handle = await t.run(() => createFunctionHandle(receive));
    await t.mutation(api.settings.configure, { onEvent: handle });
    const payload = normalizeEvent({
      event: "room_started",
      id: "EV",
      createdAt: 120,
      room: { sid: "RM", name: "studio", metadata: "private" },
    })!;
    await t.mutation(internal.events.handleEvent, { payload });
    await t.mutation(internal.events.handleEvent, { payload });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith({
      event: "room_started",
      eventId: "EV",
      createdAt: 120000,
      roomSid: "RM",
      roomName: "studio",
    });
    await t.mutation(api.settings.configure, { onEvent: null });
    await t.mutation(internal.events.handleEvent, {
      payload: { ...payload, eventId: "another" },
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(notify).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});
