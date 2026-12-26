import {
  CreateSIPDispatchRuleRequest,
  CreateSIPInboundTrunkRequest,
  CreateSIPOutboundTrunkRequest,
  CreateSIPParticipantRequest,
  DeleteSIPDispatchRuleRequest,
  DeleteSIPTrunkRequest,
  ListSensitiveInputsResponse,
  ListSIPDispatchRuleRequest,
  ListSIPInboundTrunkRequest,
  ListSIPOutboundTrunkRequest,
  ListSIPSensitiveInputsRequest,
  SIPDispatchRuleInfo,
  SIPInboundTrunkInfo,
  SIPMediaEncryption,
  SIPOutboundTrunkInfo,
  SIPParticipantInfo,
  SIPTransport,
  StartSIPSensitiveInputRequest,
  StopSIPSensitiveInputRequest,
  TransferSIPParticipantRequest,
  UpdateSIPDispatchRuleRequest,
  UpdateSIPInboundTrunkRequest,
  UpdateSIPOutboundTrunkRequest,
} from "@livekit/protocol";
import { jwtVerify } from "jose";
import { afterEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api.js";
import { initConvexTest, testEnv } from "./setup.test.js";

const roomName = "support";
const participantIdentity = "caller";
const sipTrunkId = "ST_example";
const sipDispatchRuleId = "SDR_example";
const numbers = ["+12025550100"];
const trunk = { name: "Support", numbers };
const auth = { username: "demo", password: "fixture-only" };
const credentials = {
  authUsername: auth.username,
  authPassword: auth.password,
};
const caller = { roomName, participantIdentity };
const dial = { ...caller, sipTrunkId, sipCallTo: numbers[0] };

afterEach(() => vi.unstubAllGlobals());

function mockSip(responses: Record<string, unknown>) {
  const requests = new Map<string, string>();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const method = url.split("/").at(-1)!;
    expect(url).toBe(
      `https://test.livekit.invalid/twirp/livekit.SIP/${method}`,
    );
    expect(responses).toHaveProperty(method);
    const bearer = new Headers(init.headers).get("Authorization")!;
    const { payload } = await jwtVerify(
      bearer.slice("Bearer ".length),
      new TextEncoder().encode(testEnv.LIVEKIT_API_SECRET),
      { issuer: testEnv.LIVEKIT_API_KEY, algorithms: ["HS256"] },
    );
    const transfer = method === "TransferSIPParticipant";
    expect(payload.sip).toEqual(
      transfer ||
        method === "CreateSIPParticipant" ||
        method.includes("SIPSensitiveInput")
        ? { call: true }
        : { admin: true },
    );
    expect(payload.video).toEqual(
      transfer ? { roomAdmin: true, room: roomName } : undefined,
    );
    requests.set(method, String(init.body));
    return Response.json(responses[method]);
  });
  return (method: string) => requests.get(method)!;
}

test("inbound trunks use scoped updates and omit credentials, metadata and headers", async () => {
  const t = initConvexTest();
  const summary = { ...trunk, sipTrunkId };
  const info = new SIPInboundTrunkInfo({
    ...summary,
    ...credentials,
    metadata: "private",
    headers: { "X-Private": "secret" },
  }).toJson();
  const body = mockSip({
    CreateSIPInboundTrunk: info,
    ListSIPInboundTrunk: { items: [info] },
    UpdateSIPInboundTrunk: info,
    DeleteSIPTrunk: info,
  });
  const allowedAddresses = ["192.0.2.0/24"];
  expect(
    await t.action(api.sip.createSipInboundTrunk, {
      ...trunk,
      auth,
      allowedAddresses,
    }),
  ).toEqual(summary);
  expect(
    CreateSIPInboundTrunkRequest.fromJsonString(body("CreateSIPInboundTrunk"))
      .trunk,
  ).toMatchObject({ ...trunk, ...credentials, allowedAddresses });
  expect(
    await t.action(api.sip.listSipInboundTrunks, {
      numbers,
      afterId: "ST_a",
      limit: 2,
    }),
  ).toEqual([summary]);
  expect(
    ListSIPInboundTrunkRequest.fromJsonString(body("ListSIPInboundTrunk")),
  ).toMatchObject({ numbers, page: { afterId: "ST_a", limit: 2 } });
  expect(
    await t.action(api.sip.updateSipInboundTrunk, {
      sipTrunkId,
      allowedNumbers: [],
      allowedAddresses,
    }),
  ).toEqual(summary);
  expect(
    UpdateSIPInboundTrunkRequest.fromJsonString(body("UpdateSIPInboundTrunk")),
  ).toMatchObject({
    sipTrunkId,
    action: {
      case: "update",
      value: {
        allowedNumbers: { clear: true },
        allowedAddresses: { set: allowedAddresses },
      },
    },
  });
  expect(await t.action(api.sip.deleteSipTrunk, { sipTrunkId })).toBeNull();
  expect(
    DeleteSIPTrunkRequest.fromJsonString(body("DeleteSIPTrunk")).sipTrunkId,
  ).toBe(sipTrunkId);
});

