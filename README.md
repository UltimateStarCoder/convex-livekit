# convex-livekit

<!-- START: Include on https://convex.dev/components -->

Issue tokens, manage rooms, dispatch agents, record and stream media, and route
calls from [Convex](https://convex.dev). Subscribe to room, participant and
media state through reactive queries. The component runs in the default Convex
runtime with `jose` and LiveKit's server APIs. Your app owns user authentication
and decides who can enter, observe, or moderate each room.

The component uses Convex File Storage, HTTP actions, reactive queries and
scheduled mutations. Each installation also includes a private
[Workpool](https://www.convex.dev/components/workpool) for
[optional room recovery](docs/maintenance.md#recovery-behavior). The app only
needs to mount `convexLivekit`.

## Install

Use Convex 1.52 or later in the 1.x series. Before publication, run
`npm ci && npm pack` in this repository and install the resulting tarball in
your app with `npm install /path/to/convex-livekit-0.1.0.tgz`. The
[included example](example/README.md) already uses the local build.

Configure these values on your Convex **backend** with the dashboard or the
interactive CLI. Use the WebSocket URL, such as
`wss://your-project.livekit.cloud`. Keep the API key and secret out of frontend
environment variables.

```sh
npx convex env set LIVEKIT_URL
npx convex env set LIVEKIT_API_KEY
npx convex env set LIVEKIT_API_SECRET
```

In `convex/convex.config.ts`, pass the environment references to the component
and choose where to mount its HTTP route. Merge these declarations into your
existing app configuration if you already have one.

```ts
import { defineApp } from "convex/server";
import { v } from "convex/values";
import convexLivekit from "convex-livekit/convex.config.js";

const app = defineApp({
  env: {
    LIVEKIT_URL: v.string(),
    LIVEKIT_API_KEY: v.string(),
    LIVEKIT_API_SECRET: v.string(),
  },
});

app.use(convexLivekit, {
  env: {
    LIVEKIT_URL: app.env.LIVEKIT_URL,
    LIVEKIT_API_KEY: app.env.LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET: app.env.LIVEKIT_API_SECRET,
  },
  httpPrefix: "/livekit/",
});

export default app;
```

Run `npx convex dev` in your app to install the component and generate bindings.
Configure [LiveKit webhooks](https://docs.livekit.io/home/server/webhooks/) to
POST to `https://<your-deployment>.convex.site/livekit/webhook` using the same
API key. The component defines `/webhook` and private `/recordings/` routes.
Convex supplies the prefix. Omit `httpPrefix` if you only use token or
RoomService actions. Reactive room state requires webhook delivery.

## Issue a join token

This example grants every authenticated user access to one shared room. For
private rooms, check membership on the server before issuing a token or
returning room data. Derive the participant identity and grants on the server.

```ts
// convex/calls.ts
import { LiveKit } from "convex-livekit";
import { components } from "./_generated/api";
import { action, query } from "./_generated/server";

const livekit = new LiveKit(components.convexLivekit);
const roomName = "demo-room";

export const join = action({
  args: {},
  handler: async (ctx) => {
    const user = await ctx.auth.getUserIdentity();
    if (!user) throw new Error("Not authenticated");
    return livekit.mintToken(ctx, {
      identity: user.tokenIdentifier,
      name: user.name,
      ttlSeconds: 600,
      grant: {
        room: roomName,
        roomJoin: true,
        canSubscribe: true,
        canPublish: true,
      },
    });
  },
});

export const watch = query({
  args: {},
  handler: async (ctx) => {
    if (!(await ctx.auth.getUserIdentity()))
      throw new Error("Not authenticated");
    const participants = await livekit.listParticipants(ctx, roomName);
    return participants
      .filter((p) => !p.permission?.hidden)
      .map(({ sid, name, joinedAt }) => ({ sid, name, joinedAt }));
  },
});
```

Pass the returned `url` and `token` to a LiveKit client to connect. `expiresAt`
is the token expiration in Unix seconds. Subscribe with
`useQuery(api.calls.watch)` in an authenticated React subtree. The optional
`convex-livekit/react` entry point also exports `useLiveKitRoom` for apps with
separate room and participant queries.

## Dispatch a LiveKit agent

For a new room, pass LiveKit's `roomConfig` on the join token. Choose the agent
and dispatch settings on the server. The agent must already be running and
registered with LiveKit under the specified name.

```ts
return livekit.mintToken(ctx, {
  identity: user.tokenIdentifier,
  grant: { roomJoin: true, room: roomName },
  roomConfig: {
    emptyTimeout: 120,
    agents: [{ agentName: "support", attributes: { language: "en" } }],
  },
});
```

You can also pass `agents` directly to `createRoom`. Both paths support room
presets, tags and timeouts. `listEvents(ctx, { roomName })` includes the job and
dispatch IDs from agent start and end webhooks. Dispatch metadata is visible to
anyone holding the token. Keep secrets out of it.

## Record directly to Convex

Use [automatic cloud recording](docs/media.md#automatic-recording-to-convex) for
a new room after checking permissions and consent. LiveKit encodes the room and
sends an HLS playlist and its segments directly to Convex File Storage. No
separate storage account or always-on recorder is needed.

```ts
// In a trusted Convex action after the app has verified consent.
const { name, sid, recordingId } = await livekit.createRecordedRoom(ctx, {
  name: crypto.randomUUID(),
  consentConfirmed: true,
  retentionDays: 7,
});
```

Store the recording ID with the owner and room SID. Use `getRecording` or
`paginateRecordings` to watch status. Authorize playback before requesting a
short-lived URL with `getRecordingPlayback`. Ordinary rooms keep recording off.

## Server API

Call these methods on the `LiveKit` instance. The first argument is the Convex
function context. Use an app-side role check for all administrative operations.
Filter private fields and hidden participants before exposing results to other
users.

| Goal                                                                             | Methods and guides                                                                                                                                                           |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Issue tokens and manage rooms                                                    | `mintToken`, `createRoom`, `deleteRoom`, `updateRoomMetadata`, `sendData`, `listLiveRooms`                                                                                   |
| Read reactive state                                                              | `getRoom`, `listRooms`, `getParticipant`, `listParticipants`, `listEvents`, `getMediaSession`, `listMediaSessions`                                                           |
| [Manage participants](docs/rooms-agents.md)                                      | `getLiveParticipant`, `listLiveParticipants`, `updateParticipant`, `removeParticipant`, `mutePublishedTrack`, `moveParticipant`, `forwardParticipant`, `updateSubscriptions` |
| [Dispatch agents in existing rooms](docs/rooms-agents.md#dispatch-a-named-agent) | `createDispatch`, `listDispatch`, `getDispatch`, `deleteDispatch`                                                                                                            |
| [Record and stream](docs/media.md)                                               | Room, participant, track, track composite and web egress. RTMP, WHIP and URL ingress. Live status and management actions.                                                    |
| [Set up telephony](docs/sip.md)                                                  | Inbound and outbound SIP trunks, dispatch rules, dialing, transfers and sensitive input controls                                                                             |
| [Connect WhatsApp and Twilio](docs/connectors.md)                                | WhatsApp calling and Twilio Media Streams via LiveKit Connector                                                                                                              |
| [Paginate and subscribe in React](docs/react.md)                                 | `paginateRooms`, `paginateParticipants`, `paginateEvents`, `paginateMediaSessions`, and typed hooks                                                                          |
| [Operate the component](docs/maintenance.md)                                     | `configure`, `getSettings`, `healthCheck`, `reconcileRooms`, callbacks and automatic recovery                                                                                |

Reactive reads work in queries, mutations and actions. Make network calls from
actions. Change settings from a trusted mutation. Use app-side checks before
dialing, recording, streaming or passing a destination to LiveKit. These
operations may incur provider charges.

- Room and event lists default to 100 items. Participants default to 200. List
  limits are capped at 500. Events are ordered newest first.
- `updateParticipant` replaces the permission set when `permission` is provided.
  Include all permissions the participant should retain. Omit `permission` for a
  metadata-only change.
- Token grants use LiveKit's lowercase names such as `"microphone"` and
  `"call_input"`. Participant updates use protobuf names such as `"MICROPHONE"`
  and `"SC_CALL_INPUT"`. Access to sensitive call input is opt-in. Only grant it
  to a trusted participant that needs it.
- `healthCheck` lists rooms on the LiveKit server. `reconcileRooms` checks local
  sessions in batches and prunes missing ones. Use `listLiveRooms(ctx)` for
  fresh room information. Pass `{ names: ["studio"] }` to scope the request.

## Webhooks and retention

The HTTP action verifies the signed JWT and the digest of the exact request
body. It returns 401 for invalid authorization, 400 for malformed signed events,
413 for bodies over 256 KiB and 500 for persistence failures. Verified retries
return 200. Within the retention window, an event ID is applied only once.

Room starts and participant joins establish active sessions. Leaves, aborted
connections and room finishes remove matching sessions. Cleanup continues in
batches for large rooms. Delayed events from old sessions cannot remove a
replacement session with the same name.

The event log stores event type, timestamp and identifiers. It excludes raw
payloads, TURN passwords and stream keys. Active room and participant records
can include metadata. Stored timestamps are Unix milliseconds. An hourly job
removes events older than seven days by default.

Use `await livekit.configure(ctx, { retentionDays: 14, autoReconcile: true })`
in a trusted mutation to enable ten-minute room and participant recovery across
the whole LiveKit project. It is off by default. Register an internal mutation
as `onEvent` to receive sanitized notifications asynchronously. See the
[maintenance guide](docs/maintenance.md) for the callback signature, retry
behavior and recovery limits.

<!-- END: Include on https://convex.dev/components -->

## Development

Use Node 24 or 26. Run `npm ci`, `npm run check` and `npm audit` from the
repository root. The checks build the package, run the tests, type-check the
library and example, lint, and bundle the demo. TypeScript 7 supplies `tsc`. The
TypeScript 6 compatibility package supports tools that use its JavaScript API.
The lint plugin override keeps its parser and utilities aligned with
`typescript-eslint`.

The [example setup guide](example/README.md) covers developer credentials,
joining a room with the LiveKit browser SDK and optional moderation. The demo's
access keys are separate from the component. The component has no dependency on
a specific auth provider or the browser SDK. `npm run build:codegen` regenerates
the component API and builds the library. `npm run test:e2e` pushes the example
to your selected development deployment.

To test a consuming app, register `convex-livekit/test` with `convex-test`
0.0.76 or later. See [the named component test](src/client/index.test.ts) and
[example app tests](example/convex/example.test.ts). Supply dummy LiveKit values
through Vitest's `test.env` as in [vitest.config.js](vitest.config.js).
