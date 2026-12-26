import {
  AgentDispatch,
  CreateAgentDispatchRequest,
  DeleteAgentDispatchRequest,
  ForwardParticipantRequest,
  JobRestartPolicy,
  JobStateReason,
  JobStatus,
  ListAgentDispatchRequest,
  ListParticipantsRequest,
  MoveParticipantRequest,
  ParticipantInfo,
  RoomParticipantIdentity,
  TrackSource,
  UpdateSubscriptionsRequest,
} from "@livekit/protocol";
import { jwtVerify } from "jose";
import { afterEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api.js";
import { initConvexTest, testEnv } from "./setup.test.js";

const room = "studio";
const target = { roomName: room, identity: "alice" };

afterEach(() => vi.unstubAllGlobals());

function mockService(service: string, responses: Record<string, unknown>) {
  const requests = new Map<string, string>();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const method = url.split("/").at(-1)!;
    expect(url).toBe(
      `https://test.livekit.invalid/twirp/livekit.${service}/${method}`,
    );
    expect(responses).toHaveProperty(method);
    const bearer = new Headers(init.headers).get("Authorization")!;
    const { payload } = await jwtVerify(
      bearer.slice("Bearer ".length),
      new TextEncoder().encode(testEnv.LIVEKIT_API_SECRET),
      { issuer: testEnv.LIVEKIT_API_KEY, algorithms: ["HS256"] },
    );
    expect(payload.video).toEqual({
      roomAdmin: true,
      room,
      ...(["MoveParticipant", "ForwardParticipant"].includes(method) && {
        destinationRoom: "stage",
      }),
    });
    requests.set(method, String(init.body));
    return Response.json(responses[method]);
  });
  return (method: string) => requests.get(method)!;
}

test("direct reads expose live tracks and leave the webhook projection untouched", async () => {
  const t = initConvexTest();
  const info = new ParticipantInfo({
    sid: "PA_1",
    identity: target.identity,
    joinedAtMs: 1700000000123n,
    tracks: [{ sid: "TR_1", source: TrackSource.MICROPHONE, mid: "0" }],
  }).toJson();
  const body = mockService("RoomService", {
    GetParticipant: info,
    ListParticipants: { participants: [info] },
  });
  const participant = await t.action(
    api.participants.getLiveParticipant,
    target,
  );
  expect(participant).toEqual({
    sid: "PA_1",
    identity: target.identity,
    joinedAt: 1700000000123,
    tracks: [{ sid: "TR_1", source: "MICROPHONE" }],
  });
  expect(
    await t.action(api.participants.listLiveParticipants, { roomName: room }),
  ).toEqual([participant]);
  expect(
    RoomParticipantIdentity.fromJsonString(body("GetParticipant")),
  ).toMatchObject({ room, identity: target.identity });
  expect(
    ListParticipantsRequest.fromJsonString(body("ListParticipants")).room,
  ).toBe(room);
  expect(await t.query(api.participants.get, target)).toBeNull();
});

test("room transfers, subscriptions and removal use SDK requests and grants", async () => {
  const t = initConvexTest();
  const body = mockService("RoomService", {
    MoveParticipant: {},
    ForwardParticipant: {},
    UpdateSubscriptions: {},
    RemoveParticipant: {},
  });
  const destinationRoom = "stage";
  const destination = { ...target, destinationRoom };
  const expected = { room, identity: target.identity, destinationRoom };
  await t.action(api.participants.moveParticipant, destination);
  await t.action(api.participants.forwardParticipant, destination);
  expect(
    MoveParticipantRequest.fromJsonString(body("MoveParticipant")),
  ).toMatchObject(expected);
  expect(
    ForwardParticipantRequest.fromJsonString(body("ForwardParticipant")),
  ).toMatchObject(expected);
  const subscriptions = {
    subscribe: false,
    trackSids: ["TR_1"],
    participantTracks: [{ participantSid: "PA_2", trackSids: ["TR_2"] }],
  };
  await t.action(api.participants.updateSubscriptions, {
    ...target,
    ...subscriptions,
  });
  expect(
    UpdateSubscriptionsRequest.fromJsonString(body("UpdateSubscriptions")),
  ).toMatchObject({
    room,
    identity: target.identity,
    ...subscriptions,
  });
  await t.action(api.participants.removeParticipant, {
    ...target,
    revokeTokenTs: 1700000000n,
  });
  expect(
    RoomParticipantIdentity.fromJsonString(body("RemoveParticipant"))
      .revokeTokenTs,
  ).toBe(1700000000n);
});

