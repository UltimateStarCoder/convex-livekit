# Example Convex backend

Follow the [example setup](../README.md) from the repository root.
`convex.config.ts` mounts the LiveKit component at `/livekit/` and supplies its
typed environment variables. `auth.config.ts` configures Clerk. `example.ts`
checks user permissions before calling the component.

Run `npm test -- example/convex` to test the public queries and actions.
