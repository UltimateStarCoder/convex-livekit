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
    agents: {
      createDispatch: FunctionReference<
        "action",
        "internal",
        {
          agentName: string;
          attributes?: Record<string, string>;
          deployment?: string;
          metadata?: string;
          restartPolicy?: "JRP_ON_FAILURE" | "JRP_NEVER";
          roomName: string;
          threadId?: string;
        },
        {
          agentName: string;
          attributes?: Record<string, string>;
          deployment?: string;
          id: string;
          metadata?: string;
          restartPolicy?: string | number;
          room: string;
          state?: {
            createdAt?: string;
            deletedAt?: string;
            jobs: Array<{
              id: string;
              state?: {
                attempts?: number;
                participantIdentity?: string;
                reason?: string | number;
                status?: string | number;
              };
              type?: string | number;
            }>;
            trigger?: string | number;
          };
          threadId?: string;
        },
        Name
      >;
      deleteDispatch: FunctionReference<
        "action",
        "internal",
        { dispatchId: string; roomName: string },
        null,
        Name
      >;
      getDispatch: FunctionReference<
        "action",
        "internal",
        { dispatchId: string; roomName: string },
        {
          agentName: string;
          attributes?: Record<string, string>;
          deployment?: string;
          id: string;
          metadata?: string;
          restartPolicy?: string | number;
          room: string;
          state?: {
            createdAt?: string;
            deletedAt?: string;
            jobs: Array<{
              id: string;
              state?: {
                attempts?: number;
                participantIdentity?: string;
                reason?: string | number;
                status?: string | number;
              };
              type?: string | number;
            }>;
            trigger?: string | number;
          };
          threadId?: string;
        } | null,
        Name
      >;
      listDispatch: FunctionReference<
        "action",
        "internal",
        { roomName: string },
        Array<{
          agentName: string;
          attributes?: Record<string, string>;
          deployment?: string;
          id: string;
          metadata?: string;
          restartPolicy?: string | number;
          room: string;
          state?: {
            createdAt?: string;
            deletedAt?: string;
            jobs: Array<{
              id: string;
              state?: {
                attempts?: number;
                participantIdentity?: string;
                reason?: string | number;
                status?: string | number;
              };
              type?: string | number;
            }>;
            trigger?: string | number;
          };
          threadId?: string;
        }>,
        Name
      >;
    };
    connectors: {
      acceptWhatsAppCall: FunctionReference<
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
          destinationCountry?: string;
          participantAttributes?: Record<string, string>;
          participantIdentity?: string;
          participantMetadata?: string;
          participantName?: string;
          ringingTimeoutSeconds?: number;
          roomName?: string;
          sdp: {
            id?: number;
            midToTrackId?: Record<string, string>;
            sdp: string;
            type: string;
          };
          waitUntilAnswered?: boolean;
          whatsappBizOpaqueCallbackData?: string;
          whatsappCallId: string;
          whatsappCloudApiVersion: string;
          whatsappPhoneNumberId: string;
        },
        { roomName: string },
        Name
      >;
      connectTwilioCall: FunctionReference<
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
          destinationCountry?: string;
          participantAttributes?: Record<string, string>;
          participantIdentity?: string;
          participantMetadata?: string;
          participantName?: string;
          roomName: string;
          twilioCallDirection:
            "TWILIO_CALL_DIRECTION_INBOUND" | "TWILIO_CALL_DIRECTION_OUTBOUND";
        },
        { callId: string; connectUrl: string },
        Name
      >;
      connectWhatsAppCall: FunctionReference<
        "action",
        "internal",
        {
          sdp: {
            id?: number;
            midToTrackId?: Record<string, string>;
            sdp: string;
            type: string;
          };
          waitUntilAnswered?: boolean;
          whatsappCallId: string;
        },
        null,
        Name
      >;
      dialWhatsAppCall: FunctionReference<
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
          destinationCountry?: string;
          participantAttributes?: Record<string, string>;
          participantIdentity?: string;
          participantMetadata?: string;
          participantName?: string;
          ringingTimeoutSeconds?: number;
          roomName?: string;
          whatsappBizOpaqueCallbackData?: string;
          whatsappCloudApiVersion: string;
          whatsappPhoneNumberId: string;
          whatsappToPhoneNumber: string;
        },
        { roomName: string; whatsappCallId: string },
        Name
      >;
      disconnectWhatsAppCall: FunctionReference<
        "action",
        "internal",
        {
          disconnectReason?: "BUSINESS_INITIATED" | "USER_INITIATED";
          whatsappCallId: string;
        },
        null,
        Name
      >;
      listConnectorSensitiveInputs: FunctionReference<
        "action",
        "internal",
        { call: { whatsappCallId: string } | { twilioCallId: string } },
        Array<{ sensitiveInputId: string }>,
        Name
      >;
      startConnectorSensitiveInput: FunctionReference<
        "action",
        "internal",
        { call: { whatsappCallId: string } | { twilioCallId: string } },
        { sensitiveInputId: string },
        Name
      >;
      stopConnectorSensitiveInput: FunctionReference<
        "action",
        "internal",
        {
          call: { whatsappCallId: string } | { twilioCallId: string };
          sensitiveInputId: string;
        },
        null,
        Name
      >;
    };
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
          mediaStartedAt?: number;
          participantIdentity?: string;
          participantSid?: string;
          roomName?: string;
          roomSid?: string;
          trackSid?: string;
        }>,
        Name
      >;
    };
    media: {
      createIngress: FunctionReference<
        "action",
        "internal",
        {
          enableTranscoding?: boolean;
          enabled?: boolean;
          inputType: "RTMP_INPUT" | "WHIP_INPUT" | "URL_INPUT";
          name?: string;
          participantIdentity: string;
          participantMetadata?: string;
          participantName?: string;
          roomName: string;
          url?: string;
        },
        {
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          streamKey?: string;
          updatedAt?: number;
          url?: string;
        },
        Name
      >;
      deleteIngress: FunctionReference<
        "action",
        "internal",
        { ingressId: string },
        {
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        },
        Name
      >;
      getEgress: FunctionReference<
        "action",
        "internal",
        { egressId: string },
        null | {
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        },
        Name
      >;
      getIngress: FunctionReference<
        "action",
        "internal",
        { ingressId: string },
        null | {
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        },
        Name
      >;
      getMediaSession: FunctionReference<
        "query",
        "internal",
        { id: string; kind: "egress" | "ingress" },
        null | {
          _creationTime: number;
          _id: string;
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          lastEventAt: number;
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        },
        Name
      >;
      listEgress: FunctionReference<
        "action",
        "internal",
        { active?: boolean; pageToken?: string; roomName?: string },
        {
          items: Array<{
            endedAt?: number;
            id: string;
            kind: "egress" | "ingress";
            participantIdentity?: string;
            roomName?: string;
            roomSid?: string;
            startedAt?: number;
            status: string;
            updatedAt?: number;
          }>;
          nextPageToken?: string;
        },
        Name
      >;
      listIngress: FunctionReference<
        "action",
        "internal",
        { pageToken?: string; roomName?: string },
        {
          items: Array<{
            endedAt?: number;
            id: string;
            kind: "egress" | "ingress";
            participantIdentity?: string;
            roomName?: string;
            roomSid?: string;
            startedAt?: number;
            status: string;
            updatedAt?: number;
          }>;
          nextPageToken?: string;
        },
        Name
      >;
      listMediaSessions: FunctionReference<
        "query",
        "internal",
        { limit?: number; roomName?: string },
        Array<{
          _creationTime: number;
          _id: string;
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          lastEventAt: number;
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        }>,
        Name
      >;
      startParticipantEgress: FunctionReference<
        "action",
        "internal",
        {
          file?: {
            fileType?: "MP4" | "OGG" | "MP3";
            filepath: string;
            s3?: { bucket: string; region: string };
          };
          identity: string;
          roomName: string;
          screenShare?: boolean;
          streamUrls?: Array<string>;
        },
        {
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        },
        Name
      >;
      startRoomCompositeEgress: FunctionReference<
        "action",
        "internal",
        {
          audioOnly?: boolean;
          file?: {
            fileType?: "MP4" | "OGG" | "MP3";
            filepath: string;
            s3?: { bucket: string; region: string };
          };
          layout?: string;
          roomName: string;
          streamUrls?: Array<string>;
          videoOnly?: boolean;
        },
        {
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        },
        Name
      >;
      startTrackCompositeEgress: FunctionReference<
        "action",
        "internal",
        {
          audioTrackId?: string;
          file?: {
            fileType?: "MP4" | "OGG" | "MP3";
            filepath: string;
            s3?: { bucket: string; region: string };
          };
          roomName: string;
          streamUrls?: Array<string>;
          videoTrackId?: string;
        },
        {
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        },
        Name
      >;
      startTrackEgress: FunctionReference<
        "action",
        "internal",
        {
          file: { filepath: string; s3?: { bucket: string; region: string } };
          roomName: string;
          trackId: string;
        },
        {
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        },
        Name
      >;
      startWebEgress: FunctionReference<
        "action",
        "internal",
        {
          audioOnly?: boolean;
          awaitStartSignal?: boolean;
          file?: {
            fileType?: "MP4" | "OGG" | "MP3";
            filepath: string;
            s3?: { bucket: string; region: string };
          };
          streamUrls?: Array<string>;
          url: string;
          videoOnly?: boolean;
        },
        {
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        },
        Name
      >;
      stopEgress: FunctionReference<
        "action",
        "internal",
        { egressId: string },
        {
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        },
        Name
      >;
      updateEgressLayout: FunctionReference<
        "action",
        "internal",
        { egressId: string; layout: string },
        {
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        },
        Name
      >;
      updateEgressStream: FunctionReference<
        "action",
        "internal",
        {
          addOutputUrls?: Array<string>;
          egressId: string;
          removeOutputUrls?: Array<string>;
        },
        {
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        },
        Name
      >;
      updateIngress: FunctionReference<
        "action",
        "internal",
        {
          enableTranscoding?: boolean;
          enabled?: boolean;
          ingressId: string;
          name?: string;
          participantIdentity?: string;
          participantMetadata?: string;
          participantName?: string;
          roomName?: string;
        },
        {
          endedAt?: number;
          id: string;
          kind: "egress" | "ingress";
          participantIdentity?: string;
          roomName?: string;
          roomSid?: string;
          startedAt?: number;
          status: string;
          updatedAt?: number;
        },
        Name
      >;
    };
    pages: {
      events: FunctionReference<
        "query",
        "internal",
        {
          paginationOpts: {
            cursor: string | null;
            endCursor?: string | null;
            id?: number;
            maximumBytesRead?: number;
            maximumRowsRead?: number;
            numItems: number;
          };
          roomName?: string;
        },
        {
          continueCursor: string;
          isDone: boolean;
          page: Array<{
            _creationTime: number;
            _id: string;
            createdAt: number;
            dispatchId?: string;
            egressId?: string;
            event: string;
            eventId: string;
            ingressId?: string;
            jobId?: string;
            mediaStartedAt?: number;
            participantIdentity?: string;
            participantSid?: string;
            roomName?: string;
            roomSid?: string;
            trackSid?: string;
          }>;
          pageStatus?: "SplitRecommended" | "SplitRequired" | null;
          splitCursor?: string | null;
        },
        Name
      >;
      media: FunctionReference<
        "query",
        "internal",
        {
          paginationOpts: {
            cursor: string | null;
            endCursor?: string | null;
            id?: number;
            maximumBytesRead?: number;
            maximumRowsRead?: number;
            numItems: number;
          };
          roomName?: string;
        },
        {
          continueCursor: string;
          isDone: boolean;
          page: Array<{
            _creationTime: number;
            _id: string;
            endedAt?: number;
            id: string;
            kind: "egress" | "ingress";
            lastEventAt: number;
            participantIdentity?: string;
            roomName?: string;
            roomSid?: string;
            startedAt?: number;
            status: string;
            updatedAt?: number;
          }>;
          pageStatus?: "SplitRecommended" | "SplitRequired" | null;
          splitCursor?: string | null;
        },
        Name
      >;
      participants: FunctionReference<
        "query",
        "internal",
        {
          paginationOpts: {
            cursor: string | null;
            endCursor?: string | null;
            id?: number;
            maximumBytesRead?: number;
            maximumRowsRead?: number;
            numItems: number;
          };
          roomName: string;
        },
        {
          continueCursor: string;
          isDone: boolean;
          page: Array<{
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
          }>;
          pageStatus?: "SplitRecommended" | "SplitRequired" | null;
          splitCursor?: string | null;
        },
        Name
      >;
      rooms: FunctionReference<
        "query",
        "internal",
        {
          paginationOpts: {
            cursor: string | null;
            endCursor?: string | null;
            id?: number;
            maximumBytesRead?: number;
            maximumRowsRead?: number;
            numItems: number;
          };
        },
        {
          continueCursor: string;
          isDone: boolean;
          page: Array<{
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
          }>;
          pageStatus?: "SplitRecommended" | "SplitRequired" | null;
          splitCursor?: string | null;
        },
        Name
      >;
    };
    participants: {
      forwardParticipant: FunctionReference<
        "action",
        "internal",
        { destinationRoom: string; identity: string; roomName: string },
        null,
        Name
      >;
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
      getLiveParticipant: FunctionReference<
        "action",
        "internal",
        { identity: string; roomName: string },
        {
          attributes?: Record<string, string>;
          identity: string;
          joinedAt?: number;
          kind?: number | string;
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
          sid: string;
          state?: number | string;
          tracks: Array<{
            mimeType?: string;
            muted?: boolean;
            name?: string;
            sid: string;
            source?: number | string;
            type?: number | string;
          }>;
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
      listLiveParticipants: FunctionReference<
        "action",
        "internal",
        { roomName: string },
        Array<{
          attributes?: Record<string, string>;
          identity: string;
          joinedAt?: number;
          kind?: number | string;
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
          sid: string;
          state?: number | string;
          tracks: Array<{
            mimeType?: string;
            muted?: boolean;
            name?: string;
            sid: string;
            source?: number | string;
            type?: number | string;
          }>;
        }>,
        Name
      >;
      moveParticipant: FunctionReference<
        "action",
        "internal",
        { destinationRoom: string; identity: string; roomName: string },
        null,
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
        { identity: string; revokeTokenTs?: bigint; roomName: string },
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
      updateSubscriptions: FunctionReference<
        "action",
        "internal",
        {
          identity: string;
          participantTracks?: Array<{
            participantSid: string;
            trackSids: Array<string>;
          }>;
          roomName: string;
          subscribe: boolean;
          trackSids?: Array<string>;
        },
        null,
        Name
      >;
    };
    recordings: {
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
          consentConfirmed: true;
          departureTimeout?: number;
          emptyTimeout?: number;
          maxParticipants?: number;
          metadata?: string;
          name: string;
          retentionDays?: number;
          tags?: Record<string, string>;
        },
        { name: string; recordingId: string; sid: string },
        Name
      >;
      get: FunctionReference<
        "query",
        "internal",
        { recordingId: string },
        {
          _creationTime: number;
          _id: string;
          bytes: number;
          expiresAt: number;
          roomName: string;
          roomSid?: string;
          segmentCount: number;
          status: "pending" | "recording" | "ready" | "failed" | "deleting";
        } | null,
        Name
      >;
      list: FunctionReference<
        "query",
        "internal",
        {
          paginationOpts: {
            cursor: string | null;
            endCursor?: string | null;
            id?: number;
            maximumBytesRead?: number;
            maximumRowsRead?: number;
            numItems: number;
          };
          roomName: string;
        },
        {
          continueCursor: string;
          isDone: boolean;
          page: Array<{
            _creationTime: number;
            _id: string;
            bytes: number;
            expiresAt: number;
            roomName: string;
            roomSid?: string;
            segmentCount: number;
            status: "pending" | "recording" | "ready" | "failed" | "deleting";
          }>;
          pageStatus?: "SplitRecommended" | "SplitRequired" | null;
          splitCursor?: string | null;
        },
        Name
      >;
      playback: FunctionReference<
        "action",
        "internal",
        { recordingId: string; ttlSeconds?: number },
        { url: string },
        Name
      >;
      remove: FunctionReference<
        "mutation",
        "internal",
        { recordingId: string },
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
      listLive: FunctionReference<
        "action",
        "internal",
        { names?: Array<string> },
        Array<{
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
    settings: {
      configure: FunctionReference<
        "mutation",
        "internal",
        {
          autoReconcile?: boolean;
          onEvent?:
            | import("convex/server").FunctionHandle_future<
                "mutation",
                {
                  event: {
                    createdAt: number;
                    dispatchId?: string;
                    egressId?: string;
                    event: string;
                    eventId: string;
                    ingressId?: string;
                    jobId?: string;
                    mediaStartedAt?: number;
                    participantIdentity?: string;
                    participantSid?: string;
                    roomName?: string;
                    roomSid?: string;
                    trackSid?: string;
                  };
                },
                null
              >
            | null;
          retentionDays?: number;
        },
        null,
        Name
      >;
      get: FunctionReference<
        "query",
        "internal",
        {},
        { autoReconcile: boolean; hasCallback: boolean; retentionDays: number },
        Name
      >;
    };
    sip: {
      createSipDispatchRule: FunctionReference<
        "action",
        "internal",
        {
          attributes?: Record<string, string>;
          hidePhoneNumber?: boolean;
          inboundNumbers?: Array<string>;
          metadata?: string;
          name?: string;
          numbers?: Array<string>;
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
          rule:
            | { pin?: string; roomName: string; type: "direct" }
            | { pin?: string; roomPrefix: string; type: "individual" }
            | {
                pin?: string;
                randomize?: boolean;
                roomPrefix: string;
                type: "callee";
              };
          trunkIds: Array<string>;
        },
        {
          hidePhoneNumber: boolean;
          name: string;
          sipDispatchRuleId: string;
          trunkIds: Array<string>;
        },
        Name
      >;
      createSipInboundTrunk: FunctionReference<
        "action",
        "internal",
        {
          allowedAddresses?: Array<string>;
          allowedNumbers?: Array<string>;
          auth?: { password: string; username: string };
          krispEnabled?: boolean;
          media?: {
            encryption:
              | "SIP_MEDIA_ENCRYPT_DISABLE"
              | "SIP_MEDIA_ENCRYPT_ALLOW"
              | "SIP_MEDIA_ENCRYPT_REQUIRE";
          };
          metadata?: string;
          name: string;
          numbers: Array<string>;
        },
        { name: string; numbers: Array<string>; sipTrunkId: string },
        Name
      >;
      createSipOutboundTrunk: FunctionReference<
        "action",
        "internal",
        {
          address: string;
          auth?: { password: string; username: string };
          media?: {
            encryption:
              | "SIP_MEDIA_ENCRYPT_DISABLE"
              | "SIP_MEDIA_ENCRYPT_ALLOW"
              | "SIP_MEDIA_ENCRYPT_REQUIRE";
          };
          metadata?: string;
          name: string;
          numbers: Array<string>;
          transport?:
            | "SIP_TRANSPORT_AUTO"
            | "SIP_TRANSPORT_UDP"
            | "SIP_TRANSPORT_TCP"
            | "SIP_TRANSPORT_TLS";
        },
        { name: string; numbers: Array<string>; sipTrunkId: string },
        Name
      >;
      createSipParticipant: FunctionReference<
        "action",
        "internal",
        {
          hidePhoneNumber?: boolean;
          krispEnabled?: boolean;
          maxCallDurationSeconds?: number;
          media?: {
            encryption:
              | "SIP_MEDIA_ENCRYPT_DISABLE"
              | "SIP_MEDIA_ENCRYPT_ALLOW"
              | "SIP_MEDIA_ENCRYPT_REQUIRE";
          };
          participantAttributes?: Record<string, string>;
          participantIdentity: string;
          participantMetadata?: string;
          participantName?: string;
          ringingTimeoutSeconds?: number;
          roomName: string;
          sipCallTo: string;
          sipNumber?: string;
          sipTrunkId: string;
          waitUntilAnswered?: boolean;
        },
        {
          participantId?: string;
          participantIdentity: string;
          roomName: string;
          sipCallId?: string;
        },
        Name
      >;
      deleteSipDispatchRule: FunctionReference<
        "action",
        "internal",
        { sipDispatchRuleId: string },
        null,
        Name
      >;
      deleteSipTrunk: FunctionReference<
        "action",
        "internal",
        { sipTrunkId: string },
        null,
        Name
      >;
      listSipDispatchRules: FunctionReference<
        "action",
        "internal",
        {
          afterId?: string;
          dispatchRuleIds?: Array<string>;
          limit?: number;
          trunkIds?: Array<string>;
        },
        Array<{
          hidePhoneNumber: boolean;
          name: string;
          sipDispatchRuleId: string;
          trunkIds: Array<string>;
        }>,
        Name
      >;
      listSipInboundTrunks: FunctionReference<
        "action",
        "internal",
        {
          afterId?: string;
          limit?: number;
          numbers?: Array<string>;
          trunkIds?: Array<string>;
        },
        Array<{ name: string; numbers: Array<string>; sipTrunkId: string }>,
        Name
      >;
      listSipOutboundTrunks: FunctionReference<
        "action",
        "internal",
        {
          afterId?: string;
          limit?: number;
          numbers?: Array<string>;
          trunkIds?: Array<string>;
        },
        Array<{ name: string; numbers: Array<string>; sipTrunkId: string }>,
        Name
      >;
      listSipSensitiveInputs: FunctionReference<
        "action",
        "internal",
        { sipCallId: string },
        Array<{ sensitiveInputId: string }>,
        Name
      >;
      startSipSensitiveInput: FunctionReference<
        "action",
        "internal",
        { sipCallId: string },
        { sensitiveInputId: string },
        Name
      >;
      stopSipSensitiveInput: FunctionReference<
        "action",
        "internal",
        { sensitiveInputId: string; sipCallId: string },
        null,
        Name
      >;
      transferSipParticipant: FunctionReference<
        "action",
        "internal",
        {
          participantIdentity: string;
          ringingTimeoutSeconds?: number;
          roomName: string;
          transferTo: string;
        },
        null,
        Name
      >;
      updateSipDispatchRule: FunctionReference<
        "action",
        "internal",
        {
          attributes?: Record<string, string>;
          metadata?: string;
          name?: string;
          rule?:
            | { pin?: string; roomName: string; type: "direct" }
            | { pin?: string; roomPrefix: string; type: "individual" }
            | {
                pin?: string;
                randomize?: boolean;
                roomPrefix: string;
                type: "callee";
              };
          sipDispatchRuleId: string;
          trunkIds?: Array<string>;
        },
        {
          hidePhoneNumber: boolean;
          name: string;
          sipDispatchRuleId: string;
          trunkIds: Array<string>;
        },
        Name
      >;
      updateSipInboundTrunk: FunctionReference<
        "action",
        "internal",
        {
          allowedAddresses?: Array<string>;
          allowedNumbers?: Array<string>;
          auth?: { password: string; username: string };
          media?: {
            encryption:
              | "SIP_MEDIA_ENCRYPT_DISABLE"
              | "SIP_MEDIA_ENCRYPT_ALLOW"
              | "SIP_MEDIA_ENCRYPT_REQUIRE";
          };
          metadata?: string;
          name?: string;
          numbers?: Array<string>;
          sipTrunkId: string;
        },
        { name: string; numbers: Array<string>; sipTrunkId: string },
        Name
      >;
      updateSipOutboundTrunk: FunctionReference<
        "action",
        "internal",
        {
          address?: string;
          auth?: { password: string; username: string };
          media?: {
            encryption:
              | "SIP_MEDIA_ENCRYPT_DISABLE"
              | "SIP_MEDIA_ENCRYPT_ALLOW"
              | "SIP_MEDIA_ENCRYPT_REQUIRE";
          };
          metadata?: string;
          name?: string;
          numbers?: Array<string>;
          sipTrunkId: string;
          transport?:
            | "SIP_TRANSPORT_AUTO"
            | "SIP_TRANSPORT_UDP"
            | "SIP_TRANSPORT_TCP"
            | "SIP_TRANSPORT_TLS";
        },
        { name: string; numbers: Array<string>; sipTrunkId: string },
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
