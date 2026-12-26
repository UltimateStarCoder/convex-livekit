import type { Room } from "livekit-client";

export type RoomConnection = {
  status:
    "disconnected" | "connecting" | "connected" | "reconnecting" | "failed";
  identity?: string;
};

export function connectToRoom(
  join: () => Promise<{ url: string; token: string; identity: string }>,
  update: (connection: RoomConnection) => void,
) {
  let room: Room | undefined;
  let cancelled = false;

  async function connect() {
    const [{ Room, RoomEvent, ConnectionState }, { url, token, identity }] =
      await Promise.all([import("livekit-client"), join()]);
    if (cancelled) return;

    room = new Room();
    let joined = false;
    room.on(RoomEvent.ConnectionStateChanged, (state) => {
      if (cancelled) return;
      // During the initial connection, connect() reports failures itself.
      if (state === ConnectionState.Disconnected && !joined) return;
      if (state === ConnectionState.Connected) joined = true;
      const status =
        state === ConnectionState.SignalReconnecting ? "reconnecting" : state;
      update({ status, identity });
    });
    await room.connect(url, token, { autoSubscribe: false });
  }

  void connect().catch(() => {
    if (!cancelled) update({ status: "failed" });
  });

  return () => {
    // Leaving or closing the demo can race with the token request or SDK events.
    cancelled = true;
    void room
      ?.dispose()
      .catch(() => console.warn("Could not dispose LiveKit room."));
  };
}
