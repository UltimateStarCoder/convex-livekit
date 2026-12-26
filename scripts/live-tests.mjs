import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import console from "node:console";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv, promisify } from "node:util";

const root = join(import.meta.dirname, "..");
const { URL, fetch, AbortSignal } = globalThis;
const load = (name) => parseEnv(readFileSync(join(root, name), "utf8"));
const { LIVE_TEST_PROJECT: project, LIVE_TEST_DEPLOYMENT: deployment } =
  load("live-tests.local");
const mode = process.argv[2] ?? "check";
assert(
  process.argv.length <= 3 &&
    [
      "check",
      "sip",
      "loopback",
      "publish",
      "auto",
      "soak",
      "parallel",
      "parallel-mixed",
      "parallel-paced",
      "distributed-smoke",
      "distributed",
      "storage-load",
      "record",
      "record-s3",
      "watch-sip",
    ].includes(mode),
  "Choose check, sip, loopback, publish, auto, soak, parallel, parallel-mixed, parallel-paced, distributed-smoke, distributed, storage-load, record, record-s3 or watch-sip.",
);
assert(
  /^p_[a-z0-9]+$/.test(project) && /^[a-z]+-[a-z]+-\d+$/.test(deployment),
  "Pin both dev targets in live-tests.local.",
);
assert(
  load(".env.local").CONVEX_DEPLOYMENT === "dev:" + deployment,
  "The pinned deployment must match the local dev deployment.",
);
assert(
  !process.env.CONVEX_DEPLOY_KEY && !process.env.CONVEX_SELF_HOSTED_URL,
  "Use your personal CLI login for dev.",
);

const lkEnv = { ...process.env, LK_NO_SKILLS_PROMPT: "1" };
for (const key of Object.keys(lkEnv)) {
  if (key.startsWith("LIVEKIT_")) delete lkEnv[key];
}
const convex = join(root, "node_modules/.bin/convex");
const target = ["--deployment", deployment];
const selected = ["--project", project];
let interrupted = false;
const publishers = new Set();
const soak = mode === "soak";
const parallel = mode.startsWith("parallel");
const paced = mode === "parallel-paced";
const warmup = paced ? 150 : 90;
const cameras = mode === "parallel-mixed" ? 4 : 12;
const duration =
  {
    soak: 600,
    parallel: 90,
    "parallel-mixed": 90,
    "parallel-paced": 90,
    auto: 25,
    record: 50,
    loopback: 50,
    "record-s3": 50,
  }[mode] ?? 20;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    interrupted = true;
    for (const child of publishers) child.kill();
    process.exitCode = 1;
    console.log("Stopping the test and cleaning up.");
  });
}
async function run(bin, args, label = bin) {
  try {
    const { stdout } = await promisify(execFile)(bin, args, {
      cwd: root,
      timeout:
        label === "distributedProbe:publish"
          ? 230000
          : bin === "ffmpeg" && soak
            ? 120000
            : mode === "storage-load"
              ? 60000
              : 30000,
      env: bin === "lk" ? lkEnv : process.env,
    });
    return stdout.trim();
  } catch (err) {
    // Keep CLI output, URLs, credentials and phone numbers out of test logs.
    const status = err.stderr?.match(
      /LiveKit \w+\.\w+ failed \(\d+\)|Expected a secure LiveKit RTMPS endpoint|Both synthetic tracks are required/,
    )?.[0];
    // eslint-disable-next-line preserve-caught-error -- stderr can contain secrets
    throw new Error(
      [label, "failed", status ?? err.code ?? err.signal ?? "unknown"].join(
        " ",
      ),
    );
  }
}
async function rpc(method, args = {}) {
  if (
    interrupted &&
    /:(create|update|start|mint|relay|upload|reserve|bind|playback)/.test(
      method,
    )
  )
    throw new Error("Test interrupted");
  const output = await run(
    convex,
    [
      "run",
      ...target,
      ...(method.startsWith("liveTest:") ||
      method.startsWith("distributedProbe:")
        ? []
        : ["--component", "convexLivekit"]),
      method,
      JSON.stringify(args),
    ],
    method,
  );
  try {
    return output ? JSON.parse(output) : null;
  } catch {
    throw new Error("Invalid CLI response for " + method);
  }
}
async function preflight() {
  const [info, hooks, url, names] = await Promise.all([
    run("lk", ["project", "get", "--json", project]),
    run("lk", ["project", "webhook", "list", ...selected, "--json"]),
    run(convex, ["env", "get", "LIVEKIT_URL", ...target]),
    run(convex, ["env", "list", "--names-only", ...target]),
  ]);
  const p = JSON.parse(info);
  assert(
    p.id === project &&
      p.isPrivate &&
      p.url === url &&
      url.startsWith("wss://"),
    "Convex and the private LiveKit project must match.",
  );
  assert(
    JSON.parse(hooks).some(
      (h) => h.url === "https://" + deployment + ".convex.site/livekit/webhook",
    ),
    "Missing dev webhook on the specified LiveKit project.",
  );
  const [health, inbound, outbound, routes, egress] = await Promise.all([
    rpc("rooms:healthCheck"),
    rpc("sip:listSipInboundTrunks"),
    rpc("sip:listSipOutboundTrunks"),
    rpc("sip:listSipDispatchRules"),
    rpc("media:listEgress", { active: true }),
  ]);
  const keys = names.split(/\s+/);
  const s3 = ["LIVEKIT_S3_ACCESS_KEY", "LIVEKIT_S3_SECRET"].every((k) =>
    keys.includes(k),
  );
  assert(health.ok, "RoomService health check failed.");
  console.log("Verified dev project and webhook.", {
    rooms: health.roomCount,
    inbound: inbound.length,
    outbound: outbound.length,
    routes: routes.length,
    activeEgress: egress.items.length,
    s3KeysPresent: s3,
  });
  return {
    s3,
    inbound,
    outbound,
    routes,
    rooms: health.roomCount,
    active: egress.items.length,
  };
}
const id = randomUUID();
const name = "convex-livekit-test-" + id;
async function events(roomName) {
  const history = [];
  let cursor = null;
  for (let i = 0; i < 3; i++) {
    const result = await rpc("pages:events", {
      roomName,
      paginationOpts: { numItems: 100, cursor },
    });
    history.push(...result.page);
    if (result.isDone) break;
    cursor = result.continueCursor;
  }
  return history;
}

