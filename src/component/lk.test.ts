import { SignJWT } from "jose";
import { expect, test } from "vitest";
import { encodeBase64, verifyWebhook } from "./lk.js";
import { testEnv } from "./setup.test.js";

const { LIVEKIT_API_KEY: apiKey, LIVEKIT_API_SECRET: apiSecret } = testEnv;
const body = '{"event":"room_started","id":"evt-1"}';

async function signWebhook({
  alg = "HS256",
  exp = "1m",
  issuer = apiKey,
  payload = body,
} = {}) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(payload),
  );
  const sha256 = btoa(String.fromCharCode(...new Uint8Array(digest)));
  const jwt = new SignJWT({ sha256 })
    .setProtectedHeader({ alg })
    .setIssuer(issuer);
  if (exp) jwt.setExpirationTime(exp);
  return await jwt.sign(new TextEncoder().encode(apiSecret));
}

test("verifies LiveKit's raw and Bearer headers against the exact request body", async () => {
  const token = await signWebhook();
  for (const header of [token, `Bearer ${token}`]) {
    await expect(
      verifyWebhook(apiKey, apiSecret, body, header),
    ).resolves.toEqual(JSON.parse(body));
  }
  await expect(
    verifyWebhook(apiKey, apiSecret, body + " ", token),
  ).rejects.toThrow(/hash mismatch/);
});

test.each([
  { exp: "" },
  { exp: "-1m" },
  { alg: "HS384" },
  { issuer: "other-project" },
])("rejects a webhook with invalid JWT properties %j", async (options) => {
  const token = await signWebhook(options);
  await expect(verifyWebhook(apiKey, apiSecret, body, token)).rejects.toThrow();
});

test("normalizes nested protobuf fields without rewriting user maps or opaque strings", async () => {
  const payload = JSON.stringify({
    participants: [
      { identity: "already_camel", joinedAt: "42" },
      {
        joined_at_ms: "1000",
        permission: { can_publish_sources: ["SCREEN_SHARE"] },
        attributes: { custom_key: "raw_value" },
        metadata: '{"leave_me":"as_is"}',
      },
    ],
    headers_to_attributes: { x_user_id: "participant_id" },
    participant_attributes: { customer_tier: "vip" },
    updated_at: "1",
    updatedAt: "2",
    custom__key_2_X_: null,
  });
  const token = await signWebhook({ payload });
  await expect(
    verifyWebhook(apiKey, apiSecret, payload, token),
  ).resolves.toEqual({
    participants: [
      { identity: "already_camel", joinedAt: "42" },
      {
        joinedAtMs: "1000",
        permission: { canPublishSources: ["SCREEN_SHARE"] },
        attributes: { custom_key: "raw_value" },
        metadata: '{"leave_me":"as_is"}',
      },
    ],
    headersToAttributes: { x_user_id: "participant_id" },
    participantAttributes: { customer_tier: "vip" },
    updatedAt: "2",
    custom_Key_2_X_: null,
  });
});

test.each([0, 32, 8191, 8192, 8193, 16385])(
  "encodes all %i payload bytes including data across chunk boundaries",
  (length) => {
    const bytes = Uint8Array.from({ length }, (_, i) => i % 256);
    expect(encodeBase64(bytes)).toEqual(btoa(String.fromCharCode(...bytes)));
  },
);
