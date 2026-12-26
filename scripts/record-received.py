# /// script
# requires-python = ">=3.11,<3.15"
# dependencies = ["livekit==1.4.0"]
# ///
"""Receive the synthetic publisher in live-tests.mjs. Pass credentials on stdin.

Run locally without a room:
uv run --quiet --no-project --no-cache scripts/record-received.py --self-test
"""

import asyncio
import json
from operator import itemgetter
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
from types import SimpleNamespace

SECONDS, FPS, RATE = 4, 15, 48_000
WIDTH, HEIGHT = 640, 360
FRAME_BYTES = WIDTH * HEIGHT * 3 // 2  # I420
SAMPLES = SECONDS * RATE


async def collect_audio(stream):
    data = bytearray()
    async for event in stream:
        data.extend(bytes(event.frame.data))
        if len(data) >= SAMPLES * 2:
            return data[:SAMPLES * 2]
    raise RuntimeError("incomplete audio")


def resize(frame):
    """Scale each I420 plane independently before buffering, even mid-stream."""
    width, height = frame.width, frame.height
    if not (0 < width <= 1920 and 0 < height <= 1080) or width % 2 or height % 2:
        raise ValueError("unsupported source resolution")
    data = frame.data
    if len(data) != width * height * 3 // 2:
        raise ValueError("invalid I420 frame")
    if (width, height) == (WIDTH, HEIGHT):
        return bytes(data)

    result = bytearray()
    offset = 0
    for divisor in (1, 2, 2):
        w, h = width // divisor, height // divisor
        out_w, out_h = WIDTH // divisor, HEIGHT // divisor
        # Use a strided slice for common 2x and 3x relay resolutions.
        step, remainder = divmod(w, out_w)
        if remainder:
            pick = itemgetter(*(x * w // out_w for x in range(out_w)))
        for y in range(out_h):
            start = offset + (y * h // out_h) * w
            row = data[start:start + w]
            result.extend(bytes(pick(row)) if remainder else bytes(row[::step]))
        offset += w * h
    return bytes(result)


async def collect_video(stream):
    # Sample four seconds of incoming presentation times at the output rate.
    # Higher frame rates skip slots, lower rates repeat the preceding image.
    data = bytearray()
    start = None
    previous = None
    async for event in stream:
        if start is None:
            start = event.timestamp_us
            wall_start = asyncio.get_running_loop().time()
        elapsed = (event.timestamp_us - start) / 1_000_000
        if elapsed <= 0:
            elapsed = asyncio.get_running_loop().time() - wall_start
        slot = min(round(elapsed * FPS), SECONDS * FPS)
        if slot < len(data) // FRAME_BYTES:
            continue
        while previous is not None and len(data) < slot * FRAME_BYTES:
            data.extend(previous)
        if slot == SECONDS * FPS:
            return data
        previous = resize(event.frame)
        data.extend(previous)
    raise RuntimeError("incomplete video")


async def receive(rtc, credentials):
    identity = credentials["identity"]
    if not identity:
        raise ValueError("missing source identity")
    room = rtc.Room()
    tracks = {}
    ready = asyncio.Event()
    audio, video = rtc.TrackKind.KIND_AUDIO, rtc.TrackKind.KIND_VIDEO

    @room.on("track_published")
    def subscribe(publication, participant):
        if participant.identity == identity and publication.kind in (audio, video):
            publication.set_subscribed(True)

    @room.on("track_subscribed")
    def subscribed(track, publication, participant):
        if participant.identity == identity:
            tracks[publication.kind] = track
            if audio in tracks and video in tracks:
                ready.set()

    streams = []
    try:
        async with asyncio.timeout(24):
            await room.connect(
                credentials["url"], credentials["token"],
                rtc.RoomOptions(auto_subscribe=False, connect_timeout=10),
            )
            source = room.remote_participants.get(identity)
            if source:
                for publication in source.track_publications.values():
                    subscribe(publication, source)
            await ready.wait()
            streams.append(rtc.VideoStream(
                tracks[video], format=rtc.VideoBufferType.I420, capacity=8,
            ))
            streams.append(rtc.AudioStream(
                tracks[audio], sample_rate=RATE, num_channels=1, capacity=64,
            ))
            return await asyncio.gather(collect_video(streams[0]), collect_audio(streams[1]))
    finally:
        try:
            async with asyncio.timeout(2):
                await asyncio.gather(*(stream.aclose() for stream in streams))
        finally:
            async with asyncio.timeout(3):
                await room.disconnect()


def run(*args, timeout=4):
    return subprocess.run(
        args, check=True, timeout=timeout, stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    ).stdout


def verify(video, audio, pass_to_harness=False):
    # Compare the first and last luma planes. A static frame or silence fails.
    plane = WIDTH * HEIGHT
    first = video[:plane:64]
    last = video[-FRAME_BYTES: -FRAME_BYTES + plane:64]
    motion = sum(abs(a - b) > 12 for a, b in zip(first, last)) > 30
    nonzero = any(abs(sample) > 64 for sample in memoryview(audio).cast("h"))
    if not motion or not nonzero:
        raise RuntimeError("no moving image or audible signal")

    directory = tempfile.TemporaryDirectory(prefix="livekit-received-")
    root = Path(directory.name)
    try:
        with directory:
            raw, pcm, movie = root / "video.yuv", root / "audio.pcm", root / "clip.mp4"
            raw.write_bytes(video)
            pcm.write_bytes(audio)
            run(
                "ffmpeg", "-nostdin", "-v", "error",
                "-f", "rawvideo", "-pixel_format", "yuv420p",
                "-video_size", f"{WIDTH}x{HEIGHT}", "-framerate", str(FPS), "-i", raw,
                "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", pcm,
                "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", movie,
            )
            probe = json.loads(run(
                "ffprobe", "-v", "error", "-count_frames", "-show_entries",
                "stream=codec_type,nb_read_frames,duration", "-of", "json", movie,
                timeout=2,
            ))
            streams = {s["codec_type"]: s for s in probe["streams"]}
            duration = min(float(streams[k]["duration"]) for k in ("audio", "video"))
            frames = int(streams["video"]["nb_read_frames"])
            if frames != SECONDS * FPS or int(streams["audio"]["nb_read_frames"]) < 1 or duration < 3:
                raise RuntimeError("incomplete recording")
            if pass_to_harness:
                # The caller owns a private temporary directory. Never write
                # a recording to the repository or send one to standard output.
                os.link(movie, root.parent / "validated.mp4")
    finally:
        if root.exists():
            raise RuntimeError("temporary recording cleanup failed")
    return dict(videoFrames=frames, audioSamples=SAMPLES, durationSeconds=duration,
                motion=motion, nonzeroAudio=nonzero, cleaned=True)


async def offline(rtc):
    async def video():
        for i in range(SECONDS * 30 + 1):
            w, h = (1280, 720) if i < 60 else (1920, 1080)
            row = bytes([220]) * (i * 8) + bytes([32]) * (w - i * 8)
            pixels = row * h + bytes([128]) * (w * h // 2)
            frame = rtc.VideoFrame(w, h, rtc.VideoBufferType.I420, pixels)
            yield SimpleNamespace(frame=frame, timestamp_us=round(i * 1_000_000 / 30))

    async def audio():
        pcm = run("ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                  f"sine=frequency=440:sample_rate={RATE}", "-t", str(SECONDS),
                  "-f", "s16le", "pipe:1")
        yield SimpleNamespace(frame=rtc.AudioFrame(pcm, RATE, 1, SAMPLES))

    return await asyncio.gather(collect_video(video()), collect_audio(audio()))


def interrupt(*_):
    raise TimeoutError()


if __name__ == "__main__":
    # Native WebRTC diagnostics may include the endpoint. Keep only our summary.
    report = os.fdopen(os.dup(sys.stdout.fileno()), "w")
    with open(os.devnull, "w") as sink:
        os.dup2(sink.fileno(), 1)
        os.dup2(sink.fileno(), 2)
    signal.signal(signal.SIGALRM, interrupt)
    signal.signal(signal.SIGTERM, interrupt)
    signal.alarm(37)
    stage = "load SDK"
    try:
        from livekit import rtc

        if sys.argv[1:] == ["--self-test"]:
            stage = "offline source"
            media = asyncio.run(offline(rtc))
        else:
            stage = "read input"
            credentials = json.loads(sys.stdin.readline())
            stage = "receive media"
            media = asyncio.run(receive(rtc, credentials))
        stage = "verify recording and cleanup"
        result = verify(*media, pass_to_harness=sys.argv[1:] == ["--convex-storage"])
    except (Exception, KeyboardInterrupt):
        print(json.dumps({"error": stage}), file=report, flush=True)
        sys.exit(1)
    finally:
        signal.alarm(0)
    print(json.dumps(result), file=report, flush=True)
