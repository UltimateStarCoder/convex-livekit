import {
  CreateIngressRequest,
  DeleteIngressRequest,
  EgressInfo,
  EgressStatus,
  EncodedFileType,
  IngressInfo,
  IngressInput,
  IngressState_Status,
  ListEgressRequest,
  ListIngressRequest,
  ParticipantEgressRequest,
  RoomCompositeEgressRequest,
  StopEgressRequest,
  TrackCompositeEgressRequest,
  TrackEgressRequest,
  UpdateIngressRequest,
  UpdateLayoutRequest,
  UpdateStreamRequest,
  WebEgressRequest,
  WebhookEvent,
} from "@livekit/protocol";
import { jwtVerify } from "jose";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api.js";
import { normalizeEvent } from "./events.js";
import { initConvexTest, testEnv } from "./setup.test.js";

const roomName = "studio";
const egressId = "EG_recording";
const ingressId = "IN_camera";
const participantIdentity = "camera";
const streamUrls = ["rtmps://example.invalid/live/private"];
const egressInfo = new EgressInfo({
  egressId,
  roomName,
  status: EgressStatus.EGRESS_ACTIVE,
  startedAt: 1700000000123456789n,
  updatedAt: 1700000000789123456n,
  streamResults: [{ url: streamUrls[0] }],
  error: "private response",
});
const ingressInfo = new IngressInfo({
  ingressId,
  roomName,
  participantIdentity,
  inputType: IngressInput.WHIP_INPUT,
  streamKey: "private-key",
  url: "https://example.invalid/whip",
  state: { status: IngressState_Status.ENDPOINT_PUBLISHING, roomId: "RM_1" },
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function mockMedia(service: "Egress" | "Ingress") {
  const calls = new Map<string, string>();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const method = url.split("/").at(-1)!;
    expect(url).toBe(
      `https://test.livekit.invalid/twirp/livekit.${service}/${method}`,
    );
    const token = new Headers(init.headers)
      .get("Authorization")!
      .slice("Bearer ".length);
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode(testEnv.LIVEKIT_API_SECRET),
      {
        issuer: testEnv.LIVEKIT_API_KEY,
        algorithms: ["HS256"],
      },
    );
    expect(payload.video).toEqual(
      service === "Egress" ? { roomRecord: true } : { ingressAdmin: true },
    );
    calls.set(method, String(init.body));
    const info =
      service === "Egress" ? egressInfo.toJson() : ingressInfo.toJson();
    return Response.json(
      method.startsWith("List")
        ? { items: [info], nextPageToken: { token: "next" } }
        : info,
    );
  });
  return (method: string) => calls.get(method)!;
}

test("records to S3 and manages RTMP streams with the LiveKit Egress API", async () => {
  const t = initConvexTest();
  vi.stubEnv("LIVEKIT_S3_ACCESS_KEY", "access");
  vi.stubEnv("LIVEKIT_S3_SECRET", "private-key");
  const body = mockMedia("Egress");
  const file = {
    filepath: "recordings/studio.mp4",
    s3: { bucket: "recordings", region: "us-east-1" },
  };
  const result = await t.action(api.media.startRoomCompositeEgress, {
    roomName,
    file,
    streamUrls,
    layout: "grid",
  });
  expect(result).toEqual({
    kind: "egress",
    id: egressId,
    status: "EGRESS_ACTIVE",
    roomName,
    startedAt: 1700000000123,
    updatedAt: 1700000000789,
  });
  const request = RoomCompositeEgressRequest.fromJsonString(
    body("StartRoomCompositeEgress"),
  );
  expect(request.fileOutputs[0]).toMatchObject({
    filepath: file.filepath,
    output: {
      case: "s3",
      value: { ...file.s3, accessKey: "access", secret: "private-key" },
    },
  });
  expect(request.streamOutputs[0].urls).toEqual(streamUrls);
  await t.action(api.media.startParticipantEgress, {
    roomName,
    identity: "alex",
    streamUrls,
  });
  expect(
    ParticipantEgressRequest.fromJsonString(body("StartParticipantEgress")),
  ).toMatchObject({
    identity: "alex",
    streamOutputs: [{ urls: streamUrls }],
    fileOutputs: [],
  });
  await t.action(api.media.updateEgressLayout, { egressId, layout: "speaker" });
  expect(UpdateLayoutRequest.fromJsonString(body("UpdateLayout")).layout).toBe(
    "speaker",
  );
  await t.action(api.media.updateEgressStream, {
    egressId,
    removeOutputUrls: streamUrls,
  });
  expect(
    UpdateStreamRequest.fromJsonString(body("UpdateStream")).removeOutputUrls,
  ).toEqual(streamUrls);
  expect(
    await t.action(api.media.listEgress, {
      roomName,
      active: true,
      pageToken: "cursor",
    }),
  ).toEqual({ items: [result], nextPageToken: "next" });
  expect(ListEgressRequest.fromJsonString(body("ListEgress"))).toMatchObject({
    roomName,
    active: true,
    pageToken: { token: "cursor" },
  });
  expect(await t.action(api.media.getEgress, { egressId })).toEqual(result);
  expect(ListEgressRequest.fromJsonString(body("ListEgress")).egressId).toBe(
    egressId,
  );
  await t.action(api.media.stopEgress, { egressId });
  expect(StopEgressRequest.fromJsonString(body("StopEgress")).egressId).toBe(
    egressId,
  );
});

