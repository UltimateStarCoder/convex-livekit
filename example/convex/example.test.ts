/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { LiveKit } from "convex-livekit";
import component from "convex-livekit/test";
import { decodeJwt } from "jose";
import { afterEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api.js";
import schema from "./schema.js";

const modules = import.meta.glob(["./**/*.*s", "!./**/*.test.ts"]);
const tokenIdentifier = "https://example.clerk.accounts.dev|user_123";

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

test("anonymous callers cannot mint tokens, read activity or moderate", async () => {
  const t = initConvexTest();
  await expect(t.action(api.example.joinRoom)).rejects.toThrow(
    "Not authenticated",
  );
  await expect(t.query(api.example.watchRoom)).rejects.toThrow(
    "Not authenticated",
  );
  await expect(t.query(api.example.listRoomEvents)).rejects.toThrow(
    "Not authenticated",
  );
  await expect(t.action(api.example.endRoom)).rejects.toThrow(
    "Not authenticated",
  );
  await expect(
    t.action(api.example.kickParticipant, { identity: "target" }),
  ).rejects.toThrow("Not authenticated");
});

test("join tokens use the signed-in identity and only grant access to the demo room", async () => {
  const t = initConvexTest().withIdentity({ tokenIdentifier });
  const result = await t.action(api.example.joinRoom);
  expect(result.identity).toBe(tokenIdentifier);
  expect(result.url).toBe(process.env.LIVEKIT_URL);
  const claims = decodeJwt(result.token);
  expect(claims.sub).toBe(tokenIdentifier);
  expect(claims.video).toEqual({
    room: "demo-room",
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });
  expect(result.expiresAt).toBe(claims.iat! + 600);
});

test("participants only receive the fields needed to render the dashboard", async () => {
  vi.stubEnv("LIVEKIT_DEMO_ADMIN", undefined);
  const t = initConvexTest().withIdentity({ tokenIdentifier });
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
  const events = vi.spyOn(LiveKit.prototype, "listEvents").mockResolvedValue([
    {
      _id: "event",
      _creationTime: 0,
      eventId: "EV",
      event: "participant_joined",
      createdAt: 123,
      participantIdentity: "other",
      roomName: "demo-room",
    },
  ]);
  const state = await t.query(api.example.watchRoom);
  expect(state.isAdmin).toBe(false);
  expect(state.participants).toEqual([
    { sid: "PA", joinedAt: 123, name: "Alex" },
  ]);
  expect(participants).toHaveBeenCalledWith(expect.anything(), "demo-room");
  expect(await t.query(api.example.listRoomEvents)).toEqual([
    { eventId: "EV", event: "participant_joined", createdAt: 123 },
  ]);
  expect(events).toHaveBeenCalledWith(expect.anything(), {
    roomName: "demo-room",
    limit: 20,
  });
});

test("only the configured full token identifier can moderate the demo room", async () => {
  vi.stubEnv("LIVEKIT_DEMO_ADMIN", tokenIdentifier);
  const fetch = vi.fn(async (_url: string, _options: RequestInit) =>
    Response.json({}),
  );
  vi.stubGlobal("fetch", fetch);
  const t = initConvexTest();
  const other = t.withIdentity({
    tokenIdentifier: "https://another.example|user_123",
  });
  await expect(other.action(api.example.endRoom)).rejects.toThrow(
    "Administrator access required",
  );
  await expect(
    other.action(api.example.kickParticipant, { identity: "target" }),
  ).rejects.toThrow("Administrator access required");
  expect(fetch).not.toHaveBeenCalled();

  const admin = t.withIdentity({ tokenIdentifier });
  expect((await admin.query(api.example.watchRoom)).isAdmin).toBe(true);
  await admin.action(api.example.kickParticipant, { identity: "target" });
  await admin.action(api.example.endRoom);
  expect(
    fetch.mock.calls.map(([, options]) => JSON.parse(String(options.body))),
  ).toEqual([{ room: "demo-room", identity: "target" }, { room: "demo-room" }]);
});
