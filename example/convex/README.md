# Example Convex backend

Follow the [example setup](../README.md) from the repository root.
`convex.config.ts` mounts the LiveKit component at `/livekit/` and supplies its
three LiveKit environment variables. Only `example.ts` uses the optional demo
keys. In your own app, apply your normal room membership checks before calling
the component.

Run `npm test -- example/convex` to test the public queries and actions.
