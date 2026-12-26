import { SignInButton, UserButton } from "@clerk/react";
import {
  Authenticated,
  AuthLoading,
  Unauthenticated,
  useAction,
  useQuery,
} from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../convex/_generated/api";
import "./App.css";

function RoomDashboard() {
  const state = useQuery(api.example.watchRoom);
  const events = useQuery(api.example.listRoomEvents);
  const join = useAction(api.example.joinRoom);
  const kick = useAction(api.example.kickParticipant);
  const end = useAction(api.example.endRoom);
  const [token, setToken] =
    useState<FunctionReturnType<typeof api.example.joinRoom>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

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

  if (!state) return <p>Loading room…</p>;
  return (
    <>
      <section>
        <h2>{state.roomName}</h2>
        <p>
          Mint a ten-minute token, then use it with a LiveKit client to join the
          room. Keep the token private.
        </p>
        <button
          disabled={busy}
          onClick={() => run(async () => setToken(await join({})))}
        >
          Mint token
        </button>
        {token && (
          <div className="token-block">
            <p>
              Connect URL <code>{token.url}</code>
            </p>
            <p>
              Your identity <code>{token.identity}</code>
            </p>
            <details>
              <summary>Show token</summary>
              <code>{token.token}</code>
            </details>
          </div>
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
                  onClick={() => run(() => kick({ identity }))}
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
                void run(() => end({}));
            }}
          >
            End room
          </button>
        )}
      </section>

      <section>
        <h2>Recent events</h2>
        {!events && <p>Loading events…</p>}
        {events?.length === 0 && <p>No webhooks yet.</p>}
        <ul>
          {events?.map(({ eventId, event, createdAt }) => (
            <li key={eventId}>
              <code>{event}</code>
              <span>{new Date(createdAt).toLocaleString()}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default function App() {
  return (
    <main>
      <header>
        <h1>LiveKit demo</h1>
        <Authenticated>
          <UserButton />
        </Authenticated>
      </header>
      <AuthLoading>
        <p>Checking your session…</p>
      </AuthLoading>
      <Unauthenticated>
        <p>
          Sign in to join the shared demo room and follow its activity in
          Convex.
        </p>
        <SignInButton mode="modal" />
      </Unauthenticated>
      <Authenticated>
        <RoomDashboard />
      </Authenticated>
    </main>
  );
}
