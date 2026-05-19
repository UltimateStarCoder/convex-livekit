import { SignJWT, jwtVerify } from "jose";

const TOKEN_TYPE = "JWT";
const ALG = "HS256";
const ISSUER_LEEWAY_SECONDS = 60;

export type VideoGrant = {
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
  canPublishSources?: string[];
  canUpdateOwnMetadata?: boolean;
  hidden?: boolean;
  recorder?: boolean;
  agent?: boolean;
};

export type AccessTokenInput = {
  apiKey: string;
  apiSecret: string;
  identity: string;
  name?: string;
  metadata?: string;
  attributes?: Record<string, string>;
  ttlSeconds: number;
  video?: VideoGrant;
  roomConfig?: {
    agents?: { agentName: string; metadata?: string }[];
    name?: string;
  };
};

function secretKey(apiSecret: string): Uint8Array {
  return new TextEncoder().encode(apiSecret);
}

export async function signAccessToken(input: AccessTokenInput): Promise<string> {
  const claims: Record<string, unknown> = {
    name: input.name,
    metadata: input.metadata,
    attributes: input.attributes,
    video: input.video,
    roomConfig: input.roomConfig,
  };
  for (const k of Object.keys(claims)) {
    if (claims[k] === undefined) delete claims[k];
  }

  return await new SignJWT(claims)
    .setProtectedHeader({ alg: ALG, typ: TOKEN_TYPE })
    .setIssuer(input.apiKey)
    .setSubject(input.identity)
    .setJti(input.identity)
    .setIssuedAt()
    .setNotBefore("0s")
    .setExpirationTime(`${input.ttlSeconds}s`)
    .sign(secretKey(input.apiSecret));
}

export type WebhookPayload = {
  id?: string;
  event?: string;
  createdAt?: number;
  room?: Record<string, unknown>;
  participant?: Record<string, unknown>;
  track?: Record<string, unknown>;
  egressInfo?: Record<string, unknown>;
  ingressInfo?: Record<string, unknown>;
  [k: string]: unknown;
};

/**
 * Verify a LiveKit webhook request. The signed JWT in the Authorization header
 * embeds a base64 SHA-256 digest of the body; we check both.
 */
export async function verifyWebhook(
  apiKey: string,
  apiSecret: string,
  body: string,
  authHeader: string,
): Promise<WebhookPayload> {
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new Error("missing bearer token");

  const { payload } = await jwtVerify(token, secretKey(apiSecret), {
    issuer: apiKey,
    clockTolerance: ISSUER_LEEWAY_SECONDS,
  });

  const expected = await sha256Base64(body);
  const actual = String(payload.sha256 ?? "");
  if (actual !== expected) {
    throw new Error("webhook body hash mismatch");
  }

  return JSON.parse(body) as WebhookPayload;
}

async function sha256Base64(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  let s = "";
  const view = new Uint8Array(digest);
  for (let i = 0; i < view.length; i++) s += String.fromCharCode(view[i]);
  return btoa(s);
}

/**
 * Twirp RPC against LiveKit's RoomService. Signs a one-shot admin JWT and
 * POSTs JSON to `${url}/twirp/livekit.RoomService/<Method>`.
 */
export async function roomServiceRpc<T>(args: {
  url: string;
  apiKey: string;
  apiSecret: string;
  method: string;
  body: Record<string, unknown>;
  grant: VideoGrant;
}): Promise<T> {
  const token = await signAccessToken({
    apiKey: args.apiKey,
    apiSecret: args.apiSecret,
    identity: `srv-${Date.now()}`,
    ttlSeconds: 60,
    video: args.grant,
  });
  const httpUrl = args.url.replace(/^ws/, "http").replace(/\/+$/, "");
  const res = await fetch(
    `${httpUrl}/twirp/livekit.RoomService/${args.method}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(args.body),
    },
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `LiveKit RoomService.${args.method} failed (${res.status}): ${text}`,
    );
  }
  return (await res.json()) as T;
}
