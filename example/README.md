# LiveKit demo

The example uses [Clerk with Convex](https://docs.convex.dev/auth/clerk#react).
The component itself works with any auth provider. Every signed-in demo user can
join `demo-room` and view its recent activity. Use a development LiveKit
project.

## Set up the demo

1. Run `npm ci` from the repository root. Run `npx convex init` if you still
   need to choose a development deployment. Verify that the root `.env.local`
   contains `VITE_CONVEX_URL`.
2. Activate the
   [Convex integration in Clerk](https://dashboard.clerk.com/apps/setup/convex).
   Copy the Frontend API URL and the
   [publishable key](https://dashboard.clerk.com/last-active?path=api-keys) for
   the same Clerk application.
3. Add `VITE_CLERK_PUBLISHABLE_KEY=pk_test_...` to the root `.env.local`. Vite
   exposes variables prefixed with `VITE_` to browsers.
4. Set the following variables on the Convex development deployment using the
   dashboard or `npx convex env set`. Keep the LiveKit API secret on the server.

   | Variable                  | Value                                        |
   | ------------------------- | -------------------------------------------- |
   | `CLERK_JWT_ISSUER_DOMAIN` | Clerk Frontend API URL, including `https://` |
   | `LIVEKIT_URL`             | LiveKit server URL, including `wss://`       |
   | `LIVEKIT_API_KEY`         | LiveKit project API key                      |
   | `LIVEKIT_API_SECRET`      | Matching LiveKit API secret                  |

5. Run `npm run dev` and `npm run dev:frontend` in separate terminals from the
   repository root. Configure LiveKit to send signed webhooks to
   `https://<your-deployment>.convex.site/livekit/webhook`. A local deployment
   needs a publicly reachable HTTPS endpoint to receive LiveKit Cloud webhooks.

## Try it

Sign in, choose **Mint token**, and use the displayed URL and token with a
LiveKit client within ten minutes. The dashboard updates when LiveKit sends
webhooks. Signing out removes the dashboard and token from the page.

To enable moderation, set the optional Convex variable `LIVEKIT_DEMO_ADMIN` to
the full **Your identity** value shown after minting a token. Leave it unset to
disable moderation. Only that user can remove participants or end the room.
