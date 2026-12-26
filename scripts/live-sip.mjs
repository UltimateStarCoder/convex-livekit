import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import console from "node:console";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

// The only permitted destination is this project's own SIP server.
// Use synthetic extensions on separate rooms, without any PSTN provider.
export async function loopback({
  rpc,
  name,
  project,
  lkEnv,
  events,
  until,
  audio,
}) {
  const address = project.slice(2) + ".sip.livekit.cloud";
  const from = "+12025550101",
    to = "+12025550100";
  const inbound = name + "-in",
    outbound = name + "-out";
  const authUsername = randomBytes(12).toString("hex");
  const authPassword = randomBytes(24).toString("hex");
  const selected = ["--project", project];
  const media = { encryption: "SIP_MEDIA_ENCRYPT_REQUIRE" };
  // Pass the short-lived shared credentials through stdin, never argv.
  async function trunk(direction, fields) {
    const command = promisify(execFile)(
      "lk",
      ["sip", direction, "create", ...selected, "--json", "-"],
      { env: lkEnv, timeout: 25000 },
    );
    command.child.stdin.on("error", () => {});
    command.child.stdin.end(
      JSON.stringify({
        trunk: { name, authUsername, authPassword, media, ...fields },
      }),
    );
    await command.catch(() => {
      throw new Error("Failed to create " + direction + " loopback trunk");
    });
  }
  async function fixtures() {
    const [sources, destinations, rules, rooms] = await Promise.all([
      rpc("sip:listSipInboundTrunks"),
      rpc("sip:listSipOutboundTrunks"),
      rpc("sip:listSipDispatchRules"),
      rpc("rooms:listLive", { names: [inbound, outbound] }),
    ]);
    return {
      trunks: [...sources, ...destinations].filter((x) => x.name === name),
      rules: rules.filter((x) => x.name === name),
      rooms: rooms.filter((x) => [inbound, outbound].includes(x.name)),
    };
  }
  const subscribers = [];
  try {
    await trunk("inbound", {
      numbers: [to],
      allowedNumbers: [from],
      maxCallDuration: "30s",
    });
    await trunk("outbound", {
      numbers: [from],
      address,
      transport: "SIP_TRANSPORT_TLS",
    });
    const { trunks } = await fixtures();
    const input = trunks.find((t) => t.numbers.includes(to));
    const output = trunks.find((t) => t.numbers.includes(from));
    assert(
      input && output && trunks.length === 2,
      "Expected two loopback trunks.",
    );
    await rpc("sip:createSipDispatchRule", {
      name,
      trunkIds: [input.sipTrunkId],
      hidePhoneNumber: true,
      rule: { type: "direct", roomName: inbound },
    });
    for (const room of [inbound, outbound]) {
      await rpc("rooms:createRoom", {
        name: room,
        emptyTimeout: 60,
        departureTimeout: 30,
        maxParticipants: 4,
      });
      const sub = spawn(
        "lk",
        [
          "room",
          "join",
          ...selected,
          "--identity",
          "observer",
          "--auto-subscribe",
          "--publish",
          audio,
          room,
        ],
        { env: lkEnv, stdio: "ignore", timeout: 85000 },
      );
      subscribers.push(sub);
    }
    const participants = (roomName) =>
      rpc("participants:listLiveParticipants", { roomName });
    const checkBoth = async (test) =>
      (
        await Promise.all(
          [inbound, outbound].map(async (roomName) =>
            test(await participants(roomName)),
          ),
        )
      ).every(Boolean);
    await until("observer join", () =>
      checkBoth(
        (ps) =>
          ps.length === 1 &&
          ps[0].identity === "observer" &&
          ps[0].tracks.length > 0,
      ),
    );
    await sleep(3000);
    const call = await rpc("sip:createSipParticipant", {
      roomName: outbound,
      participantIdentity: "loopback",
      sipTrunkId: output.sipTrunkId,
      sipCallTo: to,
      sipNumber: from,
      waitUntilAnswered: true,
      hidePhoneNumber: true,
      ringingTimeoutSeconds: 12,
      maxCallDurationSeconds: 25,
      media,
    });
    assert(call.sipCallId, "No call ID returned.");
    console.log("Private SIP call answered.");
    const sipLegs = await until(
      "SIP participants with audio",
      async () => {
        const legs = await Promise.all(
          [inbound, outbound].map(async (roomName) => {
            const [members, history] = await Promise.all([
              rpc("participants:list", { roomName }),
              events(roomName),
            ]);
            const sip = members.find((p) => p.kind === "SIP" || p.kind === 3);
            if (
              sip &&
              history.some(
                (e) =>
                  e.event === "track_published" && e.participantSid === sip.sid,
              )
            )
              return sip.sid;
          }),
        );
        return legs.every(Boolean) && legs;
      },
      18,
    );
    console.log("Verified both SIP participants and published audio tracks.");
    await until(
      "SIP hangup webhooks",
      async () => {
        const logs = await Promise.all([events(inbound), events(outbound)]);
        return logs.every((history, leg) =>
          ["participant_joined", "participant_left"].every((type) =>
            history.some(
              (e) => e.event === type && e.participantSid === sipLegs[leg],
            ),
          ),
        );
      },
      45,
    );
    console.log("Verified SIP hangup events for both rooms.");
  } finally {
    for (const sub of subscribers) if (sub.exitCode === null) sub.kill();
    const { trunks, rules, rooms } = await fixtures();
    await Promise.allSettled([
      ...rooms.map(({ name }) => rpc("rooms:deleteRoom", { name })),
      ...rules.map(({ sipDispatchRuleId }) =>
        rpc("sip:deleteSipDispatchRule", { sipDispatchRuleId }),
      ),
    ]);
    await Promise.allSettled(
      trunks.map(({ sipTrunkId }) => rpc("sip:deleteSipTrunk", { sipTrunkId })),
    );
    assert(
      Object.values(await fixtures()).every((xs) => !xs.length),
      "Check fixture cleanup for " + name,
    );
    console.log(
      "Verified removal of both rooms, routing and temporary SIP trunks.",
    );
  }
}
