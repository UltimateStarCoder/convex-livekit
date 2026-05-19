# convex-livekit

[![npm version](https://badge.fury.io/js/convex-livekit.svg)](https://badge.fury.io/js/convex-livekit)

<!-- START: Include on https://convex.dev/components -->

A [Convex](https://convex.dev) component for [LiveKit](https://livekit.io).

- **Mint access tokens** server-side from a Convex action — no token endpoint to deploy.
- **Ingest LiveKit webhooks** straight into Convex tables, signature-verified, so your UI can subscribe reactively to room and participant state.
- **Manage rooms and participants** (create, delete, remove participant, mute tracks, send data) over LiveKit's Twirp APIs.

Why this matters: LiveKit has no "subscribe to room state" backend API — clients normally use the WebRTC SDK and listen to in-room events. This component projects LiveKit's webhooks into Convex tables, so *any* Convex query becomes a reactive view of "who's in the room right now." Dashboards, admin panels, and non-WebRTC clients all get realtime updates with one `useQuery` call.

Found a bug? Feature request? [File it here](https://github.com/UltimateStarCoder/convex-livekit/issues).

## Installation

```sh
npm install convex-livekit
```

Set three environment variables in your Convex deployment (`npx convex env set`):

```sh
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=APIxxxxxxxx
LIVEKIT_API_SECRET=secretxxxxxx
```

Install the component in `convex/convex.config.ts`:

```ts
import { defineApp } from "convex/server";
import convexLivekit from "convex-livekit/convex.config.js";

const app = defineApp();
app.use(convexLivekit);
export default app;
```

Mount the webhook receiver in `convex/http.ts`:

```ts
import { httpRouter } from "convex/server";
import { registerRoutes } from "convex-livekit";
import { components } from "./_generated/api";

const http = httpRouter();
registerRoutes(http, components.convexLivekit);
export default http;
```

Then in the LiveKit Cloud dashboard (**Settings → Webhooks**), point the webhook URL at:

```text
https://<your-convex-deployment>.convex.site/livekit/webhook
```

Customise the path by passing `{ path: "/your/path" }` to `registerRoutes`.

## Usage

Construct a `LiveKit` client once per Convex module, passing in the component handle. The constructor reads `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` from your Convex environment unless you override them.

```ts
// convex/livekit.ts
import { v } from "convex/values";
import { LiveKit } from "convex-livekit";
import { components } from "./_generated/api";
import { action, query } from "./_generated/server";

const livekit = new LiveKit(components.convexLivekit);
```

### Mint a join token

```ts
export const joinRoom = action({
  args: { room: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    return await livekit.mintToken(ctx, {
      identity: identity.tokenIdentifier,
      grant: {
        room: args.room,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      },
    });
  },
});
```

The frontend hands `token` and `url` directly to a LiveKit client (`@livekit/components-react`, `@livekit/react-native`, etc).

### Subscribe to room state reactively

These queries read from the webhook-projected tables — no LiveKit API call per read.

```ts
export const watchRoom = query({
  args: { name: v.string() },
  handler: async (ctx, args) => ({
    room: await livekit.getRoom(ctx, args.name),
    participants: await livekit.listParticipants(ctx, args.name),
  }),
});

export const listActiveRooms = query({
  args: {},
  handler: (ctx) => livekit.listRooms(ctx),
});

export const recentEvents = query({
  args: { name: v.string() },
  handler: (ctx, args) =>
    livekit.listEvents(ctx, { roomName: args.name, limit: 50 }),
});
```

In React:

```tsx
const state = useQuery(api.livekit.watchRoom, { name: "demo-room" });
// state.room, state.participants — both update live as webhooks fire
```

### Server-side room admin

```ts
export const kick = action({
  args: { room: v.string(), identity: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    return livekit.removeParticipant(ctx, {
      roomName: args.room,
      identity: args.identity,
    });
  },
});

export const endRoom = action({
  args: { room: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    return livekit.deleteRoom(ctx, args.room);
  },
});
```

Other methods: `createRoom`, `updateRoomMetadata`, `sendData`, `mutePublishedTrack`, `updateParticipant`, `getParticipant`, `healthCheck`, `reconcileRooms`.

## Security & auth

The component is **stateless about your users.** It knows nothing about who is calling, only about LiveKit rooms and participants. Two rules:

1. **Never expose `components.convexLivekit.*` directly to clients.** Always wrap the LiveKit methods inside an authenticated app-side mutation, query, or action that calls `ctx.auth.getUserIdentity()` first.
2. **Derive the LiveKit `identity` from `ctx.auth`, not from a function argument.** Accepting an `identity: string` argument would let any caller mint a token for any user.

The webhook endpoint is signature-verified using your `LIVEKIT_API_SECRET` (HMAC-SHA256 over a JWT in the `Authorization` header, plus a SHA-256 body digest in the JWT claim). Forged events are dropped and logged with `console.error`; legitimate events from your LiveKit project are inserted atomically.

## Background maintenance

Two crons keep the projected tables clean:

- **Events purge** is built into the component and runs hourly, deleting events older than 7 days. Override by writing your own cron in the app's `crons.ts` that calls `components.convexLivekit.events.purge`.
- **Stale room reconciliation** ships as an action you schedule yourself (it needs your LiveKit credentials, which only the app has). Example:

  ```ts
  // convex/crons.ts
  import { cronJobs } from "convex/server";
  import { internal } from "./_generated/api";

  const crons = cronJobs();
  crons.interval("livekit-reconcile", { minutes: 10 }, internal.livekit.reconcile, {});
  export default crons;

  // convex/livekit.ts (add to your LiveKit module)
  export const reconcile = internalAction({
    args: {},
    handler: (ctx) => livekit.reconcileRooms(ctx),
  });
  ```

## How it works

| Webhook event                           | Effect                                                                      |
| --------------------------------------- | --------------------------------------------------------------------------- |
| `room_started`                          | Insert/replace row in `rooms` table.                                        |
| `room_finished`                         | Delete the `rooms` row and any lingering `participants` rows for that room. |
| `participant_joined`                    | Insert/replace row in `participants` table.                                 |
| `participant_left`                      | Delete the matching `participants` row.                                     |
| `participant_connection_aborted`        | Delete the matching `participants` row.                                     |
| `track_published` / `track_unpublished` | Logged to `events` table only.                                              |
| `egress_*`, `ingress_*`                 | Logged to `events` table only.                                              |

All events are inserted into the `events` table (indexed by `eventId`, `roomName`, `event`, and `createdAt`) inside a single transaction with the state-table change. Dedup is by `eventId`, so LiveKit's automatic retries are safe.

## Runtime notes

The component is implemented in pure V8 — it uses `jose` (web-standard JWT) and `fetch` for LiveKit's Twirp APIs, with no `livekit-server-sdk` dependency. That means every action runs in Convex's default runtime (no `"use node"` files), and the component works seamlessly inside Convex deployments.

<!-- END: Include on https://convex.dev/components -->

## Running the example

```sh
npm i
npm run dev          # starts convex backend + watch build
npm run dev:frontend # starts the Vite app
```

Then point a LiveKit project's webhook URL at your dev deployment and connect any LiveKit client to see participants populate.

## Layout

```text
src/
├── component/
│   ├── convex.config.ts    defineComponent("convexLivekit")
│   ├── schema.ts           rooms, participants, events tables
│   ├── lk.ts               jose-based JWT signing/verifying + Twirp RPC helper
│   ├── tokens.ts           access token mint action
│   ├── rooms.ts            reactive room queries + room admin actions
│   ├── participants.ts     reactive participant queries + admin actions
│   ├── events.ts           webhook ingest + state-projection mutation
│   └── crons.ts            hourly events purge
├── client/
│   └── index.ts            LiveKit class + registerRoutes helper
└── react/
    └── index.ts            useLiveKitRoom hook
```
