# Participants and agent dispatch

Call the following methods from a Convex action after checking the caller's
permissions in your app. Scope every request to a room they can manage. Check
both rooms before moving or forwarding a participant. The component requests
LiveKit's `roomAdmin` grant for the source room and adds `destinationRoom` for
transfers.

## Inspect a room

Use `getParticipant` and `listParticipants` in queries to follow the webhook
projection reactively. Use the direct
[RoomService](https://docs.livekit.io/reference/server-sdk-js/classes/RoomServiceClient.html)
actions for a fresh snapshot from LiveKit, including published track SIDs. These
calls leave the projection unchanged. The `joinedAt` field uses Unix
milliseconds. A failed live lookup raises a LiveKit error. Participant and agent
snapshots omit attributes with reserved keys or keys outside printable ASCII.

```ts
const roomName = "studio";
const guest = { roomName, identity: "guest-42" };
const participants = await livekit.listLiveParticipants(ctx, { roomName });
const speaker = await livekit.getLiveParticipant(ctx, guest);
```

## Manage tracks and participants

To change a listener's subscriptions, pass published track SIDs, or group tracks
by publisher in `participantTracks`. Set `subscribe` to `false` to unsubscribe.

```ts
await livekit.updateSubscriptions(ctx, {
  roomName,
  identity: "listener-7",
  subscribe: true,
  participantTracks: [
    {
      participantSid: speaker.sid,
      trackSids: speaker.tracks.map((t) => t.sid),
    },
  ],
});
```

Choose the operation that fits the room flow.

- `await livekit.forwardParticipant(ctx, { ...guest, destinationRoom: "stage" })`
  keeps the source participant connected and forwards their tracks to the stage.
  Remove the forwarded participant from the stage to stop forwarding.
- `await livekit.moveParticipant(ctx, { ...guest, destinationRoom: "stage" })`
  moves the connection out of the source room.
- `await livekit.removeParticipant(ctx, guest)` disconnects the guest. The
  optional `revokeTokenTs` is a bigint Unix timestamp in seconds for
  invalidating earlier tokens. Enforce ongoing bans when issuing new tokens in
  your app.

## Dispatch a named agent

Register a worker with a matching agent name. Use
[explicit dispatch](https://docs.livekit.io/reference/server-sdk-js/classes/AgentDispatchClient.html)
to send the worker to a room independently of a user joining. For automatic
dispatch at creation, set `agents` when creating the room or in a join token's
`roomConfig`.

```ts
const dispatch = await livekit.createDispatch(ctx, {
  roomName,
  agentName: "greeter",
  metadata: JSON.stringify({ language: "en" }),
  attributes: { source: "studio" },
});
const key = { roomName, dispatchId: dispatch.id };
const current = await livekit.getDispatch(ctx, key);
const dispatches = await livekit.listDispatch(ctx, { roomName });

// When this dispatch is no longer needed
await livekit.deleteDispatch(ctx, key);
```

Optional settings include `deployment`, `threadId` and the cloud-only
`restartPolicy` (`JRP_ON_FAILURE` or `JRP_NEVER`). A missing dispatch returns
`null`. Inspect `current?.state?.jobs` for job status, attempts and structured
reasons such as `JSR_NO_CAPACITY`. Dispatch state preserves LiveKit's 64-bit
timestamps as decimal strings. Job details exclude worker error text, embedded
rooms and participants. Only return the fields your caller needs.
