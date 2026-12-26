import { beforeEach, expect, it, vi } from "vitest";
import { ConnectionState, RoomEvent } from "livekit-client";
import { connectToRoom } from "./roomConnection";

const room = vi.hoisted(() => ({
  connect: vi.fn<() => Promise<void>>(),
  dispose: vi.fn(async () => {}),
  on: vi.fn<
    (event: RoomEvent, handle: (state: ConnectionState) => void) => void
  >(),
}));

vi.mock("livekit-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("livekit-client")>()),
  Room: class {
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

beforeEach(() => vi.clearAllMocks());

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
  expect(update.mock.calls.map(([state]) => state)).toEqual([
    { status: "connected", identity: "demo" },
    { status: "reconnecting", identity: "demo" },
    { status: "connected", identity: "demo" },
    { status: "disconnected", identity: "demo" },
  ]);
  leave();
  expect(room.dispose).toHaveBeenCalledOnce();
  emit(ConnectionState.Connected);
  expect(update).toHaveBeenCalledTimes(4);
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
