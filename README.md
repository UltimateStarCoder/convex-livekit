# convex-livekit

[![npm version](https://badge.fury.io/js/convex-livekit.svg)](https://badge.fury.io/js/convex-livekit)

<!-- START: Include on https://convex.dev/components -->

A [Convex](https://convex.dev) component for [LiveKit](https://livekit.io).

- **Mint access tokens** server-side from a Convex action — no token endpoint to deploy.
- **Ingest LiveKit webhooks** straight into Convex tables, signed and verified, so your UI can subscribe reactively to room and participant state.
- **Manage rooms and participants** (delete room, remove participant, mute tracks, send data) with a small typed client wrapping `RoomServiceClient`.

Why this matters: LiveKit has no "subscribe to room state" backend API — clients normally use the WebRTC SDK and listen to in-room events. This component projects LiveKit's webhooks into Convex tables, so *any* Convex query becomes a reactive view of "who's in the room right now." Dashboards, admin panels, and non-WebRTC clients all get realtime updates with one `useQuery` call.

Found a bug? Feature request?
[File it here](https://github.com/UltimateStarCoder/convex-livekit/issues).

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

```
https://<your-convex-deployment>.convex.site/livekit/webhook
```

To customise the path, pass `{ path: "/your/path" }` to `registerRoutes`.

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
    const identity = (await ctx.auth.getUserIdentity())?.subject;
    if (!identity) throw new Error("not signed in");

    return await livekit.mintToken(ctx, {
      identity,
      grant: {
        room: args.room,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      },
      // ttlSeconds: 6 * 60 * 60,                 // default
      // attributes: { tier: "pro" },             // surfaces in webhooks
      // agentDispatch: [{ agentName: "support" }] // optional agent dispatch
    });
  },
});
```

The frontend hands `token` and `url` directly to a LiveKit client (e.g. `@livekit/components-react`).

### Subscribe to room state reactively

These queries are powered by the webhook-projected tables — no LiveKit API call per read.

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
  handler: (ctx, args) =>
    livekit.removeParticipant(ctx, {
      roomName: args.room,
      identity: args.identity,
    }),
});

export const endRoom = action({
  args: { room: v.string() },
  handler: (ctx, args) => livekit.deleteRoom(ctx, args.room),
});
```

Other methods: `createRoom`, `updateRoomMetadata`, `sendData`, `mutePublishedTrack`, `updateParticipant`, `getParticipant`.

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

All events are logged into the `events` table (indexed by `eventId`, `roomName`, and `event` name). Webhook delivery is deduplicated by `eventId`, so LiveKit's automatic retries are safe.

Signature verification happens inside `registerRoutes`: the route reads `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` from your app's env, hands the raw body + Authorization header to the component, and the component verifies with `WebhookReceiver` from `livekit-server-sdk` before writing to the database.

<!-- END: Include on https://convex.dev/components -->

## Running the example

```sh
npm i
npm run dev          # starts convex backend + watch build
npm run dev:frontend # starts the Vite app
```

Then in another shell, point a LiveKit project's webhook URL at your dev deployment and connect with any LiveKit client to see participants populate.

## Layout

```text
src/
├── component/
│   ├── convex.config.ts    defineComponent("convexLivekit")
│   ├── schema.ts           rooms, participants, events tables
│   ├── tokens.ts           access token mint action
│   ├── rooms.ts            reactive room queries + room admin actions
│   ├── participants.ts     reactive participant queries + admin actions
│   └── events.ts           webhook ingest action + state-projection mutation
└── client/
    └── index.ts            LiveKit class + registerRoutes helper
```
