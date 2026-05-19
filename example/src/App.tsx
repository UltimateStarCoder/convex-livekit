import "./App.css";
import { useAction, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../convex/_generated/api";

type TokenResponse = {
  token: string;
  identity: string;
  expiresAt: number;
  url: string;
};

function RoomDashboard({ roomName }: { roomName: string }) {
  const state = useQuery(api.example.watchRoom, { name: roomName });
  const events = useQuery(api.example.listRoomEvents, {
    name: roomName,
    limit: 20,
  });
  const kick = useAction(api.example.kickParticipant);
  const end = useAction(api.example.endRoom);

  return (
    <div className="panel">
      <h3>Room: {roomName}</h3>
      <div className="meta">
        {state === undefined
          ? "Loading…"
          : state.room
            ? `${state.room.info.numParticipants ?? 0} participants · sid ${state.room.sid}`
            : "No active room with this name yet. Join from a LiveKit client to populate."}
      </div>

      <h4>Participants ({state?.participants.length ?? 0})</h4>
      <ul>
        {(state?.participants ?? []).map((p) => (
          <li key={p._id}>
            <strong>{p.identity}</strong>
            {p.name ? ` (${p.name})` : null} · joined{" "}
            {new Date(p.joinedAt).toLocaleTimeString()}
            <button
              className="danger"
              onClick={() => kick({ room: roomName, identity: p.identity })}
            >
              Remove
            </button>
          </li>
        ))}
        {state?.participants.length === 0 && <li className="muted">(empty)</li>}
      </ul>

      <h4>Recent events</h4>
      <ul className="event-log">
        {(events ?? []).map((e) => (
          <li key={e._id}>
            <code>{e.event}</code>
            {e.participantIdentity ? ` · ${e.participantIdentity}` : null}
            {e.trackSid ? ` · track ${e.trackSid}` : null}
          </li>
        ))}
        {events?.length === 0 && <li className="muted">(no events yet)</li>}
      </ul>

      <button className="danger" onClick={() => end({ room: roomName })}>
        End room
      </button>
    </div>
  );
}

function App() {
  const [room, setRoom] = useState("demo-room");
  const [identity, setIdentity] = useState("alice");
  const [token, setToken] = useState<TokenResponse | null>(null);
  const join = useAction(api.example.joinRoom);
  const rooms = useQuery(api.example.listActiveRooms);

  const handleJoin = async () => {
    const result = await join({ room, identity });
    setToken(result);
  };

  return (
    <div className="container">
      <h1>convex-livekit demo</h1>
      <p className="muted">
        Mint a join token from Convex, then watch reactive room state populate
        as LiveKit webhooks fire.
      </p>

      <div className="panel">
        <h3>Join a room</h3>
        <label>
          Room name
          <input value={room} onChange={(e) => setRoom(e.target.value)} />
        </label>
        <label>
          Identity
          <input
            value={identity}
            onChange={(e) => setIdentity(e.target.value)}
          />
        </label>
        <button onClick={handleJoin}>Mint token</button>
        {token && (
          <div className="token-block">
            <div>
              Connect URL: <code>{token.url}</code>
            </div>
            <div>
              Token: <code className="break">{token.token}</code>
            </div>
            <div className="muted">
              Use these with a LiveKit client (e.g. @livekit/components-react)
              to actually join the room.
            </div>
          </div>
        )}
      </div>

      <RoomDashboard roomName={room} />

      <div className="panel">
        <h3>All active rooms ({rooms?.length ?? 0})</h3>
        <ul>
          {(rooms ?? []).map((r) => (
            <li key={r._id}>
              <strong>{r.name}</strong> · {r.info.numParticipants ?? 0}{" "}
              participants
            </li>
          ))}
          {rooms?.length === 0 && (
            <li className="muted">
              (no active rooms — webhooks haven't reported any yet)
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}

export default App;
