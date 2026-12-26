import {
  AcceptWhatsAppCallRequest,
  ConnectTwilioCallRequest,
  ConnectTwilioCallRequest_TwilioCallDirection,
  ConnectWhatsAppCallRequest,
  DialWhatsAppCallRequest,
  DisconnectWhatsAppCallRequest,
  DisconnectWhatsAppCallRequest_DisconnectReason,
  ListConnectorSensitiveInputsRequest,
  StartConnectorSensitiveInputRequest,
  StopConnectorSensitiveInputRequest,
} from "@livekit/protocol";
import { jwtVerify } from "jose";
import { afterEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api.js";
import { initConvexTest, testEnv } from "./setup.test.js";

const roomName = "support";
const whatsappCallId = "wacid.test";
const whatsapp = {
  roomName,
  whatsappPhoneNumberId: "123",
  whatsappCloudApiVersion: "24.0",
};
const key = "test-whatsapp-key";
const input = { sensitiveInputId: "SI_test" };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function mockConnector(responses: Record<string, unknown>) {
  const bodies = new Map<string, string>();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const method = url.split("/").at(-1)!;
    expect(url).toBe(
      `https://test.livekit.invalid/twirp/livekit.Connector/${method}`,
    );
    expect(responses).toHaveProperty(method);
    const bearer = new Headers(init.headers).get("Authorization")!;
    const { payload } = await jwtVerify(
      bearer.slice("Bearer ".length),
      new TextEncoder().encode(testEnv.LIVEKIT_API_SECRET),
      { issuer: testEnv.LIVEKIT_API_KEY, algorithms: ["HS256"] },
    );
    expect(payload.video).toEqual({ roomCreate: true });
    bodies.set(method, String(init.body));
    return Response.json(responses[method]);
  });
  return (method: string) => bodies.get(method)!;
}

test("WhatsApp call actions use server credentials and SDK wire formats", async () => {
  const t = initConvexTest();
  vi.stubEnv("LIVEKIT_WHATSAPP_API_KEY", key);
  const body = mockConnector({
    DialWhatsAppCall: { whatsappCallId, roomName, whatsappApiKey: key },
    AcceptWhatsAppCall: { roomName },
    ConnectWhatsAppCall: {},
    DisconnectWhatsAppCall: {},
  });
  const whatsappToPhoneNumber = "+12025550123";
  expect(
    await t.action(api.connectors.dialWhatsAppCall, {
      ...whatsapp,
      whatsappToPhoneNumber,
      ringingTimeoutSeconds: 15,
      agents: [{ agentName: "operator" }],
    }),
  ).toEqual({ whatsappCallId, roomName });
  expect(
    DialWhatsAppCallRequest.fromJsonString(body("DialWhatsAppCall")),
  ).toMatchObject({
    ...whatsapp,
    whatsappToPhoneNumber,
    whatsappApiKey: key,
    agents: [{ agentName: "operator" }],
    ringingTimeout: { seconds: 15n },
  });

  const sdp = { type: "offer", sdp: "example" };
  const accept = { ...whatsapp, whatsappCallId, sdp, waitUntilAnswered: true };
  expect(await t.action(api.connectors.acceptWhatsAppCall, accept)).toEqual({
    roomName,
  });
  expect(
    AcceptWhatsAppCallRequest.fromJsonString(body("AcceptWhatsAppCall")),
  ).toMatchObject({
    ...accept,
    whatsappApiKey: key,
  });
  const connect = { whatsappCallId, sdp: { ...sdp, type: "answer" } };
  await t.action(api.connectors.connectWhatsAppCall, connect);
  expect(
    ConnectWhatsAppCallRequest.fromJsonString(body("ConnectWhatsAppCall")),
  ).toMatchObject(connect);
  await t.action(api.connectors.disconnectWhatsAppCall, { whatsappCallId });
  expect(
    DisconnectWhatsAppCallRequest.fromJsonString(
      body("DisconnectWhatsAppCall"),
    ),
  ).toMatchObject({
    whatsappCallId,
    whatsappApiKey: key,
    disconnectReason:
      DisconnectWhatsAppCallRequest_DisconnectReason.BUSINESS_INITIATED,
  });
});