test("outbound trunks support secure media, transport and credential rotation", async () => {
  const t = initConvexTest();
  const summary = { ...trunk, sipTrunkId };
  const info = new SIPOutboundTrunkInfo({
    ...summary,
    ...credentials,
  }).toJson();
  const body = mockSip({
    CreateSIPOutboundTrunk: info,
    ListSIPOutboundTrunk: { items: [info] },
    UpdateSIPOutboundTrunk: info,
  });
  const address = "gateway.example.org:5061";
  expect(
    await t.action(api.sip.createSipOutboundTrunk, {
      ...trunk,
      address,
      transport: "SIP_TRANSPORT_TLS",
      media: { encryption: "SIP_MEDIA_ENCRYPT_REQUIRE" },
    }),
  ).toEqual(summary);
  expect(
    CreateSIPOutboundTrunkRequest.fromJsonString(body("CreateSIPOutboundTrunk"))
      .trunk,
  ).toMatchObject({
    address,
    transport: SIPTransport.SIP_TRANSPORT_TLS,
    media: { encryption: SIPMediaEncryption.SIP_MEDIA_ENCRYPT_REQUIRE },
  });
  expect(
    await t.action(api.sip.updateSipOutboundTrunk, {
      sipTrunkId,
      auth,
      numbers,
    }),
  ).toEqual(summary);
  expect(
    UpdateSIPOutboundTrunkRequest.fromJsonString(
      body("UpdateSIPOutboundTrunk"),
    ),
  ).toMatchObject({
    sipTrunkId,
    action: {
      case: "update",
      value: { ...credentials, numbers: { set: numbers } },
    },
  });
  expect(
    await t.action(api.sip.listSipOutboundTrunks, { trunkIds: [sipTrunkId] }),
  ).toEqual([summary]);
  expect(
    ListSIPOutboundTrunkRequest.fromJsonString(body("ListSIPOutboundTrunk"))
      .trunkIds,
  ).toEqual([sipTrunkId]);
});

test("dispatch rules scope calls to selected trunks and keep PINs out of results", async () => {
  const t = initConvexTest();
  const trunkIds = [sipTrunkId];
  const summary = {
    sipDispatchRuleId,
    trunkIds,
    name: "Support",
    hidePhoneNumber: true,
  };
  const direct = { roomName, pin: "4321" };
  const info = new SIPDispatchRuleInfo({
    ...summary,
    rule: { rule: { case: "dispatchRuleDirect", value: direct } },
  }).toJson();
  const body = mockSip({
    CreateSIPDispatchRule: info,
    ListSIPDispatchRule: { items: [info] },
    UpdateSIPDispatchRule: info,
    DeleteSIPDispatchRule: info,
  });
  expect(
    await t.action(api.sip.createSipDispatchRule, {
      trunkIds,
      rule: { type: "direct", ...direct },
      hidePhoneNumber: true,
      roomConfig: { agents: [{ agentName: "support" }] },
    }),
  ).toEqual(summary);
  expect(
    CreateSIPDispatchRuleRequest.fromJsonString(body("CreateSIPDispatchRule"))
      .dispatchRule,
  ).toMatchObject({
    trunkIds,
    rule: { rule: { case: "dispatchRuleDirect", value: direct } },
    roomConfig: { agents: [{ agentName: "support" }] },
  });
  expect(await t.action(api.sip.listSipDispatchRules, { trunkIds })).toEqual([
    summary,
  ]);
  expect(
    ListSIPDispatchRuleRequest.fromJsonString(body("ListSIPDispatchRule"))
      .trunkIds,
  ).toEqual(trunkIds);
  for (const type of ["individual", "callee"] as const) {
    expect(
      await t.action(api.sip.updateSipDispatchRule, {
        sipDispatchRuleId,
        trunkIds,
        rule: { type, roomPrefix: "staff-" },
      }),
    ).toEqual(summary);
    expect(
      UpdateSIPDispatchRuleRequest.fromJsonString(
        body("UpdateSIPDispatchRule"),
      ),
    ).toMatchObject({
      sipDispatchRuleId,
      action: {
        case: "update",
        value: {
          trunkIds: { set: trunkIds },
          rule: {
            rule: {
              case:
                type === "individual"
                  ? "dispatchRuleIndividual"
                  : "dispatchRuleCallee",
              value: { roomPrefix: "staff-" },
            },
          },
        },
      },
    });
  }
  expect(
    await t.action(api.sip.deleteSipDispatchRule, { sipDispatchRuleId }),
  ).toBeNull();
  expect(
    DeleteSIPDispatchRuleRequest.fromJsonString(body("DeleteSIPDispatchRule"))
      .sipDispatchRuleId,
  ).toBe(sipDispatchRuleId);
});

