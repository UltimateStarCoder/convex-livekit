import { jwtVerify } from "jose";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api.js";
import { initConvexTest, testEnv } from "./setup.test.js";

const secret = new TextEncoder().encode(testEnv.LIVEKIT_API_SECRET);

describe("tokens.mint", () => {
  test("signs the requested grants and returns the exact JWT expiration", async () => {
    const t = initConvexTest();
    const result = await t.action(api.tokens.mint, {
      identity: "alice",
      name: "Alice",
      ttlSeconds: 600,
      videoGrant: {
        room: "demo",
        roomJoin: true,
        canPublish: true,
        canPublishSources: ["microphone"],
      },
    });

    expect(result.identity).toBe("alice");
    expect(result.url).toBe(testEnv.LIVEKIT_URL);
    const { payload } = await jwtVerify(result.token, secret, {
      issuer: testEnv.LIVEKIT_API_KEY,
      algorithms: ["HS256"],
    });
    expect(payload).toMatchObject({
      sub: "alice",
      name: "Alice",
      exp: result.expiresAt,
      iat: result.expiresAt - 600,
      video: {
        room: "demo",
        roomJoin: true,
        canPublish: true,
        canPublishSources: ["microphone"],
      },
    });
  });

  test("includes agent dispatch when provided", async () => {
    const t = initConvexTest();
    const result = await t.action(api.tokens.mint, {
      identity: "bob",
      videoGrant: { room: "support", roomJoin: true },
      agentDispatch: [{ agentName: "support-bot", metadata: "tier=pro" }],
    });
    const { payload } = await jwtVerify(result.token, secret, {
      issuer: testEnv.LIVEKIT_API_KEY,
    });
    expect(payload.roomConfig).toEqual({
      agents: [{ agentName: "support-bot", metadata: "tier=pro" }],
    });
  });

  test.each([0, -1, 0.5, Infinity, NaN])(
    "rejects invalid TTL %s",
    async (ttlSeconds) => {
      const t = initConvexTest();
      await expect(
        t.action(api.tokens.mint, { identity: "alice", ttlSeconds }),
      ).rejects.toThrow(/ttlSeconds/);
    },
  );

  test("requires an identity and scopes join and admin grants to a room", async () => {
    const t = initConvexTest();
    await expect(t.action(api.tokens.mint, { identity: " " })).rejects.toThrow(
      /identity/,
    );
    for (const videoGrant of [{ roomJoin: true }, { roomAdmin: true }]) {
      await expect(
        t.action(api.tokens.mint, { identity: "alice", videoGrant }),
      ).rejects.toThrow(/room is required/);
    }
  });
});
