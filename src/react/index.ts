"use client";

import { useQuery } from "convex/react";
import type { FunctionReference } from "convex/server";

/**
 * Subscribe to live room state. Pass the public app-side query wrappers you
 * exported around `livekit.getRoom(ctx, name)` and `livekit.listParticipants(ctx, name)`.
 *
 * Returns `{ room, participants }` (each `undefined` while loading); both
 * update reactively as LiveKit webhooks fire.
 */
export function useLiveKitRoom<
  Room,
  Participant,
>(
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