async function until(label, check, seconds = 30) {
  const deadline = Date.now() + seconds * 1000;
  do {
    if (interrupted && !label.includes("cleanup"))
      throw new Error("Test interrupted");
    const value = await check();
    if (value) return value;
    await sleep(1000);
  } while (Date.now() < deadline);
  throw new Error("Timed out waiting for " + label);
}

// Provision only an isolated routing fixture. No carrier or public number.
async function sipFixture() {
  const fixtures = async () => {
    const [trunks, rules] = await Promise.all([
      rpc("sip:listSipInboundTrunks"),
      rpc("sip:listSipDispatchRules"),
    ]);
    return {
      trunks: trunks.filter((t) => t.name === name),
      rules: rules.filter(
        (r) => r.name === name || r.name === name + "-verified",
      ),
    };
  };
  try {
    const { sipTrunkId } = await rpc("sip:createSipInboundTrunk", {
      name,
      numbers: ["+12025550100"],
      allowedAddresses: ["192.0.2.1/32"],
    });
    const trunkIds = [sipTrunkId];
    const { sipDispatchRuleId } = await rpc("sip:createSipDispatchRule", {
      name,
      trunkIds,
      hidePhoneNumber: true,
      rule: { type: "direct", roomName: name },
    });
    await rpc("sip:updateSipDispatchRule", {
      sipDispatchRuleId,
      name: name + "-verified",
    });
    const rules = await rpc("sip:listSipDispatchRules", {
      dispatchRuleIds: [sipDispatchRuleId],
    });
    const rule = rules.find((r) => r.sipDispatchRuleId === sipDispatchRuleId);
    assert(
      rule?.name === name + "-verified" &&
        rule.hidePhoneNumber &&
        rule.trunkIds.length === 1 &&
        rule.trunkIds[0] === sipTrunkId,
      "Unexpected SIP route.",
    );
  } finally {
    // A timed-out creation may have succeeded before the response was lost.
    const { trunks, rules } = await fixtures();
    await Promise.allSettled(
      rules.map(({ sipDispatchRuleId }) =>
        rpc("sip:deleteSipDispatchRule", { sipDispatchRuleId }),
      ),
    );
    await Promise.allSettled(
      trunks.map(({ sipTrunkId }) => rpc("sip:deleteSipTrunk", { sipTrunkId })),
    );
    const remaining = await fixtures();
    assert(
      !remaining.rules.length && !remaining.trunks.length,
      "Check SIP cleanup for " + name,
    );
  }
  console.log(
    "SIP trunk and scoped dispatch verified and removed. No call placed.",
  );
}