test("serializes composite, direct track and web outputs with LiveKit request types", async () => {
  const t = initConvexTest();
  const body = mockMedia("Egress");
  const tracks = {
    roomName,
    audioTrackId: "TR_mic",
    videoTrackId: "TR_camera",
  };
  const file = { filepath: "studio.mp4", fileType: "MP4" as const };
  await t.action(api.media.startTrackCompositeEgress, {
    ...tracks,
    file,
    streamUrls,
  });
  expect(
    TrackCompositeEgressRequest.fromJsonString(
      body("StartTrackCompositeEgress"),
    ),
  ).toMatchObject({
    ...tracks,
    fileOutputs: [{ filepath: file.filepath, fileType: EncodedFileType.MP4 }],
    streamOutputs: [{ urls: streamUrls }],
  });

  const direct = {
    filepath: "mic.ogg",
    s3: { bucket: "recordings", region: "us-east-1" },
  };
  await t.action(api.media.startTrackEgress, {
    roomName,
    trackId: tracks.audioTrackId,
    file: direct,
  });
  expect(
    TrackEgressRequest.fromJsonString(body("StartTrackEgress")),
  ).toMatchObject({
    roomName,
    trackId: tracks.audioTrackId,
    output: {
      case: "file",
      value: {
        filepath: direct.filepath,
        output: { case: "s3", value: direct.s3 },
      },
    },
  });

  const page = {
    url: "https://studio.example.invalid/stage",
    awaitStartSignal: true,
  };
  await t.action(api.media.startWebEgress, { ...page, streamUrls });
  expect(WebEgressRequest.fromJsonString(body("StartWebEgress"))).toMatchObject(
    {
      ...page,
      streamOutputs: [{ urls: streamUrls }],
    },
  );
});

test("only push creation discloses encoder credentials", async () => {
  const t = initConvexTest();
  const body = mockMedia("Ingress");
  const args = { roomName, participantIdentity };
  const summary = {
    kind: "ingress",
    id: ingressId,
    status: "ENDPOINT_PUBLISHING",
    roomSid: "RM_1",
    ...args,
  };
  expect(
    await t.action(api.media.createIngress, {
      ...args,
      inputType: "WHIP_INPUT",
    }),
  ).toEqual({
    ...summary,
    url: ingressInfo.url,
    streamKey: ingressInfo.streamKey,
  });
  expect(
    CreateIngressRequest.fromJsonString(body("CreateIngress")),
  ).toMatchObject({ ...args, inputType: IngressInput.WHIP_INPUT });
  const url = "https://example.invalid/private";
  expect(
    await t.action(api.media.createIngress, {
      ...args,
      inputType: "URL_INPUT",
      url,
    }),
  ).toEqual(summary);
  expect(CreateIngressRequest.fromJsonString(body("CreateIngress")).url).toBe(
    url,
  );
  expect(
    await t.action(api.media.updateIngress, { ingressId, enabled: false }),
  ).toEqual(summary);
  expect(
    UpdateIngressRequest.fromJsonString(body("UpdateIngress")),
  ).toMatchObject({ ingressId, enabled: false });
  expect(
    await t.action(api.media.listIngress, { roomName, pageToken: "cursor" }),
  ).toEqual({ items: [summary], nextPageToken: "next" });
  expect(ListIngressRequest.fromJsonString(body("ListIngress"))).toMatchObject({
    roomName,
    pageToken: { token: "cursor" },
  });
  expect(await t.action(api.media.getIngress, { ingressId })).toEqual(summary);
  expect(ListIngressRequest.fromJsonString(body("ListIngress")).ingressId).toBe(
    ingressId,
  );
  expect(await t.action(api.media.deleteIngress, { ingressId })).toEqual(
    summary,
  );
  expect(
    DeleteIngressRequest.fromJsonString(body("DeleteIngress")).ingressId,
  ).toBe(ingressId);
});

