# State recovery and callbacks

Each installation has its own settings. The defaults keep seven days of event
identifiers, disable automatic reconciliation and leave the callback unset. Read
them with `await livekit.getSettings(ctx)`. The result contains `retentionDays`,
`autoReconcile` and `hasCallback`.

## Configure a component instance

Run this mutation internally after deployment. Omitted settings keep their
current values. Set `onEvent: null` to stop scheduling new callbacks.

```ts
// convex/maintenance.ts
import { createFunctionHandle } from "convex/server";
import { LiveKit, liveKitEvent } from "convex-livekit";
import { components, internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { v } from "convex/values";

const livekit = new LiveKit(components.convexLivekit);

export const configure = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx): Promise<null> =>
    livekit.configure(ctx, {
      retentionDays: 14,
      autoReconcile: true,
      onEvent: await createFunctionHandle(internal.maintenance.onEvent),
    }),
});

export const onEvent = internalMutation({
  args: { event: liveKitEvent },
  returns: v.null(),
  handler: async (_ctx, { event }) => {
    if (event.event === "room_finished") {
      // Apply an idempotent change to your app's records here.
      console.info("Room closed", event.eventId);
    }
    return null;
  },
});
```

The example app has a parameterized version. For a dedicated development LiveKit
project, run this from the repository root after deploying the example.

```sh
npx convex run maintenance:configure '{"retentionDays":14,"autoReconcile":true,"enableCallback":true}'
```

The webhook mutation inserts the event, updates the projections and schedules
the callback atomically. The callback runs asynchronously in the host app. A
callback failure does not roll back a verified delivery. Monitor failed jobs and
use `eventId` as an idempotency key. The payload contains the event kind,
timestamp and available identifiers. It omits raw requests and credentials.

## Recovery behavior

- Every ten minutes, an enabled instance lists **all rooms** in the configured
  LiveKit project, including rooms created outside this app. Use a dedicated
  project or restrict what the app exposes. Each room also requires a direct
  participant listing. Account for these reads when enabling the job.
- The sweep repairs missing active rooms and participants, refreshes snapshots,
  and removes stale entries. It checks session IDs and intervening webhooks and
  allows a minute for recently observed entries to propagate. Room listing and
  participant listing are separate reads, so changes can take another sweep.
- A snapshot cannot reconstruct a missed historical event or a session that
  opened and closed between sweeps. Snapshots do not emit callbacks. Media
  session projections depend on the ingress and egress webhooks. Use the live
  list and lookup actions to check the corresponding service directly.
- For immediate cleanup, `livekit.reconcileRooms(ctx)` checks known rooms in
  batches of 50 without the automatic grace period. Its `pruned` count covers
  the first 200 checked rooms. Further batches run as scheduled actions.
- An hourly job removes event history older than `retentionDays`, a positive
  integer. This also limits how long duplicates and late deliveries can be
  recognized. Lowering the value can permanently remove older events.
- Server reads retry network failures and HTTP 408, 429, 500, 502, 503 and 504
  up to twice. Writes are never automatically replayed. After an ambiguous
  timeout, check the corresponding resource before creating another call,
  recording, dispatch or stream.