async function watchSip() {
  const roomName = process.env.LIVE_TEST_SIP_ROOM;
  assert(
    /^convex-livekit-test-[a-z0-9-]{8,64}$/.test(roomName),
    "Select a dedicated inbound test room.",
  );
  const started = Date.now();
  console.log("Waiting up to 90 seconds for a new inbound SIP participant.");
  const sid = await until(
    "SIP audio track",
    async () => {
      const callers = await rpc("participants:list", { roomName });
      const caller = callers.find(
        (p) =>
          (p.kind === "SIP" || p.kind === 3) && p.joinedAt >= started - 1000,
      );
      if (!caller) return;
      const live = await rpc("participants:listLiveParticipants", { roomName });
      if (
        live
          .find((p) => p.sid === caller.sid)
          ?.tracks.some(
            (t) =>
              t.type === "AUDIO" ||
              t.type === 0 ||
              t.mimeType?.startsWith("audio/"),
          )
      )
        return caller.sid;
    },
    90,
  );
  console.log("SIP participant and audio track verified. Waiting for hangup.");
  await until(
    "SIP join and leave webhooks",
    async () => {
      const history = await events(roomName);
      return ["participant_joined", "participant_left"].every((type) =>
        history.some((e) => e.event === type && e.participantSid === sid),
      );
    },
    90,
  );
  console.log("Received both SIP join and leave events.");
}

const state = await preflight();
if (interrupted) throw new Error("Test interrupted");
if (!["check", "watch-sip"].includes(mode)) console.log("Temporary run", id);
if (mode === "loopback") {
  assert(
    !state.inbound.length && !state.outbound.length && !state.routes.length,
    "Use an empty SIP test project.",
  );
  const { loopback } = await import("./live-sip.mjs");
  await withTracks(([, audio]) =>
    loopback({ rpc, name, project, lkEnv, events, until, audio }),
  );
} else if (mode === "sip") {
  assert(
    !state.inbound.length && !state.routes.length,
    "Use an empty SIP test project.",
  );
  await sipFixture();
} else if (mode === "watch-sip") {
  assert(
    state.routes.length,
    "Assign an approved number and dispatch rule first.",
  );
  await watchSip();
} else if (mode === "distributed-smoke" || mode === "distributed") {
  assert(
    !state.rooms && !state.active,
    "Run distributed tests on an idle dev project",
  );
  const { distributed } = await import("./live-distributed.mjs");
  await distributed({
    rpc,
    name,
    deployment,
    until,
    events,
    smoke: mode === "distributed-smoke",
    relay: process.env.LIVE_TEST_RELAY_ONLY === "1",
  });
} else if (mode === "storage-load") {
  const { storageLoad } = await import("./live-load.mjs");
  await storageLoad({ rpc, name, deployment, stopping: () => interrupted });
} else if (mode === "auto" || soak || parallel) {
  if (parallel) {
    const rooms = await rpc("rooms:listLive", {});
    assert(
      state.active < 2 &&
        rooms.length <= 1 &&
        rooms.every((room) =>
          /^convex-livekit-test-[0-9a-f-]{36}$/.test(room.name),
        ),
      "Use an idle test project or run alongside one synthetic recording.",
    );
  }
  if (soak)
    assert(
      !state.rooms && !state.active,
      "Use an idle project for the soak test.",
    );
  const { autoRecord } = await import("./live-auto.mjs");
  const captureRoom = (publish) =>
    autoRecord({
      rpc,
      name,
      deployment,
      duration,
      concurrentViewers: parallel || soak,
      until,
      events,
      publish,
    });
  if (paced)
    await withTracks((tracks) => captureRoom(() => publishGroup(tracks)));
  else if (parallel) await captureRoom(publishGroup);
  else
    await withTracks((tracks, dir) => captureRoom(() => publish(dir, tracks)));
} else if (mode === "record-s3") {
  assert(
    state.s3,
    "Recording blocked. Configure private storage on dev first.",
  );
  const { prepareStorage } = await import("./live-storage.mjs");
  const storage = await prepareStorage(id);
  try {
    await mediaTest(storage);
  } finally {
    await storage.cleanup();
  }
} else {
  await mediaTest();
}

