import assert from "node:assert/strict";
import console from "node:console";
import { setTimeout as sleep } from "node:timers/promises";
import {
  AudioStream,
  VideoStream,
  TrackKind,
  Room,
  RoomEvent,
  dispose,
} from "@livekit/rtc-node";
import {
  connectionOptions,
  grant,
  monitor,
  publishSource,
} from "./live-rtc.mjs";
import { autoRecord } from "./live-auto.mjs";

// Reattach readers on a full reconnect. Retain only frame counts and timings.
function observe(room, start, steady) {
  const frames = new Map();
  const readers = new Set();
  const failures = [];
  room.on(RoomEvent.TrackSubscribed, (track, _, p) => {
    if (!/^probe-\d+$/.test(p.identity)) return;
    const audio = track.kind === TrackKind.KIND_AUDIO;
    const key = p.identity + (audio ? "/audio" : "/video");
    const stats = frames.get(key) ?? { count: 0, last: 0, gap: 0, after: 0 };
    frames.set(key, stats);
    const reader = (
      audio ? new AudioStream(track) : new VideoStream(track)
    ).getReader();
    readers.add(reader);
    (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const ms = Date.now() - start;
        if (ms < 0) continue;
        if (audio && !value.data.some((n) => n > 100 || n < -100)) continue;
        if (ms < steady) {
          stats.count++;
          stats.gap = Math.max(stats.gap, ms - stats.last);
          stats.last = ms;
        }
        if (ms >= steady + 18000 && ms < steady + 31000) stats.after++;
      }
    })()
      .catch(() => failures.push(key))
      .finally(() => readers.delete(reader));
  });
  return {
    stop: () => Promise.allSettled([...readers].map((r) => r.cancel())),
    summary: () => {
      const streams = [...frames.values()];
      return {
        streams: streams.length,
        received: streams.filter((s) => s.count > 0).length,
        longestGapMs: Math.max(
          0,
          ...streams.flatMap((s) => [s.gap, steady - s.last]),
        ),
        recovered: streams.filter((s) => s.after >= 10).length,
        readerErrors: failures.length,
      };
    },
  };
}

