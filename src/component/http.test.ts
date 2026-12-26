import { SignJWT } from "jose";
import { expect, test } from "vitest";
import { api } from "./_generated/api.js";
import { initConvexTest, testEnv } from "./setup.test.js";

const body = JSON.stringify({
  id: "EV_demo",
  event: "room_started",
  createdAt: "1700000001",
  room: { sid: "RM_demo", name: "café", turnPassword: "private" },
});

async function signedRequest(text: string): Promise<RequestInit> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  const authorization = await new SignJWT({
    sha256: btoa(String.fromCharCode(...new Uint8Array(digest))),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(testEnv.LIVEKIT_API_KEY)
    .setExpirationTime("1m")
    .sign(new TextEncoder().encode(testEnv.LIVEKIT_API_SECRET));
  return {
    method: "POST",
    body: text,
    headers: { authorization, "content-type": "application/webhook+json" },
  };
}

test("acknowledges a verified delivery and its retries exactly once", async () => {
  const t = initConvexTest();
  const request = await signedRequest(body);
  for (const handled of [true, false]) {
    const response = await t.fetch("/webhook", request);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ handled, eventId: "EV_demo" });
  }
  expect(await t.query(api.events.list, {})).toHaveLength(1);
  const room = await t.query(api.rooms.get, { name: "café" });
  expect(room?.sid).toBe("RM_demo");
  expect(room?.info).not.toHaveProperty("turnPassword");
});

test("rejects unsigned, altered, malformed and oversized requests without writing", async () => {
  const t = initConvexTest();
  const request = await signedRequest(body);
  const cases: [RequestInit, number][] = [
    [{ method: "POST", body }, 401],
    [{ ...request, body: body + " " }, 401],
    [await signedRequest("{"), 400],
    [await signedRequest("{}"), 400],
    [{ ...request, body: "x".repeat(256 * 1024 + 1) }, 413],
  ];
  for (const [init, status] of cases) {
    const res = await t.fetch("/webhook", init);
    expect(res.status).toBe(status);
    expect(await res.text()).not.toContain("private");
  }
  expect(await t.query(api.events.list, {})).toEqual([]);
  expect(await t.query(api.rooms.list, {})).toEqual([]);
});