async function generateTracks(dir) {
  const video = join(dir, "pattern.ivf");
  const audio = join(dir, "signal.ogg");
  // Track negotiation takes time. Keep media available for the full
  // measurement interval, even if publishing starts well after joining.
  const seconds = String(duration + (soak || paced ? warmup : 0));
  await run("ffmpeg", [
    "-nostdin",
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    paced
      ? "testsrc=size=160x90:rate=8,format=yuv420p"
      : soak
        ? "testsrc=size=320x180:rate=15,format=yuv420p"
        : "testsrc2=size=640x360:rate=15",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:sample_rate=48000",
    "-map",
    "0:v",
    "-t",
    seconds,
    "-c:v",
    "libvpx",
    "-deadline",
    "realtime",
    "-b:v",
    paced ? "32k" : soak ? "150k" : "350k",
    video,
    "-map",
    "1:a",
    "-t",
    seconds,
    "-c:a",
    "libopus",
    ...(paced ? ["-b:a", "16k"] : []),
    audio,
  ]);
  for (const [path, codec] of [
    [video, "vp8"],
    [audio, "opus"],
  ]) {
    const observed = await run("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_name",
      "-of",
      "csv=p=0",
      path,
    ]);
    assert(observed === codec, "Missing " + codec + " media fixture");
  }
  console.log("Generated and checked synthetic VP8 and Opus tracks.");
  return [video, audio];
}

async function storeClip(path) {
  const body = readFileSync(path);
  const checksum = createHash("sha256").update(body).digest();
  const { url } = await rpc("liveTest:upload");
  assert(
    new URL(url).origin === "https://" + deployment + ".convex.cloud",
    "Unexpected upload destination.",
  );
  let storageId, metadata;
  try {
    const response = await fetch(url, {
      method: "POST",
      body,
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: { "Content-Type": "video/mp4; test=" + id },
    }).catch(() => {
      throw new Error("Clip upload failed");
    });
    assert(response.ok, "Clip upload failed with status " + response.status);
    storageId = (await response.json()).storageId;
    assert(storageId, "No clip ID returned.");
  } finally {
    const args = { runId: id, storageId };
    metadata = await rpc("liveTest:removeClip", args);
    assert(
      (await rpc("liveTest:removeClip", args)) === null,
      "Clip still present.",
    );
  }
  assert(
    metadata?.size === body.length &&
      [checksum.toString("hex"), checksum.toString("base64")].includes(
        metadata.sha256,
      ),
    "Stored recording size or checksum mismatch.",
  );
  console.log("Verified Convex storage checksum and deletion.", {
    bytes: body.length,
  });
}

async function receive(roomName, identity, dir) {
  const { url, token } = await rpc("tokens:mint", {
    identity: "test-receiver",
    ttlSeconds: 90,
    videoGrant: {
      room: roomName,
      roomJoin: true,
      canSubscribe: true,
      canPublish: false,
      canPublishData: false,
    },
  });
  const receiver = promisify(execFile)(
    "uv",
    [
      "run",
      "--quiet",
      "--no-project",
      "--no-cache",
      "--python",
      "3.12",
      "scripts/record-received.py",
      "--convex-storage",
    ],
    {
      cwd: root,
      timeout: 55000,
      env: {
        ...process.env,
        TMPDIR: dir,
        UV_CACHE_DIR: join(dir, "uv"),
        UV_PYTHON_DOWNLOADS: "never",
      },
    },
  );
  receiver.child.stdin.on("error", () => {});
  receiver.child.stdin.end(JSON.stringify({ url, token, identity }) + "\n");
  const result = await receiver.catch((err) => {
    const stage = err.stdout?.match(
      /load SDK|receive media|read input|verify recording and cleanup/,
    )?.[0];
    throw new Error("Test recorder failed during " + (stage ?? "startup"));
  });
  const summary = JSON.parse(result.stdout);
  assert(
    summary.cleaned && summary.motion && summary.nonzeroAudio,
    "Recording validation failed.",
  );
  console.log("Validated a temporary recording.", summary);
  await storeClip(join(dir, "validated.mp4"));
}

