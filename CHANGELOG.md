# Changelog

## Unreleased

- Require Convex 1.52. Configure LiveKit through typed component environment
  variables and mount its webhook with `httpPrefix`. The client no longer takes
  credentials or exports `registerRoutes`.
- Return the connection URL with signed tokens, scope RoomService grants and
  reject unauthenticated webhooks.
- Store event identifiers and timestamps instead of raw webhook bodies. Use Unix
  milliseconds in the projection and scope cleanup to individual sessions. Use a
  fresh component instance or migrate existing development data before deploying
  this schema.
- Add Clerk sign-in and optional administrator access to the example.
