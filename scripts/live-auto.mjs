import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFile } from "node:child_process";
import console from "node:console";
import { pipeline } from "node:stream/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const { AbortSignal, URL, fetch } = globalThis;

// Keep signed URLs out of child processes and exception messages. Even the
// playlist's segment URLs must point to the pinned component deployment.
function trustedUrl(value, origin, base) {
  assert(
    typeof value === "string" && URL.canParse(value, base),
    "Invalid playback URL",
  );
  const url = new URL(value, base);
  assert(
    url.origin === origin &&
      !url.username &&
      !url.password &&
      url.pathname.startsWith("/livekit/") &&
      url.searchParams.get("token"),
    "Expected a signed URL on the test deployment",
  );
  return url;
}

async function request(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      cache: "no-store",
    }).catch(() => null);
    if (response && response.status !== 429 && response.status < 500)
      return response;
    await response?.body?.cancel();
    if (attempt < 2) {
      console.warn(
        "Retrying a transient playback GET.",
        response?.status ?? "transport",
      );
      await sleep(300 * (attempt + 1));
    }
  }
  throw new Error("Playback GET failed three times");
}

async function denied(url) {
  const response = await request(url);
  await response.body?.cancel();
  assert(
    [403, 404].includes(response.status),
    "Expected playback access to be denied",
  );
}

async function download(url, limit) {
  const unsigned = new URL(url);
  unsigned.searchParams.delete("token");
  await denied(unsigned);
  const response = await request(url);
  assert(response.status === 200 && response.body, "Signed playback failed");
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > limit) throw new Error("File exceeds test limit");
      chunks.push(chunk);
    }
  } catch {
    throw new Error("Playback data incomplete or oversized");
  }
  assert(size > 0, "Empty playback response");
  return Buffer.concat(chunks, size);
}

async function verifyViewers(playlist) {
  const start = Date.now();
  const viewers = await Promise.allSettled(
    Array.from({ length: 32 }, async () => {
      const response = await request(playlist);
      assert(
        response.ok &&
          response.headers.get("cache-control")?.includes("no-store"),
        "Unprotected or rejected playback",
      );
      const text = await response.text();
      const first = text
        .split(/\r?\n/)
        .find((line) => line.startsWith("part_"));
      const url = trustedUrl(first, playlist.origin, playlist);
      assert(
        url.pathname === new URL("part_00000.ts", playlist).pathname,
        "Wrong first segment",
      );
      const data = await request(url);
      assert(data.status === 200, "Concurrent segment request failed");
      const segment = new Uint8Array(await data.arrayBuffer());
      assert(
        segment[0] === 0x47 && segment.length % 188 === 0,
        "Invalid segment",
      );
      return Date.now() - start;
    }),
  );
  const times = viewers
    .filter((result) => result.status === "fulfilled")
    .map((result) => result.value)
    .sort((a, b) => a - b);
  console.log("Simultaneous playback checks.", {
    viewers: viewers.length,
    completed: times.length,
    p95ms: times[Math.ceil(times.length * 0.95) - 1],
  });
  assert(times.length === viewers.length, "Concurrent playback failed");
}

