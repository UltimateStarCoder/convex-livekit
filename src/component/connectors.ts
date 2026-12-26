import { type Infer, v } from "convex/values";
import { action, env } from "./_generated/server.js";
import { agentDispatchValidator, liveKitRpc } from "./lk.js";

const connector = {
  service: "Connector",
  video: { roomCreate: true },
} as const;
const text = v.optional(v.string());
const participant = {
  agents: v.optional(v.array(agentDispatchValidator)),
  participantIdentity: text,
  participantName: text,
  participantMetadata: text,
  participantAttributes: v.optional(v.record(v.string(), v.string())),
  destinationCountry: text,
};
const whatsapp = v.object({
  ...participant,
  roomName: text,
  whatsappPhoneNumberId: v.string(),
  whatsappCloudApiVersion: v.string(),
  whatsappBizOpaqueCallbackData: text,
  ringingTimeoutSeconds: v.optional(v.number()),
});
const sdp = v.object({
  type: v.string(),
  sdp: v.string(),
  id: v.optional(v.number()),
  midToTrackId: v.optional(v.record(v.string(), v.string())),
});

function required(value: string | undefined, field: string) {
  if (!value?.trim()) throw new Error(`Missing ${field}`);
  return value;
}

function whatsappKey() {
  return required(env.LIVEKIT_WHATSAPP_API_KEY, "LIVEKIT_WHATSAPP_API_KEY");
}

function whatsappBody({
  ringingTimeoutSeconds,
  ...args
}: Infer<typeof whatsapp>) {
  required(args.whatsappPhoneNumberId, "whatsappPhoneNumberId");
  required(args.whatsappCloudApiVersion, "whatsappCloudApiVersion");
  if (
    ringingTimeoutSeconds !== undefined &&
    (!Number.isSafeInteger(ringingTimeoutSeconds) || ringingTimeoutSeconds <= 0)
  ) {
    throw new Error("ringingTimeoutSeconds must be a positive integer");
  }
  return {
    ...args,
    whatsappApiKey: whatsappKey(),
    ringingTimeout:
      ringingTimeoutSeconds === undefined
        ? undefined
        : `${ringingTimeoutSeconds}s`,
  };
}

export const dialWhatsAppCall = action({
  args: { ...whatsapp.fields, whatsappToPhoneNumber: v.string() },
  returns: v.object({ whatsappCallId: v.string(), roomName: v.string() }),
  handler: async (_ctx, args) => {
    required(args.whatsappToPhoneNumber, "whatsappToPhoneNumber");
    const { whatsappCallId, roomName } = await liveKitRpc<{
      whatsappCallId: string;
      roomName: string;
    }>({
      ...connector,
      method: "DialWhatsAppCall",
      body: whatsappBody(args),
    });
    return { whatsappCallId, roomName };
  },
});

export const acceptWhatsAppCall = action({
  args: {
    ...whatsapp.fields,
    whatsappCallId: v.string(),
    sdp,
    waitUntilAnswered: v.optional(v.boolean()),
  },
  returns: v.object({ roomName: v.string() }),
  handler: async (_ctx, args) => {
    required(args.whatsappCallId, "whatsappCallId");
    const { roomName } = await liveKitRpc<{ roomName: string }>({
      ...connector,
      method: "AcceptWhatsAppCall",
      body: whatsappBody(args),
    });
    return { roomName };
  },
});

export const connectWhatsAppCall = action({
  args: {
    whatsappCallId: v.string(),
    sdp,
    waitUntilAnswered: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (_ctx, args) => {
    required(args.whatsappCallId, "whatsappCallId");
    await liveKitRpc({
      ...connector,
      method: "ConnectWhatsAppCall",
      body: args,
    });
    return null;
  },
});

export const disconnectWhatsAppCall = action({
  args: {
    whatsappCallId: v.string(),
    disconnectReason: v.optional(
      v.union(v.literal("BUSINESS_INITIATED"), v.literal("USER_INITIATED")),
    ),
  },
  returns: v.null(),
  handler: async (
    _ctx,
    { whatsappCallId, disconnectReason = "BUSINESS_INITIATED" },
  ) => {
    required(whatsappCallId, "whatsappCallId");
    await liveKitRpc({
      ...connector,
      method: "DisconnectWhatsAppCall",
      body: {
        whatsappCallId,
        disconnectReason,
        whatsappApiKey:
          disconnectReason === "BUSINESS_INITIATED" ? whatsappKey() : undefined,
      },
    });
    return null;
  },
});

export const connectTwilioCall = action({
  args: {
    ...participant,
    roomName: v.string(),
    twilioCallDirection: v.union(
      v.literal("TWILIO_CALL_DIRECTION_INBOUND"),
      v.literal("TWILIO_CALL_DIRECTION_OUTBOUND"),
    ),
  },
  returns: v.object({ connectUrl: v.string(), callId: v.string() }),
  handler: async (_ctx, args) => {
    required(args.roomName, "roomName");
    const { connectUrl, callId } = await liveKitRpc<{
      connectUrl: string;
      callId: string;
    }>({
      ...connector,
      method: "ConnectTwilioCall",
      body: args,
    });
    return { connectUrl, callId };
  },
});

// Protobuf oneof: Twilio calls use the LiveKit call ID, not a Twilio CallSid.
const call = v.union(
  v.object({ whatsappCallId: v.string() }),
  v.object({ twilioCallId: v.string() }),
);
const input = v.object({ sensitiveInputId: v.string() });

function validateCall(args: Infer<typeof call>) {
  if ("whatsappCallId" in args) required(args.whatsappCallId, "whatsappCallId");
  else required(args.twilioCallId, "twilioCallId");
}

export const startConnectorSensitiveInput = action({
  args: { call },
  returns: input,
  handler: async (_ctx, { call }) => {
    validateCall(call);
    const { sensitiveInputId } = await liveKitRpc<Infer<typeof input>>({
      ...connector,
      method: "StartConnectorSensitiveInput",
      body: call,
    });
    return { sensitiveInputId };
  },
});

export const stopConnectorSensitiveInput = action({
  args: { call, ...input.fields },
  returns: v.null(),
  handler: async (_ctx, { call, sensitiveInputId }) => {
    validateCall(call);
    required(sensitiveInputId, "sensitiveInputId");
    await liveKitRpc({
      ...connector,
      method: "StopConnectorSensitiveInput",
      body: { ...call, sensitiveInputId },
    });
    return null;
  },
});

export const listConnectorSensitiveInputs = action({
  args: { call },
  returns: v.array(input),
  handler: async (_ctx, { call }) => {
    validateCall(call);
    const { sensitiveInputs } = await liveKitRpc<{
      sensitiveInputs?: Infer<typeof input>[];
    }>({
      ...connector,
      method: "ListConnectorSensitiveInputs",
      body: call,
      readOnly: true,
    });
    return (sensitiveInputs ?? []).map(({ sensitiveInputId }) => ({
      sensitiveInputId,
    }));
  },
});
