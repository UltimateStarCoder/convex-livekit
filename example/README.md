# LiveKit demo

Join `demo-room` from a browser and watch LiveKit webhooks update a Convex
dashboard. This development example uses a shared demo key. You can use the
component with any auth provider. In your own app, check the caller's identity
and room permissions on the server before issuing tokens or moderating a room.

## Set up the demo

1. Run `npm ci` from the repository root. Run `npx convex init` if you still
   need to choose a development deployment. Verify that the root `.env.local`
   contains `VITE_CONVEX_URL`.
2. Use a development LiveKit project. Set these variables on your Convex
   development deployment using the dashboard or `npx convex env set`. Generate
   separate random values for the demo keys. Keep all of these variables out of
   the browser bundle. Vite exposes variables prefixed with `VITE_`.

   | Variable                 | Value                                           |
   | ------------------------ | ----------------------------------------------- |
   | `LIVEKIT_URL`            | LiveKit server URL, including `wss://`          |
   | `LIVEKIT_API_KEY`        | LiveKit project API key                         |
   | `LIVEKIT_API_SECRET`     | Matching LiveKit API secret                     |
   | `LIVEKIT_DEMO_KEY`       | Key for joining and viewing activity            |
   | `LIVEKIT_DEMO_ADMIN_KEY` | Optional key that also grants moderation access |

   Access is disabled when neither demo key is set.

3. Run `npm run dev` and `npm run dev:frontend` in separate terminals from the
   repository root. Configure LiveKit to send signed webhooks to
   `https://<your-deployment>.convex.site/livekit/webhook`. A local deployment
   needs a publicly reachable HTTPS endpoint to receive LiveKit Cloud webhooks.

## Try it

Enter your demo key and choose **Open demo**. Never paste your LiveKit API
secret into the demo. The app keeps the demo key in memory for the session.

Choose **Join room**. Convex assigns a new participant identity and issues a
ten-minute token. The
[LiveKit JS SDK](https://docs.livekit.io/reference/client-sdk-js/classes/Room.html)
connects directly from the browser. The demo uses no camera or microphone and
doesn't subscribe to remote tracks. Choose **Leave room** to disconnect while
watching the dashboard. **Close demo** disconnects and clears the demo key.

The demo loads LiveKit's experimental `livekit-client/core` entry and
`webrtc-adapter` on the first join. Use a modern browser with WebRTC, `WeakRef`,
and `Object.hasOwn`. When extending the demo, add the features you need in
`src/livekit.ts` so the browser loads only one copy of the SDK.

The connection status comes from the SDK. Participants and recent events update
when Convex receives LiveKit webhooks. If you're connected but don't see
yourself in the list, check the webhook configuration.

LiveKit handles transient signaling and media reconnects on the existing room.
The demo issues a fresh identity only when you choose **Join room**. A moderator
removal, room closure or exhausted connection retry ends the attempt.

For a network where direct media routes are unreliable, try setting
`VITE_LIVEKIT_RELAY_ONLY=true` in the example's local Vite environment and
restart the frontend. This requests relay-only ICE through LiveKit's TURN
servers. It requires a working TURN route and can increase latency. Leave it
unset for automatic transport selection. This setting affects only the browser
demo. A host app configures its own LiveKit SDK.

To try moderation, open the demo in a second tab with the admin key. Use
**Remove** to disconnect one participant or **End room** to disconnect everyone.
