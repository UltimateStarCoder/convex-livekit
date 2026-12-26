/* eslint-disable */
/**
 * Generated `ComponentApi` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type { FunctionReference } from "convex/server";

/**
 * A utility for referencing a Convex component's exposed API.
 *
 * Useful when expecting a parameter like `components.myComponent`.
 * Usage:
 * ```ts
 * async function myFunction(ctx: QueryCtx, component: ComponentApi) {
 *   return ctx.runQuery(component.someFile.someQuery, { ...args });
 * }
 * ```
 */
export type ComponentApi<Name extends string | undefined = string | undefined> =
  {
    events: {
      list: FunctionReference<
        "query",
        "internal",
        { limit?: number; roomName?: string },
        Array<{
          _creationTime: number;
          _id: string;
          createdAt: number;
          dispatchId?: string;
          egressId?: string;
          event: string;
          eventId: string;
          ingressId?: string;
          jobId?: string;
          participantIdentity?: string;
          participantSid?: string;
          roomName?: string;
          roomSid?: string;
          trackSid?: string;
        }>,
        Name
      >;
    };
    participants: {
      get: FunctionReference<
        "query",
        "internal",
        { identity: string; roomName: string },
        null | {
          _creationTime: number;
          _id: string;
          attributes?: Record<string, string>;
          identity: string;
          joinedAt: number;
          kind?: number | string;
          lastEventAt: number;
          metadata?: string;
          name?: string;
          permission?: {
            agent?: boolean;
            canManageAgentSession?: boolean;
            canPublish?: boolean;
            canPublishData?: boolean;
            canPublishSources?: Array<number | string>;
            canReceiveSensitiveData?: Array<number | string>;
            canSubscribe?: boolean;
            canSubscribeMetrics?: boolean;
            canUpdateMetadata?: boolean;
            hidden?: boolean;
            recorder?: boolean;
          };
          roomName: string;
          roomSid: string;
          sid: string;
          state?: number | string;
        },
        Name
      >;
      list: FunctionReference<
        "query",
        "internal",
        { limit?: number; roomName: string },
        Array<{
          _creationTime: number;
          _id: string;
          attributes?: Record<string, string>;
          identity: string;
          joinedAt: number;
          kind?: number | string;
          lastEventAt: number;
          metadata?: string;
          name?: string;
          permission?: {
            agent?: boolean;
            canManageAgentSession?: boolean;
            canPublish?: boolean;
            canPublishData?: boolean;
            canPublishSources?: Array<number | string>;
            canReceiveSensitiveData?: Array<number | string>;
            canSubscribe?: boolean;
            canSubscribeMetrics?: boolean;
            canUpdateMetadata?: boolean;
            hidden?: boolean;
            recorder?: boolean;
          };
          roomName: string;
          roomSid: string;
          sid: string;
          state?: number | string;
        }>,
        Name
      >;
      mutePublishedTrack: FunctionReference<
        "action",
        "internal",
        {
          identity: string;
          muted: boolean;
          roomName: string;
          trackSid: string;
        },
        null,
        Name
      >;
      removeParticipant: FunctionReference<
        "action",
        "internal",
        { identity: string; roomName: string },
        null,
        Name
      >;
      updateParticipant: FunctionReference<
        "action",
        "internal",
        {
          attributes?: Record<string, string>;
          identity: string;
          metadata?: string;
          name?: string;
          permission?: {
            canManageAgentSession?: boolean;
            canPublish?: boolean;
            canPublishData?: boolean;
            canPublishSources?: Array<
              "CAMERA" | "MICROPHONE" | "SCREEN_SHARE" | "SCREEN_SHARE_AUDIO"
            >;
            canReceiveSensitiveData?: Array<"SC_CALL_INPUT">;
            canSubscribe?: boolean;
            canSubscribeMetrics?: boolean;
            canUpdateMetadata?: boolean;
            hidden?: boolean;
          };
          roomName: string;
        },
        null,
        Name
      >;
    };
    rooms: {
      createRoom: FunctionReference<
        "action",
        "internal",
        {
          agents?: Array<{
            agentName: string;
            attributes?: Record<string, string>;
            deployment?: string;
            metadata?: string;
            restartPolicy?: "JRP_ON_FAILURE" | "JRP_NEVER";
            threadId?: string;
          }>;
          departureTimeout?: number;
          emptyTimeout?: number;
          maxParticipants?: number;
          metadata?: string;
          name: string;
          roomPreset?: string;
          tags?: Record<string, string>;
        },
        { name: string; sid: string },
        Name
      >;
      deleteRoom: FunctionReference<
        "action",
        "internal",
        { name: string },
        null,
        Name
      >;
      get: FunctionReference<
        "query",
        "internal",
        { name: string },
        null | {
          _creationTime: number;
          _id: string;
          info: {
            activeRecording?: boolean;
            creationTime?: number;
            departureTimeout?: number;
            emptyTimeout?: number;
            maxParticipants?: number;
            metadata?: string;
            name: string;
            numParticipants?: number;
            numPublishers?: number;
            sid: string;
          };
          lastEventAt: number;
          lastEventId: string;
          name: string;
          sid: string;
          startedAt: number;
        },
        Name
      >;
      healthCheck: FunctionReference<
        "action",
        "internal",
        {},
        { ok: boolean; roomCount: number },
        Name
      >;
      list: FunctionReference<
        "query",
        "internal",
        { limit?: number },
        Array<{
          _creationTime: number;
          _id: string;
          info: {
            activeRecording?: boolean;
            creationTime?: number;
            departureTimeout?: number;
            emptyTimeout?: number;
            maxParticipants?: number;
            metadata?: string;
            name: string;
            numParticipants?: number;
            numPublishers?: number;
            sid: string;
          };
          lastEventAt: number;
          lastEventId: string;
          name: string;
          sid: string;
          startedAt: number;
        }>,
        Name
      >;
      reconcileRooms: FunctionReference<
        "action",
        "internal",
        {},
        { pruned: number },
        Name
      >;
      sendData: FunctionReference<
        "action",
        "internal",
        {
          data: ArrayBuffer;
          destinationIdentities?: Array<string>;
          kind: "reliable" | "lossy";
          roomName: string;
          topic?: string;
        },
        null,
        Name
      >;
      updateRoomMetadata: FunctionReference<
        "action",
        "internal",
        { metadata: string; roomName: string },
        null,
        Name
      >;
    };
    tokens: {
      mint: FunctionReference<
        "action",
        "internal",
        {
          attributes?: Record<string, string>;
          identity: string;
          metadata?: string;
          name?: string;
          roomConfig?: {
            agents?: Array<{
              agentName: string;
              attributes?: Record<string, string>;
              deployment?: string;
              metadata?: string;
              restartPolicy?: "JRP_ON_FAILURE" | "JRP_NEVER";
              threadId?: string;
            }>;
            departureTimeout?: number;
            emptyTimeout?: number;
            maxParticipants?: number;
            metadata?: string;
            name?: string;
            tags?: Record<string, string>;
          };
          roomPreset?: string;
          ttlSeconds?: number;
          videoGrant?: {
            agent?: boolean;
            canManageAgentSession?: boolean;
            canPublish?: boolean;
            canPublishData?: boolean;
            canPublishSources?: Array<
              "camera" | "microphone" | "screen_share" | "screen_share_audio"
            >;
            canReceiveSensitiveData?: Array<"call_input">;
            canSubscribe?: boolean;
            canSubscribeMetrics?: boolean;
            canUpdateOwnMetadata?: boolean;
            destinationRoom?: string;
            hidden?: boolean;
            ingressAdmin?: boolean;
            recorder?: boolean;
            room?: string;
            roomAdmin?: boolean;
            roomCreate?: boolean;
            roomJoin?: boolean;
            roomList?: boolean;
            roomRecord?: boolean;
          };
        },
        { expiresAt: number; identity: string; token: string; url: string },
        Name
      >;
    };
  };