async function verifyPlayback(
  playlist,
  { segmentCount, bytes },
  duration,
  elapsed,
) {
  const text = (await download(playlist, 1024 * 1024)).toString("utf8");
  const lines = text
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim());
  assert(
    lines[0] === "#EXTM3U" && lines.includes("#EXT-X-ENDLIST"),
    "Expected a finalized HLS playlist",
  );
  const segments = lines
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => trustedUrl(line, playlist.origin, playlist));
  const directory = new URL(".", playlist).pathname;
  assert(
    segments.length === segmentCount &&
      segments.every(
        (url, i) =>
          url.pathname ===
          directory + "part_" + String(i).padStart(5, "0") + ".ts",
      ) &&
      new Set(segments.map((url) => url.pathname)).size === segmentCount,
    "HLS segment list differs from the recording",
  );
  const durations = lines
    .filter((line) => line.startsWith("#EXTINF:"))
    .map((line) => Number(line.slice(8).split(",")[0]));
  const seconds = durations.reduce((sum, n) => sum + n, 0);
  console.log("HLS timeline.", {
    requestedSeconds: duration,
    elapsedSeconds: Math.round(elapsed),
    playlistSeconds: Number(seconds.toFixed(2)),
  });
  // Room capture includes participant ramp-up and departure. Compare the
  // upper bound against the real wall time instead of a fixed startup guess.
  assert(
    durations.length === segmentCount &&
      durations.every((n) => n > 0) &&
      seconds <= elapsed + 10,
    "Invalid HLS duration",
  );
  // Fetch in bounded groups, feed the decoder in playlist order and let
  // backpressure limit memory even when validating a long recording.
  const latencies = [];
  let total = 0;
  async function* media() {
    for (let i = 0; i < segments.length; i += 8) {
      const group = await Promise.allSettled(
        segments.slice(i, i + 8).map(async (url) => {
          const start = Date.now();
          const data = await download(url, 6 * 1024 * 1024);
          latencies.push(Date.now() - start);
          return data;
        }),
      );
      for (const entry of group) {
        if (entry.status === "rejected") throw entry.reason;
        total += entry.value.length;
        yield entry.value;
      }
    }
  }
  const probe = promisify(execFile)(
    "ffprobe",
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "pipe",
      "-f",
      "mpegts",
      "-count_frames",
      "-show_entries",
      "stream=codec_type,nb_read_frames,avg_frame_rate,sample_rate",
      "-of",
      "json",
      "pipe:0",
    ],
    { timeout: 240000 },
  );
  const [input, output] = await Promise.allSettled([
    pipeline(media(), probe.child.stdin),
    probe,
  ]);
  if (input.status === "rejected") throw input.reason;
  assert(
    output.status === "fulfilled" && !output.value.stderr,
    "Could not cleanly decode HLS media",
  );
  const { stdout } = output.value;
  assert(
    total < bytes && bytes - total <= Buffer.byteLength(text),
    "Stored byte count mismatch",
  );
  const { streams } = JSON.parse(stdout);
  const audio = streams.find((s) => s.codec_type === "audio");
  const video = streams.find((s) => s.codec_type === "video");
  const [num, den] = video?.avg_frame_rate?.split("/").map(Number) ?? [];
  assert(
    (Number(audio?.nb_read_frames) * 1024) / Number(audio?.sample_rate) >=
      seconds * 0.97,
    "Incomplete decoded AAC audio",
  );
  assert(
    num > 0 &&
      den > 0 &&
      Number(video?.nb_read_frames) >= ((seconds * num) / den) * 0.95,
    "Incomplete decoded video",
  );
  latencies.sort((a, b) => a - b);
  console.log("Verified private HLS playback and decoded both tracks.", {
    segmentCount,
    seconds: Number(seconds.toFixed(2)),
    mediaBytes: total,
    videoFrames: Number(video.nb_read_frames),
    audioFrames: Number(audio.nb_read_frames),
    segmentCheckP95ms: latencies[Math.ceil(latencies.length * 0.95) - 1],
  });
  assert(
    seconds >= (duration >= 600 ? duration : duration - 6),
    "Truncated HLS recording",
  );
  return segments[0];
}

