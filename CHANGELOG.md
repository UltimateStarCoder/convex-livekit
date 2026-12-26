# Changelog

## Unreleased

- Require Convex 1.52. Configure LiveKit through typed component environment
  variables and mount its webhook with `httpPrefix`. The client no longer takes
  credentials or exports `registerRoutes`.
- Return the connection URL with signed tokens, scope RoomService grants and
  reject unauthenticated webhooks.
- Keep active sessions in `activeRooms` and `participants`. Deduplicate signed
  events, retain identifiers for seven days, and scope cleanup by session.
- Use LiveKit's `roomConfig.agents` on join tokens. Support room presets, tags,
  agent dispatch settings, agent job events and explicit participant grants.
- Test tokens, webhooks and room operations against the official LiveKit SDK and
  protocol. The browser demo loads the LiveKit client on demand and uses
  optional demo keys for joining and moderation.