test("user-initiated disconnect works without the business key", async () => {
  const t = initConvexTest();
  vi.stubEnv("LIVEKIT_WHATSAPP_API_KEY", undefined);
  const body = mockConnector({ DisconnectWhatsAppCall: {} });
  await t.action(api.connectors.disconnectWhatsAppCall, {
    whatsappCallId,
    disconnectReason: "USER_INITIATED",
  });
  expect(JSON.parse(body("DisconnectWhatsAppCall"))).toEqual({
    whatsappCallId,
    disconnectReason: "USER_INITIATED",
  });
});

test("Twilio call ID and WhatsApp call ID each encode the correct sensitive input target", async () => {
  const t = initConvexTest();
  const twilio = {
    callId: "CALL_TWtest",
    connectUrl: "wss://test.invalid/stream",
  };
  const body = mockConnector({
    ConnectTwilioCall: twilio,
    StartConnectorSensitiveInput: input,
    ListConnectorSensitiveInputs: { sensitiveInputs: [input] },
    StopConnectorSensitiveInput: {},
  });
  expect(
    await t.action(api.connectors.connectTwilioCall, {
      roomName,
      twilioCallDirection: "TWILIO_CALL_DIRECTION_INBOUND",
    }),
  ).toEqual(twilio);
  expect(
    ConnectTwilioCallRequest.fromJsonString(body("ConnectTwilioCall")),
  ).toMatchObject({
    roomName,
    twilioCallDirection: ConnectTwilioCallRequest_TwilioCallDirection.INBOUND,
  });
  const call = { twilioCallId: twilio.callId };
  expect(
    await t.action(api.connectors.startConnectorSensitiveInput, { call }),
  ).toEqual(input);
  expect(
    StartConnectorSensitiveInputRequest.fromJsonString(
      body("StartConnectorSensitiveInput"),
    ).call,
  ).toEqual({ case: "twilioCallId", value: twilio.callId });
  expect(
    await t.action(api.connectors.listConnectorSensitiveInputs, {
      call: { whatsappCallId },
    }),
  ).toEqual([input]);
  expect(
    ListConnectorSensitiveInputsRequest.fromJsonString(
      body("ListConnectorSensitiveInputs"),
    ).call,
  ).toEqual({ case: "whatsappCallId", value: whatsappCallId });
  await t.action(api.connectors.stopConnectorSensitiveInput, {
    call,
    ...input,
  });
  expect(
    StopConnectorSensitiveInputRequest.fromJsonString(
      body("StopConnectorSensitiveInput"),
    ),
  ).toMatchObject({
    ...input,
    call: { case: "twilioCallId", value: twilio.callId },
  });
});

test("missing keys, invalid durations and ambiguous call IDs fail locally", async () => {
  const t = initConvexTest();
  vi.stubEnv("LIVEKIT_WHATSAPP_API_KEY", undefined);
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const args = { ...whatsapp, whatsappToPhoneNumber: "+12025550123" };
  await expect(t.action(api.connectors.dialWhatsAppCall, args)).rejects.toThrow(
    /LIVEKIT_WHATSAPP_API_KEY/,
  );
  await expect(
    t.action(api.connectors.dialWhatsAppCall, {
      ...args,
      ringingTimeoutSeconds: 1.5,
    }),
  ).rejects.toThrow(/positive integer/);
  await expect(
    t.action(api.connectors.startConnectorSensitiveInput, {
      call: { whatsappCallId, twilioCallId: "CALL_1" },
    }),
  ).rejects.toThrow();
  await expect(
    t.action(api.connectors.listConnectorSensitiveInputs, {
      call: { whatsappCallId: "" },
    }),
  ).rejects.toThrow(/whatsappCallId/);
  expect(fetch).not.toHaveBeenCalled();
});
