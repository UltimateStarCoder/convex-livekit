import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFile } from "node:child_process";
import console from "node:console";
import { createHash, randomBytes } from "node:crypto";
import { promisify } from "node:util";

const { URL, fetch, AbortSignal } = globalThis;
const sessions = 24;
const part = (i) => "part_" + String(i).padStart(5, "0") + ".ts";
const index = "index.m3u8";
const hash = (data) => createHash("sha256").update(data).digest("hex");

// Bound CLI processes separately from HTTP concurrency. Drain every in-flight
// operation (including sibling cleanup) before throwing the first error.
async function batch(rows, fn, width = rows.length) {
  const errors = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: width }, async () => {
      while (next < rows.length) {
        const i = next++;
        try {
          await fn(rows[i], i);
        } catch (error) {
          errors.push(error);
        }
      }
    }),
  );
  if (errors.length) {
    console.log("Failed operations in batch:", errors.length);
    throw errors[0];
  }
}

async function fixture() {
  const { stdout } = await promisify(execFile)(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=640x360:rate=15",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:sample_rate=48000",
      "-t",
      "4",
      "-c:v",
      "libx264",
      "-b:v",
      "500k",
      "-c:a",
      "aac",
      "-f",
      "mpegts",
      "pipe:1",
    ],
    { encoding: "buffer", timeout: 30000, maxBuffer: 1024 * 1024 },
  );
  assert(
    stdout[0] === 0x47 && stdout.length % 188 === 0,
    "Invalid MPEG-TS fixture",
  );
  return stdout;
}

// Exercise the actual HTTP receiver and File Storage without spending an
// Egress slot per writer. Only the dev CLI can reserve these synthetic rows.
export async function storageLoad({ rpc, name, deployment, stopping }) {
  const origin = "https://" + deployment + ".convex.site";
  const data = await fixture();
  const rows = Array.from({ length: sessions }, (_, i) => ({
    roomName: name + "-" + i,
    token: randomBytes(32).toString("hex"),
  }));
  const manifest = [
    "#EXTM3U",
    "#EXT-X-VERSION:3",
    "#EXT-X-TARGETDURATION:4",
    "#EXT-X-MEDIA-SEQUENCE:0",
    ...[0, 1, 2, 3].map((i) => "#EXTINF:4.0,\n" + part(i)),
    "#EXT-X-ENDLIST",
    "",
  ].join("\n");
  const stats = { PUT: [], GET: [] };
  async function http(url, status, opts = {}) {
    const start = Date.now();
    const response = await fetch(url, {
      ...opts,
      signal: AbortSignal.timeout(20000),
      redirect: "error",
      cache: "no-store",
    }).catch(() => {
      throw new Error("Recorder HTTP request failed");
    });
    const bytes = Buffer.from(await response.arrayBuffer());
    assert(
      response.status === status,
      "Expected HTTP " + status + ", got " + response.status,
    );
    if (status === 200) stats[opts.method ?? "GET"].push(Date.now() - start);
    return bytes;
  }
  async function wave(fn) {
    if (stopping()) throw new Error("Storage test interrupted");
    await batch(rows, fn);
  }
  const upload = (row, file, bytes, token = row.token, status = 200) =>
    http(row.base + file, status, {
      method: "PUT",
      headers: { "x-amz-security-token": token },
      body: bytes,
    });
  try {
    await batch(
      rows,
      async (row) => {
        if (stopping()) return;
        row.attempted = true;
        const recordingId = await rpc("recordings:reserve", {
          roomName: row.roomName,
          uploadHash: hash(row.token),
          retentionDays: 1,
        });
        row.key = { recordingId };
        row.base = origin + "/livekit/recordings/" + recordingId + "/";
        await rpc("recordings:bind", {
          ...row.key,
          roomSid: "synthetic-" + row.roomName,
        });
      },
      4,
    );
    console.log("Reserved synthetic Convex recordings.", {
      sessions,
      segmentBytes: data.length,
    });
    await wave((row, i) =>
      upload(row, part(0), data, rows[(i + 1) % sessions].token, 403),
    );
    // Deliver the final playlist early, repeat an upload and fill the gap last.
    for (const file of [part(2), part(0), part(2), index, part(3), part(1)])
      await wave((row) => upload(row, file, file === index ? manifest : data));
    await batch(
      rows,
      async (row) => {
        const { url } = await rpc("recordings:playback", {
          ...row.key,
          ttlSeconds: 300,
        });
        assert(URL.canParse(url), "Invalid playback URL");
        const link = new URL(url);
        assert(
          link.origin + link.pathname === row.base + index &&
            link.searchParams.has("token"),
          "Unexpected recording",
        );
        row.search = link.search;
      },
      4,
    );
    await wave((row, i) =>
      http(row.base + part(0) + rows[(i + 1) % sessions].search, 403),
    );
    await wave(async (row) => {
      const signed = await http(row.base + index + row.search, 200);
      assert(
        signed.toString("utf8") ===
          manifest.replace(/\.ts/g, ".ts" + row.search),
        "Signed playlist mismatch",
      );
    });
    for (let i = 0; i < 4; i++)
      await wave(async (row) => {
        assert(
          data.equals(await http(row.base + part(i) + row.search, 200)),
          "Segment bytes changed",
        );
      });
    for (const [method, times] of Object.entries(stats)) {
      times.sort((a, b) => a - b);
      console.log(method, {
        requests: times.length,
        p95ms: times[Math.ceil(0.95 * times.length) - 1],
        maxMs: times.at(-1),
      });
    }
  } finally {
    await batch(
      rows,
      async (row) => {
        if (!row.attempted) return;
        if (!row.key) {
          const { page } = await rpc("recordings:list", {
            roomName: row.roomName,
            paginationOpts: { cursor: null, numItems: 1 },
          });
          if (page[0]?.roomName !== row.roomName) return;
          row.key = { recordingId: page[0]._id };
        }
        // Five files fit in the first deletion transaction.
        await rpc("recordings:remove", row.key);
        if (row.search) await http(row.base + part(0) + row.search, 403);
      },
      4,
    );
    console.log("Removed synthetic storage sessions and verified revocations.");
  }
}
