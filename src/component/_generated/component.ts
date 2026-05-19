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
      ingest: FunctionReference<
        "action",
        "internal",
        { apiKey: string; apiSecret: string; authHeader: string; body: string },
        {
          error?: string;
          event: string;
          eventId: string;
          handled: boolean;
          verified: boolean;
        },
        Name
      >;
      list: FunctionReference<
        "query",
        "internal",
        { limit?: number; roomName?: string },
        Array<{
          _creationTime: number;
          _id: string;
          createdAt: number;
          egressId?: string;
          event: string;
          eventId: string;
          ingressId?: string;
          participantIdentity?: string;
          participantSid?: string;
          payload: any;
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
          kind?: number;
          lastEventAt: number;
          metadata?: string;
          name?: string;
          permission?: {
            agent?: boolean;
            canPublish?: boolean;
            canPublishData?: boolean;
            canPublishSources?: Array<number>;
            canSubscribe?: boolean;
            canUpdateMetadata?: boolean;
            hidden?: boolean;
            recorder?: boolean;
          };
          roomName: string;
          roomSid: string;
          sid: string;
          state?: number;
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
          kind?: number;
          lastEventAt: number;
          metadata?: string;
          name?: string;
          permission?: {
            agent?: boolean;
            canPublish?: boolean;
            canPublishData?: boolean;
            canPublishSources?: Array<number>;
            canSubscribe?: boolean;
            canUpdateMetadata?: boolean;
            hidden?: boolean;
            recorder?: boolean;
          };
          roomName: string;
          roomSid: string;
          sid: string;
          state?: number;
        }>,
        Name
      >;
      mutePublishedTrack: FunctionReference<
        "action",
        "internal",
        {
          apiKey: string;
          apiSecret: string;
          identity: string;
          livekitUrl: string;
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
        {
          apiKey: string;
          apiSecret: string;
          identity: string;
          livekitUrl: string;
          roomName: string;
        },
        null,
        Name
      >;
      updateParticipant: FunctionReference<
        "action",
        "internal",
        {
          apiKey: string;
          apiSecret: string;
          attributes?: Record<string, string>;
          identity: string;
          livekitUrl: string;
          metadata?: string;
          name?: string;
          permission?: {
            canPublish?: boolean;
            canPublishData?: boolean;
            canSubscribe?: boolean;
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
          apiKey: string;
          apiSecret: string;
          departureTimeout?: number;
          emptyTimeout?: number;
          livekitUrl: string;
          maxParticipants?: number;
          metadata?: string;
          name: string;
        },
        { name: string; sid: string },
        Name
      >;
      deleteRoom: FunctionReference<
        "action",
        "internal",
        { apiKey: string; apiSecret: string; livekitUrl: string; name: string },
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
            turnPassword?: string;
          };
          lastEventAt: number;
          name: string;
          sid: string;
          startedAt: number;
        },
        Name
      >;
      healthCheck: FunctionReference<
        "action",
        "internal",
        { apiKey: string; apiSecret: string; livekitUrl: string },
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
            turnPassword?: string;
          };
          lastEventAt: number;
          name: string;
          sid: string;
          startedAt: number;
        }>,
        Name
      >;
      reconcileRooms: FunctionReference<
        "action",
        "internal",
        { apiKey: string; apiSecret: string; livekitUrl: string },
        { pruned: number },
        Name
      >;
      sendData: FunctionReference<
        "action",
        "internal",
        {
          apiKey: string;
          apiSecret: string;
          data: ArrayBuffer;
          destinationIdentities?: Array<string>;
          kind: "reliable" | "lossy";
          livekitUrl: string;
          roomName: string;
          topic?: string;
        },
        null,
        Name
      >;
      updateRoomMetadata: FunctionReference<
        "action",
        "internal",
        {
          apiKey: string;
          apiSecret: string;
          livekitUrl: string;
          metadata: string;
          roomName: string;
        },
        null,
        Name
      >;
    };
    tokens: {
      mint: FunctionReference<
        "action",
        "internal",
        {
          agentDispatch?: Array<{ agentName: string; metadata?: string }>;
          apiKey: string;
          apiSecret: string;
          attributes?: Record<string, string>;
          identity: string;
          metadata?: string;
          name?: string;
          roomConfigRoomName?: string;
          ttlSeconds?: number;
          videoGrant?: {
            agent?: boolean;
            canPublish?: boolean;
            canPublishData?: boolean;
            canPublishSources?: Array<string>;
            canSubscribe?: boolean;
            canUpdateOwnMetadata?: boolean;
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
        { expiresAt: number; identity: string; token: string },
        Name
      >;
    };
  };
