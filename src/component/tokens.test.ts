/// <reference types="vite/client" />

import { jwtVerify } from "jose";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api.js";
import { initConvexTest } from "./setup.test.js";

const API_KEY = "APITestKey";
const API_SECRET = "supersecretkeyfortestingonly_at_least_32b";

describe("tokens.mint", () => {
  test("returns a JWT signed with the api secret, carrying identity + grants", async () => {
    const t = initConvexTest();
    const result = await t.action(api.tokens.mint, {
      apiKey: API_KEY,
      apiSecret: API_SECRET,
      identity: "alice",
      name: "Alice",
      ttlSeconds: 600,
      videoGrant: { room: "demo", roomJoin: true, canPublish: true },
    });

    expect(result.identity).toBe("alice");
    expect(result.token).toMatch(/^eyJ/);

    const { payload } = await jwtVerify(
      result.token,
      new TextEncoder().encode(API_SECRET),
      { issuer: API_KEY },
    );
    expect(payload.sub).toBe("alice");
    expect(payload.name).toBe("Alice");
    expect((payload.video as { room?: string }).room).toBe("demo");
    expect((payload.video as { roomJoin?: boolean }).roomJoin).toBe(true);
  });

  test("includes agent dispatch when provided", async () => {
    const t = initConvexTest();
    const result = await t.action(api.tokens.mint, {
      apiKey: API_KEY,
      apiSecret: API_SECRET,
      identity: "bob",
      videoGrant: { room: "support" },
      agentDispatch: [{ agentName: "support-bot", metadata: "tier=pro" }],
    });
    const { payload } = await jwtVerify(
      result.token,
      new TextEncoder().encode(API_SECRET),
      { issuer: API_KEY },
    );
    const roomConfig = payload.roomConfig as {
      agents?: Array<{ agentName: string; metadata?: string }>;
    };
    expect(roomConfig.agents).toEqual([
      { agentName: "support-bot", metadata: "tier=pro" },
    ]);
  });
});
