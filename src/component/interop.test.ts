import {
  CreateRoomRequest,
  DataPacket_Kind,
  DeleteRoomRequest,
  ListRoomsRequest,
  ListRoomsResponse,
  MuteRoomTrackRequest,
  ParticipantInfo_State,
  Room,
  RoomParticipantIdentity,
  SensitivityClass,
  SendDataRequest,
  UpdateParticipantRequest,
  UpdateRoomMetadataRequest,
  WebhookEvent,
} from "@livekit/protocol";
import { AccessToken } from "livekit-server-sdk";
import { afterEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api.js";
import { initConvexTest, testEnv } from "./setup.test.js";

const room = new Room({
  name: "studio",
  sid: "RM_studio",
  creationTimeMs: 1700000000123n,
});
const participant = { roomName: room.name, identity: "alice" };

afterEach(() => {
  vi.unstubAllGlobals();
});

async function signedWebhook(event: WebhookEvent) {
  const body = event.toJsonString();
  const token = new AccessToken(
    testEnv.LIVEKIT_API_KEY,
    testEnv.LIVEKIT_API_SECRET,
    { ttl: 60 },
  );
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(body),
  );
  token.sha256 = btoa(String.fromCharCode(...new Uint8Array(hash)));
  return {
    method: "POST",
    headers: {
      Authorization: await token.toJwt(),
      "Content-Type": "application/webhook+json",
    },
    body,
  };
}

test("accepts a LiveKit SDK signed protobuf webhook only with its original body", async () => {
  const t = initConvexTest();
  const event = new WebhookEvent({
    id: "EV_join",
    event: "participant_joined",
    createdAt: 1700000001n,
    room,
    participant: {
      sid: "PA_alice",
      identity: participant.identity,
      name: "Alícia",
      state: ParticipantInfo_State.ACTIVE,
      joinedAtMs: 1700000000789n,
      permission: {
        canManageAgentSession: true,
        canSubscribeMetrics: true,
        canReceiveSensitiveData: [SensitivityClass.SC_CALL_INPUT],
      },
    },
  });
  const request = await signedWebhook(event);
  const altered = await t.fetch("/webhook", {
    ...request,
    body: request.body + "\n",
  });
  expect(altered.status).toBe(401);
  expect(await t.query(api.events.list, {})).toEqual([]);

  const response = await t.fetch("/webhook", request);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ eventId: event.id, handled: true });
  expect(await t.query(api.participants.get, participant)).toMatchObject({
    ...participant,
    name: "Alícia",
    state: "ACTIVE",
    joinedAt: 1700000000789,
    permission: {
      canManageAgentSession: true,
      canSubscribeMetrics: true,
      canReceiveSensitiveData: ["SC_CALL_INPUT"],
    },
  });
  expect(await t.query(api.rooms.get, { name: room.name })).toMatchObject({
    sid: room.sid,
    startedAt: Number(room.creationTimeMs),
  });
});

test("agent jobs are visible by room without retaining private dispatch details", async () => {
  const t = initConvexTest();
  for (const event of ["agent_job_started", "agent_job_ended"]) {
    const request = await signedWebhook(
      new WebhookEvent({
        id: "EV_" + event,
        event,
        createdAt: 1700000001n,
        job: {
          id: "AJ_1",
          dispatchId: "AD_1",
          room,
          metadata: "private",
          attributes: { customer: "private" },
        },
      }),
    );
    expect((await t.fetch("/webhook", request)).status).toBe(200);
  }
  const events = await t.query(api.events.list, { roomName: room.name });
  expect(events).toHaveLength(2);
  for (const event of events) {
    expect(event).toMatchObject({
      jobId: "AJ_1",
      dispatchId: "AD_1",
      roomSid: room.sid,
    });
    expect(JSON.stringify(event)).not.toContain("private");
  }
  expect(await t.query(api.rooms.get, { name: room.name })).toBeNull();
});

