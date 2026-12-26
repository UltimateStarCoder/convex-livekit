# Recording, streaming and broadcast inputs

Call the media actions from an authorized Convex backend. Check room and
participant access, consent to record and the permitted destinations before
starting a recording. Keep storage paths, stream destinations and source URLs
under server control. LiveKit may charge for media processing and storage.

## Automatic recording to Convex

Use `createRecordedRoom` for a new room that should be recorded from the start.
LiveKit Cloud encodes a grid view and mixed audio. Convex File Storage holds the
HLS playlist and MPEG-TS segments inside the component. The app doesn't need a
recorder process, a second database, or an AWS account. Ordinary `createRoom`
calls and token-created rooms keep recording off.

Mount the component at an HTTPS `httpPrefix` such as `/livekit/`, configure the
signed webhook, and use the standard three LiveKit settings. Only call this from
an authorized backend after collecting consent from everyone to be recorded.
Enforce that policy for later joins, too. The component requires an explicit
confirmation and cannot determine consent itself.

```ts
// In a trusted action, after checking access and consent.
const room = await livekit.createRecordedRoom(ctx, {
  name: crypto.randomUUID(),
  consentConfirmed: true,
  retentionDays: 7,
  emptyTimeout: 60,
  departureTimeout: 10,
});
// Store room.recordingId and room.sid with the owner in your app.
// Issue normal participant tokens using room.name.
```

Use a new server-generated name for every session. Persist the association
between the recording and its owner. If room creation times out, check the room
and recording state before retrying. Replaying a paid operation can produce a
second recording.

- In a query, `livekit.getRecording(ctx, recordingId)` returns metadata or
  `null`. Subscribe to
  `livekit.paginateRecordings(ctx, {roomName, paginationOpts})` with
  `useLiveKitRecordings` through your authorized public query.
- After authorizing the viewer against the stored owner and room SID, call
  `livekit.getRecordingPlayback(ctx, { recordingId, ttlSeconds: 900 })` from an
  action. Pass its `url` to an HLS-capable player. Keep the URL out of analytics
  and logs. Anyone with it can play this one recording for the token lifetime,
  between 30 and 3,600 seconds. Renew before expiry for long recordings. The
  default is 15 minutes.
- Close the room normally to end recording. The playlist becomes playable after
  the last segment arrives. Call `livekit.deleteRecording(ctx, recordingId)`
  from a trusted mutation to revoke access and delete the files in batches.
  Removing files does not end an ongoing room.

The status progresses from `pending` through `recording` to `ready`. The
receiver accepts uploads for up to 13 hours. Incomplete sessions become `failed`
after that deadline, or three minutes after a verified room finish event. If
room creation never returns a room SID, the reservation fails after three
minutes. Convex discards incomplete files in batches and keeps the failure
status available until expiry. Removal can return `deleting` until the final
batch is gone. Files and metadata expire 1–365 days after creation, seven days
by default. Event history has its own retention setting.

### Delivery and limits