async function relay(dir) {
  const roomName = name + "-return";
  const inputs = async () =>
    (await rpc("media:listIngress", { roomName })).items.filter(
      (i) =>
        i.roomName === roomName && i.participantIdentity === "synthetic-relay",
    );
  try {
    const { ingressId, egressId } = await rpc("liveTest:relay", {
      roomName: name,
    });
    console.log("Started track Egress and private RTMPS Ingress.");
    await receive(roomName, "synthetic-relay", dir);
    await until(
      "relay completion",
      async () => {
        const job = await rpc("media:getEgress", { egressId });
        if (
          job &&
          ["EGRESS_ABORTED", "EGRESS_FAILED", "EGRESS_LIMIT_REACHED"].includes(
            job.status,
          )
        )
          throw new Error(job.status);
        return job?.status === "EGRESS_COMPLETE";
      },
      75,
    );
    await until("relay webhooks", async () => {
      const [source, returned] = await Promise.all([
        events(name),
        events(roomName),
      ]);
      return (
        ["egress_started", "egress_ended"].every((type) =>
          source.some((e) => e.event === type && e.egressId === egressId),
        ) &&
        ["ingress_started", "ingress_ended"].every((type) =>
          returned.some((e) => e.event === type && e.ingressId === ingressId),
        )
      );
    });
    console.log("Verified Egress completion and all four media webhooks.");
  } finally {
    for (const i of await inputs())
      await rpc("media:deleteIngress", { ingressId: i.id });
    const live = () => rpc("rooms:listLive", { names: [roomName] });
    if ((await live()).some((r) => r.name === roomName))
      await rpc("rooms:deleteRoom", { name: roomName });
    assert(
      !(await inputs()).length && !(await live()).length,
      "Relay cleanup incomplete.",
    );
  }
}

async function capture(storage, dir, tracks) {
  const key = { roomName: name };
  const pending = new Set([
    "EGRESS_STARTING",
    "EGRESS_ACTIVE",
    "EGRESS_ENDING",
  ]);
  let egressId;
  try {
    if (mode === "record") return await relay(dir);
    const job = await rpc("media:startTrackCompositeEgress", {
      ...key,
      ...tracks,
      file: storage.file,
    });
    egressId = job.id;
    const finished = await until(
      "Egress completion",
      async () => {
        const info = await rpc("media:getEgress", { egressId });
        if (!info || pending.has(info.status)) return;
        return info;
      },
      90,
    );
    assert(
      finished.status === "EGRESS_COMPLETE",
      "Recording status " + finished.status,
    );
    await until("recording webhooks", async () => {
      const history = await events(name);
      return ["egress_started", "egress_ended"].every((type) =>
        history.some((e) => e.event === type && e.egressId === egressId),
      );
    });
    console.log("Verified temporary MP4.", await storage.verify(dir));
  } finally {
    // Also handle a lost start response. Never retry a write.
    const { items } = await rpc("media:listEgress", { ...key, active: true });
    for (const item of items) {
      if (item.roomName !== name || (egressId && egressId !== item.id))
        continue;
      if (item.status !== "EGRESS_ENDING")
        await rpc("media:stopEgress", { egressId: item.id });
      await until(
        "Egress cleanup",
        async () =>
          !(await rpc("media:listEgress", { ...key, active: true })).items
            .length,
      );
    }
  }
}

