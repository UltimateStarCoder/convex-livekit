import { defineTestApp } from "convex-test";
import { defineSchema } from "convex/server";
import { decodeJwt } from "jose";
import { expect, test } from "vitest";
import livekitTest from "../test.js";
import { LiveKit } from "./index.js";

test("the test helper supplies typed references for a named component", async () => {
  const app = defineTestApp({
    schema: defineSchema({}),
    components: { calls: livekitTest },
  });
  const { createTest } = app.defineModules({});
  const t = createTest();
  const client = new LiveKit(app.components.calls);
  expect(await t.query((ctx) => client.listRooms(ctx))).toEqual([]);
  const recordings = await t.query((ctx) =>
    client.paginateRecordings(ctx, {
      roomName: "studio",
      paginationOpts: { cursor: null, numItems: 5 },
    }),
  );
  expect(recordings.page).toEqual([]);
  const { token } = await t.action((ctx) =>
    client.mintToken(ctx, {
      identity: "alice",
      grant: { roomJoin: true, room: "office" },
    }),
  );
  expect(decodeJwt(token).video).toEqual({ roomJoin: true, room: "office" });
});