test("participant and agent snapshots retain safe map keys and structured job reasons", async () => {
  const t = initConvexTest();
  const safe = { customer_id: "123", language: "日本語" };
  const attributes = { ...safe, $reserved: "omit", 言語: "omit" };
  mockService("RoomService", {
    ListParticipants: {
      participants: [
        {
          sid: "PA_1",
          identity: target.identity,
          attributes,
          permission: {
            canSubscribe: false,
            canPublish: true,
            futureFlag: true,
          },
        },
      ],
    },
  });
  expect(
    await t.action(api.participants.listLiveParticipants, { roomName: room }),
  ).toEqual([
    {
      sid: "PA_1",
      identity: target.identity,
      attributes: safe,
      permission: { canSubscribe: false, canPublish: true },
      tracks: [],
    },
  ]);

  const dispatch = new AgentDispatch({
    id: "AD_1",
    room,
    agentName: "greeter",
    attributes,
    state: {
      jobs: [
        {
          id: "AJ_1",
          state: {
            status: JobStatus.JS_CANCELLED,
            reason: JobStateReason.JSR_NO_CAPACITY,
            attempts: 2,
            error: "private worker details",
          },
        },
      ],
    },
  });
  mockService("AgentDispatchService", {
    ListDispatch: { agentDispatches: [dispatch.toJson()] },
  });
  expect(await t.action(api.agents.listDispatch, { roomName: room })).toEqual([
    {
      id: dispatch.id,
      room,
      agentName: dispatch.agentName,
      attributes: safe,
      state: {
        jobs: [
          {
            id: "AJ_1",
            state: {
              status: "JS_CANCELLED",
              reason: "JSR_NO_CAPACITY",
              attempts: 2,
            },
          },
        ],
      },
    },
  ]);
});

test("agent dispatch lifecycle uses room-scoped grants and omits nested room data", async () => {
  const t = initConvexTest();
  const options = {
    agentName: "greeter",
    metadata: "hello",
    deployment: "test",
    attributes: { language: "en" },
    threadId: "AT_1",
  };
  const dispatchId = "AD_1";
  const dispatch = new AgentDispatch({
    ...options,
    room,
    id: dispatchId,
    restartPolicy: JobRestartPolicy.JRP_NEVER,
    state: {
      jobs: [
        {
          id: "AJ_1",
          room: { turnPassword: "private" },
          state: { status: JobStatus.JS_RUNNING },
        },
      ],
    },
  }).toJson();
  const body = mockService("AgentDispatchService", {
    CreateDispatch: dispatch,
    ListDispatch: { agentDispatches: [dispatch] },
    DeleteDispatch: {},
  });
  const created = await t.action(api.agents.createDispatch, {
    roomName: room,
    ...options,
    restartPolicy: "JRP_NEVER",
  });
  expect(created).toEqual({
    ...options,
    room,
    id: dispatchId,
    restartPolicy: "JRP_NEVER",
    state: { jobs: [{ id: "AJ_1", state: { status: "JS_RUNNING" } }] },
  });
  expect(
    CreateAgentDispatchRequest.fromJsonString(body("CreateDispatch")),
  ).toMatchObject({
    room,
    ...options,
    restartPolicy: JobRestartPolicy.JRP_NEVER,
  });
  expect(await t.action(api.agents.listDispatch, { roomName: room })).toEqual([
    created,
  ]);
  expect(
    ListAgentDispatchRequest.fromJsonString(body("ListDispatch")).dispatchId,
  ).toBe("");
  const key = { roomName: room, dispatchId };
  expect(await t.action(api.agents.getDispatch, key)).toEqual(created);
  expect(
    ListAgentDispatchRequest.fromJsonString(body("ListDispatch")),
  ).toMatchObject({ room, dispatchId });
  await t.action(api.agents.deleteDispatch, key);
  expect(
    DeleteAgentDispatchRequest.fromJsonString(body("DeleteDispatch")),
  ).toMatchObject({ room, dispatchId });
});

test("automatic dispatches may omit the default agent name and pending job state", async () => {
  const t = initConvexTest();
  mockService("AgentDispatchService", {
    ListDispatch: { agentDispatches: [{ id: "AD_auto", room, state: null }] },
  });
  expect(await t.action(api.agents.listDispatch, { roomName: room })).toEqual([
    { id: "AD_auto", room, agentName: "" },
  ]);
});

test("omitted repeated protobuf fields give empty results", async () => {
  const t = initConvexTest();
  mockService("AgentDispatchService", { ListDispatch: {} });
  expect(
    await t.action(api.agents.getDispatch, {
      roomName: room,
      dispatchId: "AD_missing",
    }),
  ).toBeNull();
  expect(await t.action(api.agents.listDispatch, { roomName: room })).toEqual(
    [],
  );
  mockService("RoomService", { ListParticipants: {} });
  expect(
    await t.action(api.participants.listLiveParticipants, { roomName: room }),
  ).toEqual([]);
});

test("invalid dispatches and participant requests fail before any network call", async () => {
  const t = initConvexTest();
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await expect(
    t.action(api.agents.createDispatch, { roomName: room, agentName: " " }),
  ).rejects.toThrow(/agent name/);
  await expect(
    t.action(api.participants.forwardParticipant, {
      ...target,
      destinationRoom: "",
    }),
  ).rejects.toThrow(/destination room/);
  await expect(
    t.action(api.participants.updateSubscriptions, {
      ...target,
      subscribe: true,
    }),
  ).rejects.toThrow(/trackSids/);
  expect(fetch).not.toHaveBeenCalled();
});
