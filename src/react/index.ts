"use client";

import {
  type PaginatedQueryArgs,
  type PaginatedQueryReference,
  useAction,
  usePaginatedQuery,
  useQuery,
} from "convex/react";
import type { DefaultFunctionArgs, FunctionReference } from "convex/server";

/**
 * Subscribe to live room state. Pass the public app-side query wrappers you
 * exported around `livekit.getRoom(ctx, name)` and `livekit.listParticipants(ctx, name)`.
 *
 * Returns `{ room, participants }` (each `undefined` while loading). Both
 * update reactively as LiveKit webhooks fire.
 */
export function useLiveKitRoom<Room, Participant>(
  getRoomQuery: FunctionReference<"query", "public", { name: string }, Room>,
  listParticipantsQuery: FunctionReference<
    "query",
    "public",
    { roomName: string; limit?: number },
    Participant[]
  >,
  name: string,
  limit?: number,
) {
  const room = useQuery(getRoomQuery, { name });
  const participants = useQuery(listParticipantsQuery, {
    roomName: name,
    limit,
  });
  return { room, participants };
}

// Infer both the arguments and the public projection from the app's query.
type PageArgs<Query extends PaginatedQueryReference> = [
  query: Query,
  args: PaginatedQueryArgs<Query> | "skip",
  initialNumItems?: number,
];

function usePage<Query extends PaginatedQueryReference>(
  ...[query, args, initialNumItems = 25]: PageArgs<Query>
) {
  if (!Number.isSafeInteger(initialNumItems) || initialNumItems < 1) {
    throw new Error("initialNumItems must be a positive integer");
  }
  return usePaginatedQuery(query, args, {
    initialNumItems: Math.min(initialNumItems, 500),
  });
}

/** Subscribe to a public query wrapping `livekit.paginateRooms`. */
export function useLiveKitRooms<Query extends PaginatedQueryReference>(
  ...args: PageArgs<Query>
) {
  const page = usePage(...args);
  return { ...page, rooms: page.results };
}

/** Subscribe to the current room session via `livekit.paginateParticipants`. */
export function useLiveKitParticipants<Query extends PaginatedQueryReference>(
  ...args: PageArgs<Query>
) {
  const page = usePage(...args);
  return { ...page, participants: page.results };
}

/** Subscribe to webhook history via `livekit.paginateEvents`. */
export function useLiveKitEvents<Query extends PaginatedQueryReference>(
  ...args: PageArgs<Query>
) {
  const page = usePage(...args);
  return { ...page, events: page.results };
}

/** Subscribe to ingress and egress state via `livekit.paginateMediaSessions`. */
export function useLiveKitMediaSessions<Query extends PaginatedQueryReference>(
  ...args: PageArgs<Query>
) {
  const page = usePage(...args);
  return { ...page, mediaSessions: page.results };
}

/** Subscribe to recording metadata without minting playback URLs. */
export function useLiveKitRecordings<Query extends PaginatedQueryReference>(
  ...args: PageArgs<Query>
) {
  const page = usePage(...args);
  return { ...page, recordings: page.results };
}

/** Call the authorized join action on demand. The hook never stores its token. */
export function useLiveKitJoin<
  Action extends FunctionReference<
    "action",
    "public",
    DefaultFunctionArgs,
    { url: string; token: string }
  >,
>(action: Action) {
  return useAction(action);
}