function startPublisher(identity, [video, audio] = []) {
  if (interrupted) throw new Error("Test interrupted");
  const child = spawn(
    "lk",
    parallel && !paced
      ? [
          "perf",
          "load-test",
          ...selected,
          "--room",
          name,
          "--identity-prefix",
          identity,
          "--video-publishers",
          String(cameras),
          "--audio-publishers",
          "12",
          "--subscribers",
          "0",
          "--no-simulcast",
          "--video-resolution",
          "low",
          "--video-codec",
          "vp8",
          "--num-per-second",
          "1",
          "--duration",
          duration + "s",
        ]
      : [
          "room",
          "join",
          ...selected,
          "--identity",
          identity,
          "--publish",
          video,
          "--publish",
          audio,
          "--fps",
          paced ? "8" : "15",
          ...(paced ? ["--auto-subscribe=false"] : []),
          ...(soak || paced ? [] : ["--exit-after-publish"]),
          name,
        ],
    {
      cwd: root,
      env: lkEnv,
      stdio: "ignore",
      timeout: (duration + warmup) * 1000,
    },
  );
  publishers.add(child);
  const done = new Promise((resolve) => {
    child.once("error", () => resolve(false));
    child.once("close", (code) => resolve(code === 0));
  });
  return { identity, child, done };
}

async function stopPublisher({ child, done }) {
  if (child.exitCode === null && !child.signalCode) child.kill();
  await done;
  publishers.delete(child);
}

async function sustainPublishers(group, published) {
  const timer = new globalThis.AbortController();
  const elapsed = await Promise.race([
    ...group.map(({ done }) => done.then(() => false)),
    sleep(duration * 1000, true, { signal: timer.signal }),
  ]);
  timer.abort();
  assert(elapsed && !interrupted, "Publisher exited during the measurement");
  const live = await rpc("participants:listLiveParticipants", {
    roomName: name,
  });
  const stable = published.filter((source) => {
    const current = live.find((p) => p.identity === source.identity);
    return (
      current &&
      current.sid === source.sid &&
      source.tracks.every((t) =>
        current.tracks.some((track) => track.sid === t.sid),
      )
    );
  });
  console.log("Unchanged publishers with both original tracks", stable.length);
  assert(
    stable.length === published.length,
    "A publisher or track changed during the measurement",
  );
  console.log(
    "Verified the same publishers and tracks after",
    duration,
    "seconds.",
  );
  const results = await Promise.all(
    group.map(async ({ child, done }) => {
      const stopped = child.kill("SIGINT");
      return stopped && ((await done) || child.signalCode === "SIGINT");
    }),
  );
  return results.every(Boolean);
}

async function publishGroup(tracks) {
  const group = [];
  try {
    if (paced) {
      for (let i = 0; i < 12; i++) {
        if (i) await sleep(3000);
        group.push(startPublisher(`synthetic-${id}-${i}`, tracks));
      }
    } else group.push(startPublisher("synthetic"));
    let peak = 0;
    const published = await until(
      "concurrent publishers",
      async () => {
        const live = await rpc("participants:listLiveParticipants", {
          roomName: name,
        });
        assert(
          group.every(
            ({ child }) => child.exitCode === null && !child.signalCode,
          ),
          "Load generator exited before all tracks were live",
        );
        const sources = live.filter((p) =>
          paced
            ? group.some((s) => s.identity === p.identity)
            : p.identity.startsWith("synthetic"),
        );
        const count = (prefix) =>
          sources.filter((s) =>
            s.tracks.some((t) => t.mimeType?.toLowerCase().startsWith(prefix)),
          ).length;
        const audio = count("audio/"),
          video = count("video/");
        peak = Math.max(peak, audio + video);
        if (sources.length === 12 && audio === 12 && video === cameras)
          return sources;
      },
      55,
    ).catch(async (error) => {
      console.log("Load generator did not reach target.", {
        peakTracks: peak,
        requested: 12 + cameras,
      });
      // Allow the recording to finish so playback can be evaluated separately.
      if (!paced) await group[0].done;
      throw error;
    });
    const { items } = await rpc("media:listEgress", { active: true });
    assert(
      items.some((item) => item.roomName === name),
      "Missing live Egress",
    );
    console.log("Simultaneous synthetic publishers verified.", {
      publishers: published.length,
      tracks: published.flatMap((p) => p.tracks).length,
      activeEgress: items.length,
    });
    const success = paced
      ? await sustainPublishers(group, published)
      : await group[0].done;
    const history = await until(
      "concurrent publisher webhooks",
      async () => {
        const rows = await events(name);
        if (
          published.every(
            (p) =>
              ["participant_joined", "participant_left"].every((event) =>
                rows.some(
                  (e) => e.event === event && e.participantSid === p.sid,
                ),
              ) &&
              p.tracks.every((t) =>
                rows.some(
                  (e) => e.event === "track_published" && e.trackSid === t.sid,
                ),
              ),
          )
        )
          return rows;
      },
      60,
    );
    console.log("Verified join, publish and leave events for every source.", {
      events: history.length,
      success,
    });
    assert(success, "LiveKit load generator failed");
  } finally {
    await Promise.all(group.map(stopPublisher));
  }
}

