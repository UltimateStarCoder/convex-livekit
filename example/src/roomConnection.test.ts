import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ConnectionState, DisconnectReason, RoomEvent } from "./livekit";
import { connectToRoom } from "./roomConnection";

const room = vi.hoisted(() => ({
  connect: vi.fn<() => Promise<void>>(),
  dispose: vi.fn(async () => {}),
  on: vi.fn<
    (
      event: RoomEvent,
      handle: (state: ConnectionState | DisconnectReason) => void,
    ) => void
  >(),
}));

vi.mock("livekit-client/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("livekit-client/core")>()),
  CoreRoom: class {
    connect = room.connect;
    dispose = room.dispose;
    on = room.on;
  },
}));

const credentials = {
  url: "wss://test.invalid",
  token: "secret",
  identity: "demo",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("VITE_LIVEKIT_RELAY_ONLY", "false");
});
afterEach(() => vi.unstubAllEnvs());

it("shows connection changes without exposing credentials or subscribing to tracks", async () => {
  const update = vi.fn();
  const leave = connectToRoom(async () => credentials, update);
  await vi.dynamicImportSettled();
  expect(room.connect).toHaveBeenCalledWith(
    credentials.url,
    credentials.token,
    {
      autoSubscribe: false,
    },
  );
  const [event, emit] = room.on.mock.calls[0];
  expect(event).toBe(RoomEvent.ConnectionStateChanged);
  emit(ConnectionState.Connected);
  emit(ConnectionState.SignalReconnecting);
  emit(ConnectionState.Connected);
  emit(ConnectionState.Disconnected);
  room.on.mock.calls[1][1](DisconnectReason.CLIENT_INITIATED);
  expect(update.mock.calls.map(([state]) => state)).toEqual([
    { status: "connected", identity: "demo" },
    { status: "reconnecting", identity: "demo" },
    { status: "connected", identity: "demo" },
    { status: "disconnected" },
  ]);
  leave();
  expect(room.dispose).toHaveBeenCalledOnce();
  emit(ConnectionState.Connected);
  expect(update).toHaveBeenCalledTimes(4);
});

it.each([
  [DisconnectReason.PARTICIPANT_REMOVED, "removed"],
  [DisconnectReason.ROOM_DELETED, "closed"],
  [DisconnectReason.ROOM_CLOSED, "closed"],
  [DisconnectReason.DUPLICATE_IDENTITY, "replaced"],
  [DisconnectReason.CONNECTION_TIMEOUT, "lost"],
] as const)(
  "keeps one identity and stops on terminal disconnect %s",
  async (reason, message) => {
    const join = vi.fn(async () => credentials);
    const update = vi.fn();
    const leave = connectToRoom(join, update);
    await vi.dynamicImportSettled();
    const [[, state], [event, ended]] = room.on.mock.calls;
    expect(event).toBe(RoomEvent.Disconnected);
    state(ConnectionState.Connected);
    state(ConnectionState.Reconnecting);
    state(ConnectionState.Connected);
    state(ConnectionState.Disconnected);
    ended(reason);
    state(ConnectionState.Connected);
    leave();
    expect(update).toHaveBeenLastCalledWith({
      status: "disconnected",
      reason: message,
    });
    expect(join).toHaveBeenCalledOnce();
    expect(room.connect).toHaveBeenCalledOnce();
    expect(room.dispose).toHaveBeenCalledOnce();
  },
);

it("uses LiveKit's own relay servers only when explicitly configured", async () => {
  vi.stubEnv("VITE_LIVEKIT_RELAY_ONLY", "true");
  const leave = connectToRoom(async () => credentials, vi.fn());
  await vi.dynamicImportSettled();
  expect(room.connect).toHaveBeenCalledWith(
    credentials.url,
    credentials.token,
    {
      autoSubscribe: false,
      rtcConfig: { iceTransportPolicy: "relay" },
    },
  );
  leave();
});

it("ignores a token returned after closing the demo", async () => {
  const pending = Promise.withResolvers<typeof credentials>();
  const update = vi.fn();
  const leave = connectToRoom(() => pending.promise, update);
  leave();
  pending.resolve(credentials);
  await vi.dynamicImportSettled();
  expect(room.connect).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it("disposes a room while connecting and ignores the cancellation error", async () => {
  const pending = Promise.withResolvers<void>();
  room.connect.mockReturnValueOnce(pending.promise);
  const update = vi.fn();
  const leave = connectToRoom(async () => credentials, update);
  await vi.dynamicImportSettled();
  leave();
  expect(room.dispose).toHaveBeenCalledOnce();
  pending.reject(new Error("cancelled"));
  await vi.dynamicImportSettled();
  expect(update).not.toHaveBeenCalled();
});

it("reports connection errors without displaying SDK error details", async () => {
  room.connect.mockRejectedValueOnce(new Error(credentials.token));
  const update = vi.fn();
  const leave = connectToRoom(async () => credentials, update);
  await vi.dynamicImportSettled();
  expect(update).toHaveBeenCalledWith({ status: "failed" });
  leave();
  expect(room.dispose).toHaveBeenCalledOnce();
});
