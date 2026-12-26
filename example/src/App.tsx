import { useAction, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useLiveKitEvents, useLiveKitJoin } from "convex-livekit/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../convex/_generated/api";
import { connectToRoom, type RoomConnection } from "./roomConnection";
import "./App.css";

const eventPageSize = 20;

const statusText = {
  disconnected: "Disconnected",
  connecting: "Joining…",
  connected: "Connected",
  reconnecting: "Reconnecting…",
  failed: "Could not join the room. Check your connection and try again.",
};

const disconnectText = {
  lost: "Connection lost. Check your network before joining again.",
  closed: "The room has ended.",
  removed: "You were removed from the room.",
  replaced: "Another connection took over this identity.",
};

function RoomDashboard({
  state,
  demoKey,
}: {
  state: NonNullable<FunctionReturnType<typeof api.example.watchRoom>>;
  demoKey: string;
}) {
  const {
    events,
    status: eventStatus,
    loadMore,
  } = useLiveKitEvents(api.example.listRoomEvents, { demoKey }, eventPageSize);
  const join = useLiveKitJoin(api.example.joinRoom);
  const kick = useAction(api.example.kickParticipant);
  const end = useAction(api.example.endRoom);
  const [{ status, identity, reason }, setConnection] =
    useState<RoomConnection>({
      status: "disconnected",
    });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const active = status !== "disconnected" && status !== "failed";

  const disconnect = useRef<(() => void) | null>(null);
  useEffect(() => () => disconnect.current?.(), []);

  function toggleConnection() {
    if (disconnect.current) {
      disconnect.current();
      disconnect.current = null;
      setConnection({ status: "disconnected" });
      return;
    }
    // Only a user gesture can mint a new identity. The SDK owns reconnects.
    setConnection({ status: "connecting" });
    disconnect.current = connectToRoom(
      () => join({ demoKey }),
      (next) => {
        if (next.status === "failed" || next.status === "disconnected")
          disconnect.current = null;
        setConnection(next);
      },
    );
  }

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(false);
    try {
      await action();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section>
        <h2>{state.roomName}</h2>
        <p>Join without using your camera or microphone.</p>
        <p role="status">
          {reason ? disconnectText[reason] : statusText[status]}
        </p>
        <button onClick={toggleConnection}>
          {active ? "Leave room" : "Join room"}
        </button>
        {active && identity && (
          <p>
            Your identity <code>{identity}</code>
          </p>
        )}
        {error && (
          <p role="alert">
            The request failed. Check the Convex logs and try again.
          </p>
        )}
      </section>

      <section>
        <h2>Participants</h2>
        {!state.active && <p>Waiting for a room webhook from LiveKit.</p>}
        {state.active && !state.participants.length && (
          <p>No one has joined yet.</p>
        )}
        <ul>
          {state.participants.map(({ sid, name, joinedAt, identity }) => (
            <li key={sid}>
              <span>
                {name || sid} · joined {new Date(joinedAt).toLocaleTimeString()}
              </span>
              {state.isAdmin && identity && (
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => run(() => kick({ demoKey, identity }))}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        {state.isAdmin && state.active && (
          <button
            className="danger"
            disabled={busy}
            onClick={() => {
              if (window.confirm("End the room for everyone?"))
                void run(() => end({ demoKey }));
            }}
          >
            End room
          </button>
        )}
      </section>

      <section>
        <h2>Recent events</h2>
        {eventStatus === "LoadingFirstPage" && (
          <p role="status">Loading events…</p>
        )}
        {eventStatus === "Exhausted" && events.length === 0 && (
          <p>No webhooks yet.</p>
        )}
        <ul>
          {events.map(({ eventId, event, createdAt }) => (
            <li key={eventId}>
              <code>{event}</code>
              <span>{new Date(createdAt).toLocaleString()}</span>
            </li>
          ))}
        </ul>
        {eventStatus === "CanLoadMore" && (
          <button onClick={() => loadMore(eventPageSize)}>
            Load more events
          </button>
        )}
        {eventStatus === "LoadingMore" && (
          <p role="status">Loading more events…</p>
        )}
      </section>
    </>
  );
}

export default function App() {
  const [demoKey, setDemoKey] = useState("");
  const state = useQuery(api.example.watchRoom, demoKey ? { demoKey } : "skip");
  const checking = Boolean(demoKey) && state === undefined;
  return (
    <main>
      <header>
        <h1>LiveKit demo</h1>
        {demoKey && (
          <button onClick={() => setDemoKey("")}>
            {state ? "Close demo" : "Clear key"}
          </button>
        )}
      </header>
      {state ? (
        <RoomDashboard state={state} demoKey={demoKey} />
      ) : (
        <section>
          <p id="key-help">
            Enter the demo key configured in Convex. Never enter your LiveKit
            API secret.
          </p>
          <form
            method="post"
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const key = new FormData(form).get("demoKey");
              if (typeof key === "string") setDemoKey(key);
              form.reset();
            }}
          >
            <label htmlFor="demo-key">Demo key</label>
            <input
              id="demo-key"
              name="demoKey"
              type="password"
              aria-describedby="key-help"
              autoComplete="off"
              required
              disabled={checking}
            />
            <button disabled={checking}>
              {checking ? "Checking…" : "Open demo"}
            </button>
          </form>
          {state === null && (
            <p role="alert">The key is invalid or demo access is disabled.</p>
          )}
        </section>
      )}
    </main>
  );
}
