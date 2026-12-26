import type { CoreRoom } from "./livekit";

export type RoomConnection = {
  status:
    "disconnected" | "connecting" | "connected" | "reconnecting" | "failed";
  identity?: string;
  reason?: "removed" | "closed" | "replaced" | "lost";
};

export function connectToRoom(
  join: () => Promise<{ url: string; token: string; identity: string }>,
  update: (connection: RoomConnection) => void,
) {
  let room: CoreRoom | undefined;
  let cancelled = false;

  function leave() {
    if (cancelled) return;
    cancelled = true;
    void room
      ?.dispose()
      .catch(() => console.warn("Could not dispose LiveKit room."));
  }

  async function connect() {
    const [
      { CoreRoom, RoomEvent, ConnectionState, DisconnectReason },
      { url, token, identity },
    ] = await Promise.all([import("./livekit"), join()]);
    if (cancelled) return;

    room = new CoreRoom();
    let joined = false;
    room.on(RoomEvent.ConnectionStateChanged, (state) => {
      // The SDK follows Disconnected with a reason on the dedicated event.
      if (cancelled || state === ConnectionState.Disconnected) return;
      if (state === ConnectionState.Connected) joined = true;
      const status =
        state === ConnectionState.SignalReconnecting ? "reconnecting" : state;
      update({ status, identity });
    });
    room.on(RoomEvent.Disconnected, (reason) => {
      if (cancelled || !joined) return;
      // Do not mint a second identity or rejoin after an administrative action.
      leave();
      const cause =
        reason === DisconnectReason.PARTICIPANT_REMOVED
          ? "removed"
          : reason === DisconnectReason.ROOM_DELETED ||
              reason === DisconnectReason.ROOM_CLOSED
            ? "closed"
            : reason === DisconnectReason.DUPLICATE_IDENTITY
              ? "replaced"
              : reason === DisconnectReason.CLIENT_INITIATED
                ? undefined
                : "lost";
      update({ status: "disconnected", reason: cause });
    });
    await room.connect(url, token, {
      autoSubscribe: false,
      ...(import.meta.env.VITE_LIVEKIT_RELAY_ONLY === "true"
        ? { rtcConfig: { iceTransportPolicy: "relay" as const } }
        : {}),
    });
  }

  void connect().catch(() => {
    if (cancelled) return;
    leave();
    update({ status: "failed" });
  });

  return leave;
}
