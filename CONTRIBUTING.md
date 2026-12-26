# Development

Use Node 24 or 26 and run commands from the repository root. The package and the
Vite example share the root lockfile.

```sh
npm ci
npm run check
npm audit
```

Follow the [demo setup](example/README.md) before starting the development
servers. Run `npm run build:codegen` after changing the component API and
include regenerated bindings with the change. Keep credentials out of source
control. The tests use dummy values and mocked RoomService requests.

## Optional live tests

Use a dedicated private LiveKit Cloud project with no agents or other traffic.
The local `lk` and Convex CLIs must be signed in. Point the webhook to the dev
deployment and deploy the example first. Create an ignored `live-tests.local`
file in the repository root with the two non-secret identifiers.

```dotenv
LIVE_TEST_PROJECT=p_yourprojectid
LIVE_TEST_DEPLOYMENT=your-dev-123
```

The runner checks the dev selection in `.env.local`, the private project's URL,
and the webhook destination before creating resources. Use FFmpeg with VP8,
Opus, H.264 and AAC support and install ffprobe. The relay additionally uses
`uv` and a local Python 3.12 interpreter on macOS or Linux.

| Command                                  | What runs                                                                                                                                                                    |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run test:live`                      | Read-only project checks plus local video pattern and test tone generation.                                                                                                  |
| `npm run test:live -- sip`               | Create, edit, inspect and remove a scoped route on a test-only trunk. No dialing.                                                                                            |
| `npm run test:live -- loopback`          | Place a TLS/SRTP call between two rooms using this project's own authenticated SIP endpoint. Verify both participants, tracks and hangup. The call is limited to 25 seconds. |
| `npm run test:live -- publish`           | Publish synthetic audio and video for 20 seconds and check the signed webhooks.                                                                                              |
| `npm run test:live -- auto`              | Create a cloud-recorded room, publish a pattern and tone, decode the signed HLS playback, and verify deletion and revocation.                                                |
| `npm run test:live -- soak`              | Time ten minutes from confirmed audio/video publication, decode every segment and check 32 simultaneous playback starts.                                                     |
| `npm run test:live -- parallel`          | Use LiveKit CLI's load tester to ramp up 12 audio/video publishers over 90 seconds and check 32 simultaneous playback starts.                                                |
| `npm run test:live -- parallel-mixed`    | Exercise 12 microphones and four cameras in one recorded room, with the same playback checks.                                                                                |
| `npm run test:live -- parallel-paced`    | Stagger 12 low-bitrate test sources. Confirm all 24 tracks at the start and end of a 90-second interval, then check 32 playback starts.                                      |
| `npm run test:live -- distributed-smoke` | Run two publishers and one receiving client across two hosts with one signaling interruption and one full reconnect. See setup below.                                        |
| `npm run test:live -- distributed`       | Record a room with six publishers on each host, receive all tracks, interrupt two clients, then decode the recording and check playback starts. See setup below.             |
| `npm run test:live -- storage-load`      | Use 24 synthetic recording reservations to exercise Convex's live HTTP routes, concurrent upload retries, signed reads and deletion without starting Egress.                 |
| `npm run test:live -- record`            | Stream synthetic tracks through Egress and RTMPS Ingress, record four seconds locally, verify the MP4 in Convex File Storage and delete it.                                  |
| `npm run test:live -- watch-sip`         | Observe a separately authorized inbound call in a dedicated room named by `LIVE_TEST_SIP_ROOM` with prefix `convex-livekit-test-`.                                           |
| `npm run test:live -- record-s3`         | Test direct LiveKit file output to an existing private AWS bucket.                                                                                                           |

The live modes can consume provider allowances. Check project quotas and
remaining storage and bandwidth before running them. To exercise two concurrent
recordings, start `parallel` in another terminal after `soak` reports both
tracks. Keep the project private and dedicated to the tests. The 32-viewer
playback check requests each signed playlist and the first segment from the same
machine. Timings include client and network overhead. The paced test uses
publish-only sources at 160×90 and 8 fps. A reconnect that changes a participant
or track ID fails its stability check. The runner still verifies the resulting
recording and cleans it up. Check the publisher result separately from the HLS
decode and playback start counts. The storage test uses short MPEG-TS fixtures
and counts expected authorization failures separately from successful transfers.
It does not simulate 24 LiveKit jobs.

Neither SIP test rents or calls a public phone number. No test purchases a plan
or opens a storage account. The relay needs no AWS settings. For the separate
direct S3 test, configure the [server-side credentials](docs/media.md), the AWS
CLI, `LIVE_TEST_BUCKET` and `LIVE_TEST_REGION`. Use a bucket with all public
access blocked and versioning never enabled. Give the recorder write access only
to `convex-livekit-tests/`. The local verifier needs to inspect the bucket
settings and list, read and delete objects under that prefix.

Allow cleanup to finish. After a forced shutdown or network failure, check the
run's `convex-livekit-test-<uuid>` rooms, streams, SIP rules and trunks. Remove
only resources created by that run. For the relay, the developer-only
`liveTest:removeClip` mutation accepts the run UUID as `runId` to locate a
recent tagged upload. For direct S3, check `convex-livekit-tests/<uuid>/`.
Normal webhook history follows the component's configured retention.

### Two-host reconnect tests

These optional tests use a local Node process and temporary Node actions on
Convex dev. The LiveKit Node RTC SDK is only needed by the test harness. Confirm
the
[LiveKit Cloud limits](https://docs.livekit.io/deploy/admin/quotas-and-limits/)
and the [acceptable use policy](https://livekit.com/legal/acceptable-use-policy)
first. Obtain written permission from LiveKit before significant load testing.
The recorded test uses Egress, storage, bandwidth and Convex action time.

1. Use the dedicated project settings above. Confirm the project is idle and the
   local clock is synchronized. Run
   `npm install --save-dev --save-exact @livekit/rtc-node@1.2.4`.
2. Add `"@livekit/rtc-node"` to `node.externalPackages` in `convex.json`. Copy
   `scripts/distributedProbe.ts.template` to
   `example/convex/distributedProbe.ts`. Build with `npm run build` and deploy
   with `npx convex dev --once --typecheck-components`.
3. Run `npm run test:live -- distributed-smoke` first. After it succeeds, run
   `npm run test:live -- distributed`. Leave the runner open for cleanup.
4. After testing, remove the temporary adapter and its entry in
   `node.externalPackages`. Uninstall the temporary SDK with
   `npm uninstall --save-dev @livekit/rtc-node`. Redeploy the example to dev and
   confirm there are no active sessions or test recordings.

The recorded run checks 90 seconds of steady traffic, including gaps between
received frames, SDK reconnect events and the room and track IDs reported by
LiveKit. The observer compares LiveKit participants against Convex on each
sample. After that interval, one local publisher resumes signaling and one
remote publisher reconnects fully. The receiver must get audio and video again
for every source. A full reconnect must republish both tracks exactly once. All
publishers use short-lived room-specific grants. The remote actions stop at a
fixed deadline even if the local command loses its connection.

Use LiveKit session analytics to check the serving regions, resumptions and
disconnect reasons. The two hosts can connect to the same region. A reconnect
can keep the original track IDs. The 32 playback checks start from the local
machine and measure a playlist and first segment per viewer.

To compare routing on the local host, repeat a test with
`LIVE_TEST_RELAY_ONLY=1 npm run test:live -- distributed`. This requests TURN
for the local publishers and receiving client while the remote actions keep
automatic ICE selection. Use the same traffic and pass criteria in both runs.
The test rejects unexpected SDK reconnects, missing streams, unexpected track
changes, or a steady-state media gap of three seconds or longer.
