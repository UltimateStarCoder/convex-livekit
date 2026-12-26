import { RoomConfiguration } from "@livekit/protocol";
import { jwtVerify } from "jose";
import { TokenVerifier } from "livekit-server-sdk";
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
    expect(payload.video).not.toHaveProperty("canReceiveSensitiveData");
  });

  test("the official SDK accepts grants and agent dispatch on a join token", async () => {
    const t = initConvexTest();
    const roomConfig = {
      emptyTimeout: 120,
      tags: { tier: "pro" },
      agents: [
        {
          agentName: "support-bot",
          metadata: "tier=pro",
          attributes: { language: "en" },
          threadId: "thread-1",
          deployment: "dev",
          restartPolicy: "JRP_NEVER" as const,
        },
      ],
    };
    const result = await t.action(api.tokens.mint, {
      identity: "bob",
      videoGrant: {
        room: "support",
        roomJoin: true,
        canManageAgentSession: true,
        canReceiveSensitiveData: ["call_input"],
      },
      roomPreset: "customer-support",
      roomConfig,
    });
    const verifier = new TokenVerifier(
      testEnv.LIVEKIT_API_KEY,
      testEnv.LIVEKIT_API_SECRET,
    );
    const claims = await verifier.verify(result.token);
    expect(claims).toMatchObject({
      sub: "bob",
      video: {
        room: "support",
        roomJoin: true,
        canManageAgentSession: true,
        canReceiveSensitiveData: ["call_input"],
      },
      roomPreset: "customer-support",
    });
    expect(
      RoomConfiguration.fromJsonString(
        JSON.stringify(claims.roomConfig),
      ).toJson(),
    ).toEqual(roomConfig);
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