export async function autoRecord({
  rpc,
  name,
  deployment,
  until,
  events,
  publish,
  duration,
  concurrentViewers = false,
}) {
  const origin = "https://" + deployment + ".convex.site";
  let room, playlist, firstSegment;
  const current = async () =>
    (await rpc("rooms:listLive", { names: [name] })).find(
      (r) => r.name === name,
    );
  const stopRoom = async () => {
    const live = await current();
    if (!live) return;
    assert(!room.sid || live.sid === room.sid, "Test room was replaced");
    // The five-second departure timer can win the race with DeleteRoom.
    try {
      await rpc("rooms:deleteRoom", { name });
    } catch (error) {
      if (await current()) throw error;
    }
  };
  const idle = async () => {
    const { items } = await rpc("media:listEgress", {
      roomName: name,
      active: true,
    });
    return !items.length && !(await current());
  };
  const lookup = (recordingId) => rpc("recordings:get", { recordingId });
  assert(!(await current()), "Test room name already in use");
  const started = Date.now();
  try {
    const created = await rpc("recordings:createRoom", {
      name,
      consentConfirmed: true,
      retentionDays: 1,
      emptyTimeout: 60,
      departureTimeout: 5,
    });
    assert(
      created?.name === name && created.sid && created.recordingId,
      "Invalid recorded room",
    );
    room = created;
    let generatorError;
    try {
      await publish();
    } catch (error) {
      generatorError = error;
      console.warn(
        "Publisher check failed. Continuing independent playback checks.",
      );
    }
    await stopRoom();
    // Ending the room lets automatic Egress flush its final segments and playlist.
    const ready = await until(
      "automatic recording",
      async () => {
        const recording = await lookup(room.recordingId);
        assert(
          recording && !["failed", "deleting"].includes(recording.status),
          "Automatic recording failed",
        );
        if (recording.status === "ready") return recording;
      },
      90,
    );
    assert(
      ready.segmentCount > 0 && ready.bytes > 0,
      "Empty automatic recording",
    );
    await until("completed Egress and signed events", async () => {
      const { items } = await rpc("media:listEgress", { roomName: name });
      const job = items.find((item) => item.roomName === name);
      if (
        !job ||
        ["EGRESS_STARTING", "EGRESS_ACTIVE", "EGRESS_ENDING"].includes(
          job.status,
        )
      )
        return;
      assert(
        job.status === "EGRESS_COMPLETE",
        "Egress terminated with " + job.status,
      );
      const page = await events(name);
      return ["egress_started", "egress_ended"].every((event) =>
        page.some((row) => row.event === event && row.egressId === job.id),
      );
    });
    const result = await rpc("recordings:playback", {
      recordingId: room.recordingId,
      ttlSeconds: 300,
    });
    playlist = trustedUrl(result?.url, origin);
    assert(
      playlist.pathname ===
        "/livekit/recordings/" + room.recordingId + "/index.m3u8",
      "Unexpected recording playlist",
    );
    console.log("Finalized automatic recording.", {
      segmentCount: ready.segmentCount,
      bytes: ready.bytes,
    });
    const elapsed = (Date.now() - started) / 1000;
    const [decode, viewers] = await Promise.allSettled([
      verifyPlayback(playlist, ready, duration, elapsed),
      concurrentViewers ? verifyViewers(playlist) : undefined,
    ]);
    if (decode.status === "rejected") throw decode.reason;
    firstSegment = decode.value;
    if (viewers.status === "rejected") throw viewers.reason;
    if (generatorError) throw generatorError;
  } finally {
    if (!room) {
      // A lost CLI response can leave a reserved recording, with or without a SID.
      const { page } = await rpc("recordings:list", {
        roomName: name,
        paginationOpts: { cursor: null, numItems: 10 },
      });
      const row = page.find((r) => r.roomName === name);
      if (row) room = { recordingId: row._id, sid: row.roomSid };
    }
    if (room) {
      try {
        await stopRoom();
        await until("room and Egress cleanup", idle, 90);
      } finally {
        const { recordingId } = room;
        await rpc("recordings:remove", { recordingId });
        await until(
          "recording cleanup",
          async () => (await lookup(recordingId)) === null,
          90,
        );
        if (playlist) await denied(playlist);
        if (firstSegment) await denied(firstSegment);
      }
    }
  }
  console.log("Verified recording removal, revoked playback and room cleanup.");
}