test("rejects invalid media inputs before issuing requests", async () => {
  const t = initConvexTest();
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await expect(
    t.action(api.media.startRoomCompositeEgress, { roomName }),
  ).rejects.toThrow(/file or streamUrls/);
  await expect(
    t.action(api.media.createIngress, {
      inputType: "URL_INPUT",
      roomName,
      participantIdentity,
    }),
  ).rejects.toThrow(/source URL/);
  await expect(
    t.action(api.media.updateEgressStream, { egressId }),
  ).rejects.toThrow(/destinations/);
  await expect(
    t.action(api.media.startTrackCompositeEgress, { roomName, streamUrls }),
  ).rejects.toThrow(/track ID/);
  await expect(
    t.action(api.media.startWebEgress, { url: "file:///private", streamUrls }),
  ).rejects.toThrow(/HTTPS/);
  expect(fetch).not.toHaveBeenCalled();
});

test("webhooks keep only active media and ignore late starts and updates", async () => {
  const t = initConvexTest();
  let sequence = 0;
  async function deliver(event: string, second: number) {
    const raw = new WebhookEvent({
      event,
      id: `event-${++sequence}`,
      createdAt: BigInt(1700000000 + second),
      ...(event.startsWith("egress") ? { egressInfo } : { ingressInfo }),
    });
    const payload = normalizeEvent(raw.toJson())!;
    expect(JSON.stringify(payload)).not.toContain("private");
    await t.mutation(internal.events.handleEvent, { payload });
  }
  await deliver("egress_started", 1);
  await deliver("ingress_started", 2);
  await deliver("egress_updated", 3);
  await deliver("egress_updated", 1);
  expect(
    await t.query(api.media.listMediaSessions, { roomName }),
  ).toMatchObject([
    { id: egressId, lastEventAt: 1700000003000 },
    { id: ingressId },
  ]);
  expect(
    await t.query(api.media.listMediaSessions, { roomName: "other" }),
  ).toEqual([]);
  await deliver("egress_ended", 4);
  await deliver("ingress_ended", 4);
  await deliver("egress_updated", 5);
  await deliver("ingress_started", 3);
  expect(await t.query(api.media.listMediaSessions, {})).toEqual([]);
  await deliver("ingress_started", 6);
  await deliver("ingress_ended", 4);
  expect(
    await t.query(api.media.getMediaSession, {
      kind: "ingress",
      id: ingressId,
    }),
  ).toMatchObject({ lastEventAt: 1700000006000 });
});

test("a reused ingress can restart in the same webhook second without reviving old broadcasts", async () => {
  const t = initConvexTest();
  const key = { kind: "ingress", id: ingressId } as const;
  let sequence = 0;
  async function deliver(event: string, startMs: number) {
    const raw = new WebhookEvent({
      id: `restart-${++sequence}`,
      event,
      createdAt: 1700000000n,
      ingressInfo: {
        ingressId,
        roomName,
        participantIdentity,
        state: { startedAt: BigInt(startMs) * 1_000_000n },
      },
    });
    await t.mutation(internal.events.handleEvent, {
      payload: normalizeEvent(raw.toJson())!,
    });
  }

  const first = 1700000000100;
  const second = 1700000000500;
  await deliver("ingress_started", first);
  await deliver("ingress_ended", first);
  await deliver("ingress_started", second);
  await deliver("ingress_ended", first);
  expect(await t.query(api.media.getMediaSession, key)).toMatchObject({
    startedAt: second,
  });

  await deliver("ingress_ended", second);
  await deliver("ingress_ended", first);
  await deliver("ingress_started", second);
  expect(await t.query(api.media.getMediaSession, key)).toBeNull();
});

test("participant egress projects the nested identity without output credentials", async () => {
  const t = initConvexTest();
  const raw = new WebhookEvent({
    id: "participant-egress",
    event: "egress_started",
    createdAt: 1700000000n,
    egressInfo: {
      egressId,
      roomName,
      request: {
        case: "participant",
        value: {
          roomName,
          identity: "alex",
          streamOutputs: [{ urls: streamUrls }],
        },
      },
    },
  });
  const payload = normalizeEvent(raw.toJson())!;
  expect(JSON.stringify(payload)).not.toContain("private");
  await t.mutation(internal.events.handleEvent, { payload });
  expect(
    await t.query(api.media.getMediaSession, { kind: "egress", id: egressId }),
  ).toMatchObject({
    participantIdentity: "alex",
  });
});
