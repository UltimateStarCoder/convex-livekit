import { type Infer, v } from "convex/values";
import { SignJWT, jwtVerify } from "jose";
import { env } from "./_generated/server.js";

const ALG = "HS256";
const CLOCK_TOLERANCE_SECONDS = 10;

export const videoGrantValidator = v.object({
  room: v.optional(v.string()),
  roomJoin: v.optional(v.boolean()),
  roomList: v.optional(v.boolean()),
  roomRecord: v.optional(v.boolean()),
  roomAdmin: v.optional(v.boolean()),
  roomCreate: v.optional(v.boolean()),
  ingressAdmin: v.optional(v.boolean()),
  canPublish: v.optional(v.boolean()),
  canSubscribe: v.optional(v.boolean()),
  canPublishData: v.optional(v.boolean()),
  canPublishSources: v.optional(
    v.array(
      v.union(
        v.literal("camera"),
        v.literal("microphone"),
        v.literal("screen_share"),
        v.literal("screen_share_audio"),
      ),
    ),
  ),
  canUpdateOwnMetadata: v.optional(v.boolean()),
  canSubscribeMetrics: v.optional(v.boolean()),
  canManageAgentSession: v.optional(v.boolean()),
  // Video grants use lowercase class names, unlike protobuf permissions.
  canReceiveSensitiveData: v.optional(v.array(v.literal("call_input"))),
  destinationRoom: v.optional(v.string()),
  hidden: v.optional(v.boolean()),
  recorder: v.optional(v.boolean()),
  agent: v.optional(v.boolean()),
});

export type VideoGrant = Infer<typeof videoGrantValidator>;

export const agentDispatchValidator = v.object({
  agentName: v.string(),
  metadata: v.optional(v.string()),
  attributes: v.optional(v.record(v.string(), v.string())),
  deployment: v.optional(v.string()),
  threadId: v.optional(v.string()),
  restartPolicy: v.optional(
    v.union(v.literal("JRP_ON_FAILURE"), v.literal("JRP_NEVER")),
  ),
});

// LiveKit accepts these creation options in both RoomConfiguration on
// a join token and CreateRoomRequest on the RoomService API.
export const roomOptions = {
  emptyTimeout: v.optional(v.number()),
  departureTimeout: v.optional(v.number()),
  maxParticipants: v.optional(v.number()),
  metadata: v.optional(v.string()),
  tags: v.optional(v.record(v.string(), v.string())),
  agents: v.optional(v.array(agentDispatchValidator)),
};

export const roomConfigValidator = v.object({
  name: v.optional(v.string()),
  ...roomOptions,
});

type AccessTokenInput = {
  identity?: string;
  name?: string;
  metadata?: string;
  attributes?: Record<string, string>;
  ttlSeconds: number;
  video?: VideoGrant;
  sip?: { admin?: boolean; call?: boolean };
  roomPreset?: string;
  roomConfig?: Infer<typeof roomConfigValidator>;
};

function secretKey(apiSecret: string): Uint8Array {
  return new TextEncoder().encode(apiSecret);
}

export async function signAccessToken(input: AccessTokenInput) {
  const {
    identity,
    ttlSeconds,
    video,
    name,
    metadata,
    attributes,
    roomPreset,
    roomConfig,
  } = input;
  if ((video?.roomJoin || video?.roomAdmin) && !video.room?.trim()) {
    throw new Error("A room is required for roomJoin or roomAdmin");
  }
  const issuedAt = Math.floor(Date.now() / 1000);
  const expiresAt = issuedAt + ttlSeconds;
  if (
    !Number.isSafeInteger(ttlSeconds) ||
    ttlSeconds <= 0 ||
    !Number.isSafeInteger(expiresAt)
  ) {
    throw new Error("ttlSeconds must be a positive integer");
  }

  const jwt = new SignJWT({
    name,
    metadata,
    attributes,
    video,
    sip: input.sip,
    roomPreset,
    roomConfig,
  })
    .setProtectedHeader({ alg: ALG, typ: "JWT" })
    .setIssuer(env.LIVEKIT_API_KEY)
    .setIssuedAt(issuedAt)
    .setNotBefore(issuedAt)
    .setExpirationTime(expiresAt);
  if (identity !== undefined) jwt.setSubject(identity);
  const token = await jwt.sign(secretKey(env.LIVEKIT_API_SECRET));
  return { token, expiresAt };
}

/** Verify LiveKit's signed request and the digest of the unmodified body. */
export async function verifyWebhook(
  apiKey: string,
  apiSecret: string,
  body: string,
  authHeader: string,
): Promise<unknown> {
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new Error("missing bearer token");

  const { payload } = await jwtVerify(token, secretKey(apiSecret), {
    issuer: apiKey,
    algorithms: [ALG],
    requiredClaims: ["exp", "sha256"],
    clockTolerance: CLOCK_TOLERANCE_SECONDS,
  });

  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(body),
  );
  if (payload.sha256 !== encodeBase64(new Uint8Array(digest))) {
    throw new Error("webhook body hash mismatch");
  }
  return protobufJson(JSON.parse(body));
}

export function encodeBase64(bytes: Uint8Array): string {
  // Bound the argument count even for large data packets. Encode once so
  // padding is only added at the end of the complete message.
  const chunkSize = 8192;
  if (bytes.length <= chunkSize) {
    return btoa(Reflect.apply(String.fromCharCode, undefined, bytes));
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += Reflect.apply(String.fromCharCode, undefined, chunk);
  }
  return btoa(binary);
}

