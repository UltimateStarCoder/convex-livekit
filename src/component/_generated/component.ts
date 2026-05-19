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

type VideoGrant = {
  room?: string;
  roomJoin?: boolean;
  roomList?: boolean;
  roomRecord?: boolean;
  roomAdmin?: boolean;
  roomCreate?: boolean;
  ingressAdmin?: boolean;
  canPublish?: boolean;
  canSubscribe?: boolean;
  canPublishData?: boolean;
  canPublishSources?: Array<string>;
  canUpdateOwnMetadata?: boolean;
  hidden?: boolean;
  recorder?: boolean;
  agent?: boolean;
};

type ParticipantPermission = {
  canSubscribe?: boolean;
  canPublish?: boolean;
  canPublishData?: boolean;
  canPublishSources?: Array<number>;
  canUpdateMetadata?: boolean;
  hidden?: boolean;
  recorder?: boolean;
  agent?: boolean;
};

type RoomInfo = {
  sid: string;
  name: string;
  emptyTimeout?: number;
  departureTimeout?: number;
  maxParticipants?: number;
  creationTime?: number;
  turnPassword?: string;
  metadata?: string;
  numParticipants?: number;
  numPublishers?: number;
  activeRecording?: boolean;
};

type RoomDoc<Name extends string | undefined> = {
  _id: string;
  _creationTime: number;
  name: string;
  sid: string;
  info: RoomInfo;
  startedAt: number;
  lastEventAt: number;
};

type ParticipantDoc<Name extends string | undefined> = {
  _id: string;
  _creationTime: number;
  roomName: string;
  roomSid: string;
  identity: string;
  sid: string;
  name?: string;
  state?: number;
  metadata?: string;
  attributes?: Record<string, string>;
  kind?: number;
  permission?: ParticipantPermission;
  joinedAt: number;
  lastEventAt: number;
};

type EventDoc<Name extends string | undefined> = {
  _id: string;
  _creationTime: number;
  eventId: string;
  event: string;
  createdAt: number;
  roomName?: string;
  roomSid?: string;
  participantIdentity?: string;
  participantSid?: string;
  trackSid?: string;
  egressId?: string;
  ingressId?: string;
  payload: any;
};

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
    tokens: {
      mint: FunctionReference<
        "action",
        "internal",
        {
          apiKey: string;
          apiSecret: string;
          identity: string;
          name?: string;
          metadata?: string;
          attributes?: Record<string, string>;
          ttlSeconds?: number;
          videoGrant?: VideoGrant;
          agentDispatch?: Array<{ agentName: string; metadata?: string }>;
          roomConfigRoomName?: string;
        },
        { token: string; identity: string; expiresAt: number },
        Name
      >;
    };
    rooms: {
      get: FunctionReference<
        "query",
        "internal",
        { name: string },
        RoomDoc<Name> | null,
        Name
      >;
      list: FunctionReference<
        "query",
        "internal",
        { limit?: number },
        Array<RoomDoc<Name>>,
        Name
      >;
      createRoom: FunctionReference<
        "action",
        "internal",
        {
          livekitUrl: string;
          apiKey: string;
          apiSecret: string;
          name: string;
          emptyTimeout?: number;
          departureTimeout?: number;
          maxParticipants?: number;
          metadata?: string;
        },
        { sid: string; name: string },
        Name
      >;
      deleteRoom: FunctionReference<
        "action",
        "internal",
        { livekitUrl: string; apiKey: string; apiSecret: string; name: string },
        null,
        Name
      >;
      sendData: FunctionReference<
        "action",
        "internal",
        {
          livekitUrl: string;
          apiKey: string;
          apiSecret: string;
          roomName: string;
          data: ArrayBuffer;
          kind: "reliable" | "lossy";
          destinationIdentities?: Array<string>;
          topic?: string;
        },
        null,
        Name
      >;
      updateRoomMetadata: FunctionReference<
        "action",
        "internal",
        {
          livekitUrl: string;
          apiKey: string;
          apiSecret: string;
          roomName: string;
          metadata: string;
        },
        null,
        Name
      >;
    };
    participants: {
      get: FunctionReference<
        "query",
        "internal",
        { roomName: string; identity: string },
        ParticipantDoc<Name> | null,
        Name
      >;
      list: FunctionReference<
        "query",
        "internal",
        { roomName: string; limit?: number },
        Array<ParticipantDoc<Name>>,
        Name
      >;
      removeParticipant: FunctionReference<
        "action",
        "internal",
        {
          livekitUrl: string;
          apiKey: string;
          apiSecret: string;
          roomName: string;
          identity: string;
        },
        null,
        Name
      >;
      mutePublishedTrack: FunctionReference<
        "action",
        "internal",
        {
          livekitUrl: string;
          apiKey: string;
          apiSecret: string;
          roomName: string;
          identity: string;
          trackSid: string;
          muted: boolean;
        },
        null,
        Name
      >;
      updateParticipant: FunctionReference<
        "action",
        "internal",
        {
          livekitUrl: string;
          apiKey: string;
          apiSecret: string;
          roomName: string;
          identity: string;
          metadata?: string;
          name?: string;
          attributes?: Record<string, string>;
          permission?: {
            canSubscribe?: boolean;
            canPublish?: boolean;
            canPublishData?: boolean;
            canUpdateMetadata?: boolean;
            hidden?: boolean;
          };
        },
        null,
        Name
      >;
    };
    events: {
      list: FunctionReference<
        "query",
        "internal",
        { roomName?: string; limit?: number },
        Array<EventDoc<Name>>,
        Name
      >;
      ingestWebhook: FunctionReference<
        "action",
        "internal",
        {
          apiKey: string;
          apiSecret: string;
          body: string;
          authHeader: string;
        },
        { handled: boolean; eventId: string; event: string },
        Name
      >;
      handleEvent: FunctionReference<
        "mutation",
        "internal",
        { payload: any },
        { handled: boolean },
        Name
      >;
    };
  };
