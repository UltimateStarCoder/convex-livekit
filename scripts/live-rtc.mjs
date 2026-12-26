// Shared by the local runner and a temporary, internal Convex Node action.
// Connections share a UTC deadline so a lost CLI response cannot keep publishers running.
import { setTimeout as wait } from "node:timers/promises";
import {
  Room,
  RoomEvent,
  AudioFrame,
  VideoFrame,
  AudioSource,
  VideoSource,
  LocalAudioTrack,
  LocalVideoTrack,
  TrackPublishOptions,
  TrackSource,
  VideoCodec,
  VideoBufferType,
  SimulateScenarioKind,
  IceTransportType,
  ContinualGatheringPolicy,
} from "@livekit/rtc-node";

// Only for a controlled comparison on a network with unreliable direct routes.
export function connectionOptions(viewer, relay) {
  return {
    autoSubscribe: viewer,
    dynacast: false,
    ...(relay
      ? {
          rtcConfig: {
            iceTransportType: IceTransportType.TRANSPORT_RELAY,
            continualGatheringPolicy:
              ContinualGatheringPolicy.GATHER_CONTINUALLY,
            iceServers: [],
          },
        }
      : {}),
  };
}

export function grant(name, identity, viewer = false) {
  return {
    ttlSeconds: 300,
    identity,
    videoGrant: {
      room: name,
      roomJoin: true,
      canPublish: !viewer,
      canSubscribe: viewer,
      canPublishData: false,
    },
  };
}

export function monitor(room, start) {
  const events = [];
  let closing = false;
  for (const type of [
    RoomEvent.Reconnecting,
    RoomEvent.Reconnected,
    RoomEvent.Disconnected,
    RoomEvent.LocalTrackRepublished,
  ]) {
    room.on(type, () => {
      if (!closing && events.length < 100)
        events.push({ type, ms: Date.now() - start });
    });
  }
  return {
    events,
    close: async () => {
      closing = true;
      await room.disconnect();
    },
  };
}

export async function publishSource(
  { url, token },
  { start, index, steady, fault, delay, relay = false },
) {
  const room = new Room();
  const monitorState = monitor(room, start);
  const end = start + steady + 35000;
  const tracks = [];
  let videoFrames = 0,
    audioFrames = 0,
    injected = false;
  let stage = "connect";
  try {
    await wait(delay);
    if (Date.now() >= start) throw new Error("missed start");
    await room.connect(url, token, connectionOptions(false, relay));
    stage = "publish";
    const audio = new AudioSource(48000, 1, 120);
    const video = new VideoSource(160, 90);
    tracks.push(
      LocalAudioTrack.createAudioTrack("tone", audio),
      LocalVideoTrack.createVideoTrack("pattern", video),
    );
    const p = room.localParticipant;
    await p.publishTrack(
      tracks[0],
      new TrackPublishOptions({
        source: TrackSource.SOURCE_MICROPHONE,
        dtx: false,
        audioEncoding: { maxBitrate: 16000n },
      }),
    );
    await p.publishTrack(
      tracks[1],
      new TrackPublishOptions({
        source: TrackSource.SOURCE_CAMERA,
        simulcast: false,
        videoCodec: VideoCodec.VP8,
        videoEncoding: { maxBitrate: 48000n, maxFramerate: 8 },
      }),
    );
    const ready = Date.now() - start;
    stage = "media";
    const frame = AudioFrame.create(48000, 1, 960);
    for (let i = 0; i < frame.data.length; i++) {
      frame.data[i] = Math.round(
        2000 * Math.sin((2 * Math.PI * (300 + index * 50) * i) / 48000),
      );
    }
    const pixels = new Uint8Array((160 * 90 * 3) / 2).fill(128);
    let nextVideo = 0;
    while (Date.now() < end) {
      if (fault && !injected && Date.now() >= start + steady + 5000) {
        injected = true;
        await room.simulateScenario(
          fault === "full"
            ? SimulateScenarioKind.SIMULATE_FULL_RECONNECT
            : SimulateScenarioKind.SIMULATE_SIGNAL_RECONNECT,
        );
      }
      if (Date.now() >= nextVideo) {
        nextVideo = Date.now() + 125;
        pixels.fill(45 + index * 8, 0, 160 * 90);
        const x = (videoFrames * 4) % 140;
        for (let y = 0; y < 90; y++)
          pixels.fill(205, y * 160 + x, y * 160 + x + 16);
        video.captureFrame(
          new VideoFrame(pixels, 160, 90, VideoBufferType.I420),
        );
        videoFrames++;
      }
      await audio.captureFrame(frame);
      audioFrames++;
    }
    return {
      index,
      ready,
      videoFrames,
      audioFrames,
      injected,
      stage: "done",
      events: monitorState.events,
    };
  } catch {
    // Neither SDK errors nor raw connection options may appear in CLI output.
    return {
      index,
      ready: 0,
      videoFrames,
      audioFrames,
      injected,
      stage,
      events: monitorState.events,
    };
  } finally {
    await Promise.allSettled(tracks.map((track) => track.close(true)));
    await monitorState.close();
  }
}