test("dial and transfer use phone grants, scoped room admin and protobuf durations", async () => {
  const t = initConvexTest();
  const result = {
    ...caller,
    participantId: "PA_example",
    sipCallId: "SCL_example",
  };
  const body = mockSip({
    CreateSIPParticipant: new SIPParticipantInfo(result).toJson(),
    TransferSIPParticipant: {},
  });
  expect(
    await t.action(api.sip.createSipParticipant, {
      ...dial,
      ringingTimeoutSeconds: 20,
      maxCallDurationSeconds: 900,
      waitUntilAnswered: true,
    }),
  ).toEqual(result);
  expect(
    CreateSIPParticipantRequest.fromJsonString(body("CreateSIPParticipant")),
  ).toMatchObject({
    ...dial,
    ringingTimeout: { seconds: 20n },
    maxCallDuration: { seconds: 900n },
    waitUntilAnswered: true,
  });
  const transfer = { ...caller, transferTo: "sip:staff@example.org" };
  expect(
    await t.action(api.sip.transferSipParticipant, {
      ...transfer,
      ringingTimeoutSeconds: 30,
    }),
  ).toBeNull();
  expect(
    TransferSIPParticipantRequest.fromJsonString(
      body("TransferSIPParticipant"),
    ),
  ).toMatchObject({ ...transfer, ringingTimeout: { seconds: 30n } });
});

test("sensitive input uses the SIP call grant and returns only active input IDs", async () => {
  const t = initConvexTest();
  const call = { sipCallId: "SCL_example" };
  const input = { sensitiveInputId: "SI_first" };
  const inputs = [input, { sensitiveInputId: "SI_second" }];
  const body = mockSip({
    StartSIPSensitiveInput: { ...input, privateData: "omit" },
    ListSIPSensitiveInputs: new ListSensitiveInputsResponse({
      sensitiveInputs: inputs,
    }).toJson(),
    StopSIPSensitiveInput: {},
  });
  expect(await t.action(api.sip.startSipSensitiveInput, call)).toEqual(input);
  expect(
    StartSIPSensitiveInputRequest.fromJsonString(
      body("StartSIPSensitiveInput"),
    ).toJson(),
  ).toEqual(call);
  expect(await t.action(api.sip.listSipSensitiveInputs, call)).toEqual(inputs);
  expect(
    ListSIPSensitiveInputsRequest.fromJsonString(
      body("ListSIPSensitiveInputs"),
    ).toJson(),
  ).toEqual(call);
  const stop = { ...call, ...input };
  expect(await t.action(api.sip.stopSipSensitiveInput, stop)).toBeNull();
  expect(
    StopSIPSensitiveInputRequest.fromJsonString(
      body("StopSIPSensitiveInput"),
    ).toJson(),
  ).toEqual(stop);
  mockSip({ ListSIPSensitiveInputs: {} });
  expect(await t.action(api.sip.listSipSensitiveInputs, call)).toEqual([]);
});

test("rejects ambiguous, empty and unsafe changes before requesting LiveKit", async () => {
  const t = initConvexTest();
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await expect(
    t.action(api.sip.startSipSensitiveInput, { sipCallId: " " }),
  ).rejects.toThrow("call ID");
  await expect(
    t.action(api.sip.stopSipSensitiveInput, {
      sipCallId: "SCL_example",
      sensitiveInputId: "",
    }),
  ).rejects.toThrow("sensitive input ID");
  await expect(
    t.action(api.sip.createSipDispatchRule, {
      trunkIds: [],
      rule: { type: "direct", roomName },
    }),
  ).rejects.toThrow("trunk IDs");
  await expect(
    t.action(api.sip.updateSipInboundTrunk, { sipTrunkId }),
  ).rejects.toThrow("at least one");
  await expect(
    t.action(api.sip.createSipOutboundTrunk, {
      ...trunk,
      address: "user:password@example.org",
    }),
  ).rejects.toThrow("hostname");
  await expect(
    t.action(api.sip.createSipParticipant, {
      ...dial,
      ringingTimeoutSeconds: -1,
    }),
  ).rejects.toThrow("duration");
  await expect(
    t.action(api.sip.transferSipParticipant, {
      ...caller,
      transferTo: "https://example.org",
    }),
  ).rejects.toThrow("transfer URI");
  expect(fetch).not.toHaveBeenCalled();
});

test("a failed dial never retries or returns the provider error body", async () => {
  const t = initConvexTest();
  const fetch = vi.fn(
    async () => new Response("private carrier details", { status: 503 }),
  );
  vi.stubGlobal("fetch", fetch);
  await expect(t.action(api.sip.createSipParticipant, dial)).rejects.toThrow(
    /^LiveKit SIP\.CreateSIPParticipant failed \(503\)$/,
  );
  expect(fetch).toHaveBeenCalledTimes(1);
});
