import { SignJWT } from "jose";
import { expect, test } from "vitest";
import { verifyWebhook } from "./lk.js";
import { testEnv } from "./setup.test.js";

const { LIVEKIT_API_KEY: apiKey, LIVEKIT_API_SECRET: apiSecret } = testEnv;
const body = '{"event":"room_started","id":"evt-1"}';

async function signWebhook({
  alg = "HS256",
  exp = "1m",
  issuer = apiKey,
} = {}) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(body),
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
