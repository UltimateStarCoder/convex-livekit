# Recording, streaming and broadcast inputs

Call the media actions from an authorized Convex backend. Check room and
participant access, consent to record and the permitted destinations before
starting a recording. Keep storage paths, stream destinations and source URLs
under server control. LiveKit may charge for media processing and storage.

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