async function exercise({ rpc, name, smoke, events, relay }) {
  const [target] = await rpc("rooms:listLive", { names: [name] });
  assert(target?.sid && target.name === name, "Missing test room");
  const amount = smoke ? 1 : 6;
  const indices = Array.from({ length: amount }, (_, i) => i);
  const auth = await Promise.all(
    indices.map((i) => rpc("tokens:mint", grant(name, "probe-" + i))),
  );
  const observer = await rpc("tokens:mint", grant(name, "observer", true));
  const room = new Room();
  // RTC Node installs a token refresh listener per subscribed track. Allow
  // both tracks per source and two replacement tracks during a full rejoin.
  room.setMaxListeners(4 * amount + 4);
  const steady = smoke ? 10000 : 90000;
  const start = Date.now() + (smoke ? 23000 : 38000);
  const state = monitor(room, start);
  const incoming = observe(room, start, steady);
  const samples = [];
  const workers = [];
  try {
    await room.connect(
      observer.url,
      observer.token,
      connectionOptions(true, relay),
    );
    workers.push(
      ...Array.from({ length: smoke ? 1 : 3 }, (_, pair) =>
        rpc("distributedProbe:publish", {
          name,
          sid: target.sid,
          start,
          pair,
          smoke,
        }),
      ),
    );
    workers.push(
      ...auth.map((credentials, index) =>
        publishSource(credentials, {
          start,
          index,
          steady,
          delay: index * 2000,
          relay,
          fault: index === 0 ? "signal" : null,
        }),
      ),
    );
    const inspect = async () => {
      for (const ms of [
        ...Array.from({ length: smoke ? 1 : 6 }, (_, i) => i * 15000),
        steady,
        steady + 23000,
      ]) {
        await sleep(Math.max(0, start + ms - Date.now()));
        const [remote, projected] = await Promise.all([
          rpc("participants:listLiveParticipants", { roomName: name }),
          rpc("participants:list", { roomName: name }),
        ]);
        const sources = remote.filter((p) => p.identity.startsWith("probe-"));
        const current = sources.filter((p) =>
          projected.some((m) => m.sid === p.sid && m.identity === p.identity),
        );
        const tracks = sources.filter(
          (p) =>
            ["audio/", "video/"].every((type) =>
              p.tracks.some((t) => t.mimeType?.startsWith(type)),
            ) && p.tracks.length === 2,
        );
        const signature = sources
          .map((p) =>
            [p.identity, p.sid, ...p.tracks.map((t) => t.sid).sort()].join(" "),
          )
          .sort()
          .join("|");
        samples.push({
          ms,
          projected: current.length,
          publishers: tracks.length,
          signature,
        });
        if (ms === 0 || ms >= steady)
          console.log("Room check", {
            ms,
            projected: current.length,
            publishers: tracks.length,
          });
      }
    };
    const results = await Promise.allSettled([...workers, inspect()]);
    const rejected = results.filter((r) => r.status === "rejected");
    const rows = results
      .slice(0, -1)
      .flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    const media = incoming.summary();
    console.log("Distributed media", media);
    console.log(
      "Publisher results",
      JSON.stringify(
        rows.map((r) => ({
          index: r.index,
          stage: r.stage,
          ready: r.ready,
          injected: r.injected,
          events: r.events,
          video: r.videoFrames,
          audio: r.audioFrames,
        })),
      ),
    );
    console.log("Observer events", JSON.stringify(state.events));
    assert(!rejected.length, "Distributed worker or sampling request failed");
    const all = 2 * amount;
    assert(
      rows.length === all &&
        rows.every(
          (r) =>
            r.stage === "done" &&
            r.ready < 0 &&
            r.audioFrames > steady / 25 &&
            r.videoFrames > steady / 200,
        ),
      "Missing or late publisher",
    );
    assert(
      samples.every((s) => s.publishers === all && s.projected === all),
      "Room membership or published tracks diverged",
    );
    assert(
      samples.slice(0, -1).every((s) => s.signature === samples[0].signature),
      "Unexpected track or session change",
    );
    assert(
      media.received === 2 * all &&
        media.recovered === 2 * all &&
        media.readerErrors === 0 &&
        media.longestGapMs < 3000,
      "Media interrupted or missing",
    );
    assert(
      rows.every((r) =>
        r.events.every(
          (e) =>
            r.injected && e.ms >= steady + 5000 && e.type !== "disconnected",
        ),
      ) && !state.events.length,
      "Unplanned reconnect",
    );
    const injected = rows.filter((r) => r.injected);
    assert(
      injected.length === 2 &&
        injected.every(
          (r) =>
            r.events.filter((e) => e.type === "reconnecting").length === 1 &&
            r.events.filter((e) => e.type === "reconnected").length === 1 &&
            r.events.filter((e) => e.type === "localTrackRepublished")
              .length === (r.index === 6 ? 2 : 0),
        ),
      "Reconnect not confirmed by SDK",
    );
    const history = await events(name);
    assert(
      rows.every((r) =>
        history.some(
          (e) =>
            e.participantIdentity === "probe-" + r.index &&
            e.event === "participant_joined",
        ),
      ),
      "Missing signed join events",
    );
    console.log("Distributed checks passed", {
      publishers: all,
      steadyMs: steady,
      samples: samples.length,
    });
  } finally {
    await Promise.allSettled(workers);
    await incoming.stop();
    await state.close();
    assert.equal(
      room.listenerCount(RoomEvent.TokenRefreshed),
      0,
      "Leaked track listeners",
    );
  }
}

export async function distributed(options) {
  const { name, rpc, smoke, until } = options;
  try {
    if (!smoke)
      return await autoRecord({
        ...options,
        publish: () => exercise(options),
        duration: 90,
        concurrentViewers: true,
      });
    try {
      await rpc("rooms:createRoom", {
        name,
        emptyTimeout: 60,
        departureTimeout: 5,
      });
      await exercise(options);
    } finally {
      const exists = async () =>
        (await rpc("rooms:listLive", { names: [name] })).some(
          (r) => r.name === name,
        );
      if (await exists()) await rpc("rooms:deleteRoom", { name });
      await until("distributed room cleanup", async () => !(await exists()));
    }
  } finally {
    await dispose();
  }
}