test("LiveKit's protobuf decoders accept each RoomService action's JSON", async () => {
  const t = initConvexTest();
  const fetch = vi.fn(async (url: string, _init: RequestInit) => {
    if (url.endsWith("/CreateRoom")) return Response.json(room.toJson());
    if (url.endsWith("/ListRooms")) {
      return Response.json(new ListRoomsResponse({ rooms: [room] }).toJson());
    }
    return Response.json({});
  });
  vi.stubGlobal("fetch", fetch);

  let nextCall = 0;
  function body(method: string) {
    expect(fetch).toHaveBeenCalledTimes(nextCall + 1);
    const [url, init] = fetch.mock.calls[nextCall++];
    expect(url).toBe(
      `https://test.livekit.invalid/twirp/livekit.RoomService/${method}`,
    );
    expect(init.method).toBe("POST");
    return String(init.body);
  }

  const create = {
    name: room.name,
    emptyTimeout: 90,
    departureTimeout: 30,
    maxParticipants: 10,
    metadata: "meeting",
    roomPreset: "conference",
    tags: { plan: "demo" },
    agents: [{ agentName: "greeter", attributes: { language: "en" } }],
  };
  expect(await t.action(api.rooms.createRoom, create)).toEqual({
    name: room.name,
    sid: room.sid,
  });
  expect(CreateRoomRequest.fromJsonString(body("CreateRoom"))).toMatchObject(
    create,
  );

  expect(await t.action(api.rooms.healthCheck)).toEqual({
    ok: true,
    roomCount: 1,
  });
  expect(ListRoomsRequest.fromJsonString(body("ListRooms")).names).toEqual([]);
  await t.fetch(
    "/webhook",
    await signedWebhook(
      new WebhookEvent({
        id: "EV_start",
        event: "room_started",
        room,
        createdAt: 1700000000n,
      }),
    ),
  );
  expect(await t.action(api.rooms.reconcileRooms)).toEqual({ pruned: 0 });
  expect(ListRoomsRequest.fromJsonString(body("ListRooms")).names).toEqual([
    room.name,
  ]);

  await t.action(api.rooms.updateRoomMetadata, {
    roomName: room.name,
    metadata: "new",
  });
  expect(
    UpdateRoomMetadataRequest.fromJsonString(body("UpdateRoomMetadata")),
  ).toMatchObject({
    room: room.name,
    metadata: "new",
  });

  for (const kind of ["reliable", "lossy"] as const) {
    const bytes = new Uint8Array([0, 128, 255]);
    await t.action(api.rooms.sendData, {
      roomName: room.name,
      data: bytes.buffer,
      kind,
      destinationIdentities: [participant.identity],
      topic: "notes",
    });
    const sent = SendDataRequest.fromJsonString(body("SendData"));
    expect(sent).toMatchObject({
      room: room.name,
      kind:
        kind === "reliable" ? DataPacket_Kind.RELIABLE : DataPacket_Kind.LOSSY,
      destinationIdentities: [participant.identity],
      topic: "notes",
    });
    expect([...sent.data]).toEqual([...bytes]);
    expect(sent.nonce).toHaveLength(16);
  }

  const target = { room: room.name, identity: participant.identity };
  const track = { trackSid: "TR_mic", muted: true };
  await t.action(api.participants.mutePublishedTrack, {
    ...participant,
    ...track,
  });
  expect(
    MuteRoomTrackRequest.fromJsonString(body("MutePublishedTrack")),
  ).toMatchObject({
    ...target,
    ...track,
  });

  const update = {
    name: "Alice",
    metadata: "moderator",
    attributes: { team: "blue" },
    permission: {
      canSubscribe: true,
      canPublish: true,
      canPublishData: true,
      canUpdateMetadata: true,
      canSubscribeMetrics: true,
      canManageAgentSession: true,
      canPublishSources: ["MICROPHONE" as const],
      canReceiveSensitiveData: ["SC_CALL_INPUT" as const],
      hidden: false,
    },
  };
  await t.action(api.participants.updateParticipant, {
    ...participant,
    ...update,
  });
  expect(
    UpdateParticipantRequest.fromJsonString(body("UpdateParticipant")).toJson({
      emitDefaultValues: true,
    }),
  ).toMatchObject({
    ...target,
    ...update,
  });
  await t.action(api.participants.removeParticipant, participant);
  expect(
    RoomParticipantIdentity.fromJsonString(body("RemoveParticipant")),
  ).toMatchObject(target);
  await t.action(api.rooms.deleteRoom, { name: room.name });
  expect(DeleteRoomRequest.fromJsonString(body("DeleteRoom")).room).toBe(
    room.name,
  );
});
