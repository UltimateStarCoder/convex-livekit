import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { env } from "node:process";
import { promisify } from "node:util";

const run = promisify(execFile);
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Never include command arguments, provider messages or file paths in errors.
async function jsonCommand(program, args, label) {
  try {
    const { stdout } = await run(program, args, { timeout: 30_000 });
    return stdout.trim() ? JSON.parse(stdout) : {};
  } catch {
    throw new Error(`${label} failed`);
  }
}

export async function prepareStorage(runId) {
  if (typeof runId !== "string" || !uuid.test(runId))
    throw new Error("Expected a random UUID for the recording test");
  const { LIVE_TEST_BUCKET: bucket, LIVE_TEST_REGION: region } = env;
  if (
    !bucket ||
    !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) ||
    !region ||
    !/^[a-z]+(?:-[a-z0-9]+)+-\d+$/.test(region)
  ) {
    throw new Error("Set valid LIVE_TEST_BUCKET and LIVE_TEST_REGION values");
  }
  const prefix = `convex-livekit-tests/${runId}/`;
  const filepath = `${prefix}recording.mp4`;
  const s3 = (method, ...args) =>
    jsonCommand(
      "aws",
      [
        "s3api",
        method,
        "--bucket",
        bucket,
        "--region",
        region,
        "--output",
        "json",
        "--no-cli-pager",
        ...args,
      ],
      `S3 ${method}`,
    );

  async function keys() {
    // AWS CLI paginates automatically. Check every key before deleting any.
    const result = await s3("list-objects-v2", "--prefix", prefix);
    const items = result?.Contents ?? [];
    if (
      !result ||
      result.IsTruncated ||
      !Array.isArray(items) ||
      items.some(
        (item) => typeof item?.Key !== "string" || !item.Key.startsWith(prefix),
      )
    ) {
      throw new Error("Unexpected S3 listing for the recording test");
    }
    return items.map((item) => item.Key);
  }

  const block = (await s3("get-public-access-block"))
    ?.PublicAccessBlockConfiguration;
  const controls = [
    "BlockPublicAcls",
    "IgnorePublicAcls",
    "BlockPublicPolicy",
    "RestrictPublicBuckets",
  ];
  if (!controls.every((name) => block?.[name] === true))
    throw new Error("Enable all four S3 Block Public Access settings");
  // Suspended buckets can retain old versions and delete markers.
  const versioning = await s3("get-bucket-versioning");
  if (!versioning || Object.keys(versioning).length)
    throw new Error("Use a bucket that has never had versioning enabled");
  if ((await keys()).length)
    throw new Error("Recording test prefix already contains objects");

  async function verify(dir) {
    const temp = await mkdtemp(resolve(dir, "egress-")).catch(() => {
      throw new Error("Could not create a private recording directory");
    });
    try {
      const path = join(temp, "recording.mp4");
      await s3("get-object", "--key", filepath, path);
      const probe = await jsonCommand(
        "ffprobe",
        [
          "-v",
          "error",
          "-protocol_whitelist",
          "file",
          "-f",
          "mov",
          "-show_entries",
          "stream=codec_type:format=duration",
          "-of",
          "json",
          path,
        ],
        "Recording inspection",
      );
      const durationSeconds = Number(probe?.format?.duration);
      const types = new Set(probe?.streams?.map((stream) => stream.codec_type));
      if (
        !types.has("audio") ||
        !types.has("video") ||
        !Number.isFinite(durationSeconds) ||
        durationSeconds <= 0
      )
        throw new Error(
          "Expected a positive-duration recording with audio and video",
        );
      return { durationSeconds, audio: true, video: true };
    } finally {
      await rm(temp, { recursive: true, force: true }).catch(() => {
        throw new Error("Could not remove the local recording");
      });
    }
  }

  async function cleanup() {
    // Attempt all sidecars even if one deletion fails. Re-list to verify.
    for (const key of await keys()) {
      await s3("delete-object", "--key", key).catch(() => {});
    }
    if ((await keys()).length)
      throw new Error("Recording test objects remain in S3");
  }

  return {
    file: { filepath, fileType: "MP4", s3: { bucket, region } },
    verify,
    cleanup,
  };
}