The component uses LiveKit
[Auto Egress](https://docs.livekit.io/transport/media/ingress-egress/egress/autoegress/)
with request-level
[storage settings](https://docs.livekit.io/transport/media/ingress-egress/egress/outputs/).
The destination is the component's own HTTPS mount. `forcePathStyle: true`
places `recordings` in the path. The receiver implements the single-object PUT
requests required for this HLS format. It checks a random per-recording session
token in the HTTPS header, stores only the token digest, and accepts identical
retries. It doesn't require access to an AWS account.

The recorder requests four-second segments and accepts up to 12,000 segments of
6 MiB each, plus a 1 MiB final playlist. LiveKit plan and duration limits also
apply. Budget for Egress, file storage, calls and playback bandwidth. Measure
usage with your actual content and concurrency before rollout. If you need a
single MP4 instead of HLS, use a trusted recorder and
[Convex upload URL](https://docs.convex.dev/file-storage/upload-files) or use
direct file output to a bucket below.

## Record a room or stream a participant

Use
[Egress](https://docs.livekit.io/reference/server-sdk-js/classes/EgressClient.html)
for a room composite or a single participant. Supply a file, RTMP or RTMPS
stream URLs, or both. The component requests the LiveKit `roomRecord` grant.

For S3, declare the following optional strings on your Convex app and forward
them in the component's `app.use` environment mapping. Set them on the
deployment, keeping access limited to the intended bucket and prefix.

```ts
LIVEKIT_S3_ACCESS_KEY: app.env.LIVEKIT_S3_ACCESS_KEY,
LIVEKIT_S3_SECRET: app.env.LIVEKIT_S3_SECRET,
LIVEKIT_S3_SESSION_TOKEN: app.env.LIVEKIT_S3_SESSION_TOKEN,
```

Supply the key and secret together, plus the session token for temporary
credentials. Omit all three if your Egress worker already has credentials. Omit
`s3` for a file stored by a self-hosted Egress worker.

```ts
const roomName = "studio";
const recording = await livekit.startRoomCompositeEgress(ctx, {
  roomName,
  layout: "grid",
  file: {
    filepath: "recordings/{room_name}-{time}.mp4",
    fileType: "MP4",
    s3: { bucket: "studio-recordings", region: "us-east-1" },
  },
});

const broadcast = await livekit.startParticipantEgress(ctx, {
  roomName,
  identity: "presenter",
  streamUrls: [destinationUrl],
});
```

Room composites support `audioOnly` or `videoOnly`. File formats include `MP4`,
`MP3` and `OGG`. Use an audio-only recording for audio formats. For a
participant's screen share, set `screenShare: true`.

```ts
await livekit.updateEgressLayout(ctx, {
  egressId: recording.id,
  layout: "speaker",
});
await livekit.updateEgressStream(ctx, {
  egressId: broadcast.id,
  addOutputUrls: [newDestinationUrl],
  removeOutputUrls: [destinationUrl],
});
await livekit.stopEgress(ctx, { egressId: recording.id });
await livekit.stopEgress(ctx, { egressId: broadcast.id });
```

## Capture selected tracks or a web page

Use published track SIDs from `getLiveParticipant`. A track composite accepts
one audio track, one video track or both. It can record an encoded file or
stream to RTMP destinations. Direct track recording writes a single track in its
native format. Supply only a filepath and optional S3 destination for it.

```ts
const s3 = { bucket: "studio-recordings", region: "us-east-1" };
const composite = await livekit.startTrackCompositeEgress(ctx, {
  roomName,
  audioTrackId: microphoneSid,
  videoTrackId: cameraSid,
  streamUrls: [destinationUrl],
});
const microphone = await livekit.startTrackEgress(ctx, {
  roomName,
  trackId: microphoneSid,
  file: { filepath: "recordings/{track_id}-{time}", s3 },
});
```

Web egress opens a page on the Egress worker. Choose the HTTPS URL and output
destinations from trusted backend configuration. Never forward arbitrary client
URLs. The page can optionally control the start of recording with
`awaitStartSignal: true`. Stop each job with
`stopEgress(ctx, { egressId: job.id })`.

```ts
const page = await livekit.startWebEgress(ctx, {
  url: approvedPageUrl,
  file: { filepath: "recordings/stage-{time}.mp4", fileType: "MP4", s3 },
});
```

## Bring a source into a room

[Ingress](https://docs.livekit.io/reference/server-sdk-js/classes/IngressClient.html)
uses LiveKit's `ingressAdmin` grant. Create an RTMP or WHIP endpoint for a
trusted encoder. Only the push creation response includes the encoder URL and
stream key when LiveKit supplies them. Deliver these directly to the encoder.
Keep them out of public queries, application logs and client-visible state.

```ts
const camera = await livekit.createIngress(ctx, {
  inputType: "WHIP_INPUT",
  roomName: "studio",
  participantIdentity: "camera-1",
  participantName: "Studio camera",
});
// Configure the encoder with camera.url and camera.streamKey.

await livekit.updateIngress(ctx, {
  ingressId: camera.id,
  enabled: false,
});
await livekit.deleteIngress(ctx, { ingressId: camera.id });
```

Use `RTMP_INPUT` for RTMP or `URL_INPUT` with a server-approved HTTP(S) `url` to
pull media. Stop a push broadcast at the encoder. Delete an endpoint when it is
no longer needed.

## Read state

Actions return summaries with `kind`, `id`, `status` and available room,
participant and timestamp fields. Times are Unix milliseconds. LiveKit request
objects, storage credentials, source URLs, stream destinations and upstream
errors are excluded from the summaries.

- `getEgress(ctx, { egressId })` and `getIngress(ctx, { ingressId })` return a
  matching LiveKit summary or `null` for an empty result.
- `listEgress(ctx, { roomName, active: true })` and
  `listIngress(ctx, { roomName })` return `{ items, nextPageToken? }`. Pass
  `nextPageToken` as `pageToken` on the next call with the same filters.
- `listMediaSessions(ctx, { roomName, limit: 25 })` and
  `getMediaSession(ctx, { kind: "egress", id: recording.id })` are reactive
  queries. They read only the active sessions reported by signed webhooks. An
  end event removes its session. Missed deliveries can leave stale or missing
  rows. Use the direct actions to check LiveKit before retrying a failed write.
  The component never retries a write automatically.
