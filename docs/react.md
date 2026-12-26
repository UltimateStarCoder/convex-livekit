# React hooks

Import hooks from `convex-livekit/react` inside a React tree wrapped by your
app's Convex provider. Pass public queries and actions from your app's generated
`api`. The app checks access and selects the fields the browser can see.
Configure LiveKit webhooks to keep room activity up to date.

## Paginate a room's participants

In this example, `requireRoomAccess` is your app's permission check. It must
reject unauthorized callers before reading the room. Hide private participants
and select the fields needed for display on the server. Preserve all pagination
metadata when changing `page`.

```ts
// convex/calls.ts
import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import { LiveKit } from "convex-livekit";
import { components } from "./_generated/api";
import { query } from "./_generated/server";
import { requireRoomAccess } from "./permissions";

const livekit = new LiveKit(components.convexLivekit);

export const participants = query({
  args: { roomName: v.string(), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({ sid: v.string(), name: v.optional(v.string()) }),
  ),
  handler: async (ctx, args) => {
    await requireRoomAccess(ctx, args.roomName);
    const result = await livekit.paginateParticipants(ctx, args);
    return {
      ...result,
      page: result.page
        .filter((p) => !p.permission?.hidden)
        .map(({ sid, name }) => ({ sid, name })),
    };
  },
});
```

Each list hook accepts a query, its arguments without `paginationOpts`, and an
optional initial page size. The default is 25 and the maximum is 500. Pass
`"skip"` while waiting for a room selection or permission check. Keep calling
the hook on every render.

```tsx
import { useLiveKitParticipants } from "convex-livekit/react";
import { api } from "../convex/_generated/api";

export function People({ roomName }: { roomName?: string }) {
  const { participants, status, loadMore } = useLiveKitParticipants(
    api.calls.participants,
    roomName ? { roomName } : "skip",
    20,
  );
  if (!roomName) return <p>Select a room.</p>;
  if (status === "LoadingFirstPage") return <p>Loading participants…</p>;
  return (
    <>
      <ul>
        {participants.map(({ sid, name }) => (
          <li key={sid}>{name || "Guest"}</li>
        ))}
      </ul>
      {status === "CanLoadMore" && (
        <button onClick={() => loadMore(20)}>Load more</button>
      )}
      {status === "LoadingMore" && <p>Loading more…</p>}
    </>
  );
}
```

Filtering can leave an empty page even when more participants exist. Check
`status` to decide whether to offer another page. The hooks preserve Convex's
`results`, `status`, `isLoading` and `loadMore` fields. Each named list refers
to the same array as `results`.

| React hook                | App query wraps         | Named list      | Suggested public fields         |
| ------------------------- | ----------------------- | --------------- | ------------------------------- |
| `useLiveKitRooms`         | `paginateRooms`         | `rooms`         | `sid`, `name`                   |
| `useLiveKitParticipants`  | `paginateParticipants`  | `participants`  | `sid`, `name`                   |
| `useLiveKitEvents`        | `paginateEvents`        | `events`        | `eventId`, `event`, `createdAt` |
| `useLiveKitMediaSessions` | `paginateMediaSessions` | `mediaSessions` | `id`, `kind`, `status`          |

Use `{}` for a wrapper that takes only pagination options. Event and media
queries can scope results by `roomName`. Require a room in your wrapper when the
caller lacks permission to view activity across rooms.

## Watch a single room and join on demand

For a bounded participant list, use
`useLiveKitRoom(api.calls.getRoom, api.calls.listParticipants, roomName, 20)`.
Provide public queries that take `{ name }` and `{ roomName, limit? }`
respectively. The hook returns `room` and `participants`, each initially
`undefined` while loading.

`useLiveKitJoin` returns a callback typed from your app's authorized join
action. Mint a token only when the user decides to connect. For example, with
the [join action in the README](../README.md#issue-a-join-token) and a LiveKit
room instance owned by your UI, use the following inside your component.

```tsx
const join = useLiveKitJoin(api.calls.join);

async function handleJoin() {
  const { url, token } = await join({});
  await room.connect(url, token);
}
```

Keep token grants and participant identity decisions on the server. The hook
doesn't store the token or manage media devices. Disconnect the room when the
user leaves or the component unmounts.