async function publish(dir, tracksToPublish, storage) {
  const publisher = startPublisher("synthetic-source", tracksToPublish);
  const { identity, child, done } = publisher;
  try {
    const tracks = await until("published media", async () => {
      assert(
        child.exitCode === null && !child.signalCode,
        "LiveKit publisher exited before tracks were observed.",
      );
      const participants = await rpc("participants:listLiveParticipants", {
        roomName: name,
      });
      const source = participants.find((p) => p.identity === identity);
      const sid = (kind) =>
        source?.tracks.find((t) =>
          t.mimeType?.toLowerCase().startsWith(kind + "/"),
        )?.sid;
      const audioTrackId = sid("audio"),
        videoTrackId = sid("video");
      return audioTrackId && videoTrackId && { audioTrackId, videoTrackId };
    });
    console.log("LiveKit reported both synthetic tracks through Convex.");
    if (storage || mode === "record") await capture(storage, dir, tracks);
    let stopped = false;
    if (soak) {
      const timer = new globalThis.AbortController();
      const elapsed = await Promise.race([
        done.then(() => false),
        sleep(duration * 1000, true, { signal: timer.signal }),
      ]);
      timer.abort();
      if (elapsed && !interrupted) stopped = child.kill("SIGINT");
    }
    const ok = await done;
    const exited = soak ? stopped && (ok || child.signalCode === "SIGINT") : ok;
    if (!exited && (mode === "auto" || soak)) {
      // The room may finish during a publisher disconnect. Still require
      // signed join/track/leave events and a decodable cloud recording.
      console.warn("Publisher exited unsuccessfully.", {
        code: child.exitCode,
        signal: child.signalCode,
      });
    } else assert(exited, "LiveKit publisher failed.");
    await until("publisher webhooks", async () => {
      const history = await events(name);
      return (
        ["participant_joined", "participant_left"].every((type) =>
          history.some(
            (e) => e.event === type && e.participantIdentity === identity,
          ),
        ) &&
        Object.values(tracks).every((sid) =>
          history.some(
            (e) => e.event === "track_published" && e.trackSid === sid,
          ),
        )
      );
    });
    console.log("Verified join, track and leave webhooks in Convex.");
    assert(exited, "Publisher exited unsuccessfully");
  } finally {
    await stopPublisher(publisher);
  }
}

async function withTracks(fn) {
  const dir = mkdtempSync(join(tmpdir(), "convex-livekit-"));
  try {
    await fn(await generateTracks(dir), dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    assert(!existsSync(dir), "Temporary tracks still present.");
  }
}

async function mediaTest(storage) {
  await withTracks(async (tracks, dir) => {
    if (mode === "check") return;
    const room = await rpc("rooms:createRoom", {
      name,
      emptyTimeout: 60,
      departureTimeout: 45,
      maxParticipants: 2,
    });
    const live = () => rpc("rooms:listLive", { names: [name] });
    try {
      await publish(dir, tracks, storage);
    } finally {
      if ((await live()).some((r) => r.sid === room.sid))
        await rpc("rooms:deleteRoom", { name });
      assert(
        !(await live()).some((r) => r.sid === room.sid),
        "Test room still open.",
      );
    }
  });
}