type RoomServiceRequest =
  | { method: "ListRooms"; body: { names?: string[] } }
  | { method: "CreateRoom"; body: { name: string } & Record<string, unknown> }
  | { method: "DeleteRoom"; body: { room: string } }
  | {
      method: "MoveParticipant" | "ForwardParticipant";
      body: { room: string; destinationRoom: string; identity: string };
    }
  | {
      method:
        | "GetParticipant"
        | "ListParticipants"
        | "UpdateSubscriptions"
        | "SendData"
        | "UpdateRoomMetadata"
        | "RemoveParticipant"
        | "MutePublishedTrack"
        | "UpdateParticipant";
      body: { room: string } & Record<string, unknown>;
    };

/** Sign each Twirp request with only the permissions needed by its method. */
export async function roomServiceRpc<T = unknown>({
  method,
  body,
}: RoomServiceRequest): Promise<T> {
  const video: VideoGrant =
    method === "ListRooms"
      ? { roomList: true }
      : method === "CreateRoom" || method === "DeleteRoom"
        ? { roomCreate: true }
        : { roomAdmin: true, room: body.room };
  if (method === "MoveParticipant" || method === "ForwardParticipant") {
    if (!body.destinationRoom.trim() || body.destinationRoom === body.room)
      throw new Error("A distinct destination room is required");
    video.destinationRoom = body.destinationRoom;
  }
  return liveKitRpc<T>({
    service: "RoomService",
    method,
    body,
    video,
    readOnly:
      method === "ListRooms" ||
      method === "GetParticipant" ||
      method === "ListParticipants",
  });
}

type RpcRequest = Pick<AccessTokenInput, "video" | "sip"> & {
  service:
    | "RoomService"
    | "AgentDispatchService"
    | "Ingress"
    | "Egress"
    | "SIP"
    | "Connector";
  method: string;
  body: Record<string, unknown>;
  readOnly?: boolean;
};

// Retry only reads. A timeout on a write can mean that a paid call or a
// recording has already started. Never send the upstream response to clients.
export async function liveKitRpc<T = unknown>({
  service,
  method,
  body,
  video,
  sip,
  readOnly = false,
}: RpcRequest): Promise<T> {
  const { token } = await signAccessToken({ ttlSeconds: 60, video, sip });
  const httpUrl = env.LIVEKIT_URL.replace(/^ws/i, "http").replace(/\/+$/, "");
  const url = `${httpUrl}/twirp/livekit.${service}/${method}`;
  const options = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
    redirect: "error" as const,
  };
  for (let attempt = 0; ; attempt++) {
    const retry = readOnly && attempt < 2;
    let res: Response | undefined;
    try {
      res = await fetch(url, options);
    } catch {
      if (!retry)
        throw new Error(`LiveKit ${service}.${method} failed (network)`);
    }
    if (res?.ok) {
      try {
        return protobufJson(await res.json()) as T;
      } catch {
        throw new Error(`Invalid LiveKit ${service}.${method} response`);
      }
    }
    if (
      res &&
      (!retry || ![408, 429, 500, 502, 503, 504].includes(res.status))
    ) {
      throw new Error(`LiveKit ${service}.${method} failed (${res.status})`);
    }
    const delay = Number(res?.headers.get("retry-after"));
    if (delay > 5)
      throw new Error(`LiveKit ${service}.${method} deferred (${res?.status})`);
    await new Promise((resolve) =>
      setTimeout(
        resolve,
        Math.max(150 * 2 ** attempt, Number.isFinite(delay) ? delay * 1000 : 0),
      ),
    );
  }
}

// Protobuf JSON permits both field spellings. Preserve the keys of user maps
// and opaque strings (metadata, SDP, URLs) exactly as supplied.
const mapFields = new Set([
  "attributes",
  "participantAttributes",
  "tags",
  "headers",
  "headersToAttributes",
  "attributesToHeaders",
  "midToTrackId",
]);

// Only an underscore followed by a lowercase ASCII letter changes the key.
// Keep digits, uppercase letters, and trailing underscores intact.
function camelCaseField(field: string, firstUnderscore: number) {
  let start = 0;
  let result = "";
  for (let i = firstUnderscore; i !== -1; i = field.indexOf("_", i + 1)) {
    const code = field.charCodeAt(i + 1);
    if (code >= 97 && code <= 122) {
      result += field.slice(start, i) + String.fromCharCode(code - 32);
      start = i + 2;
    }
  }
  return start === 0 ? field : result + field.slice(start);
}

function protobufJson(value: unknown): unknown {
  // Participant and track lists repeat the same field names hundreds of
  // times. Share conversions only within this single response.
  const fieldNames: Record<string, string> = Object.create(null);

  function convert(item: unknown): unknown {
    if (!item || typeof item !== "object") return item;
    if (Array.isArray(item)) return item.map(convert);

    const source = item as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const field in source) {
      if (!Object.hasOwn(source, field)) continue;
      const first = field.indexOf("_");
      const key =
        first < 0
          ? field
          : (fieldNames[field] ??= camelCaseField(field, first));
      const child = source[field];
      result[key] =
        child && typeof child === "object" && !mapFields.has(key)
          ? convert(child)
          : child;
    }
    return result;
  }

  return convert(value);
}
