import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { expect, it } from "vitest";
import { convert } from "@/lib/convert";
import { withoutDetails } from "@/lib/media";
import { fileSize, photoKey, readFile, writeFile } from "@/lib/storage";
import { CAMERAS, camera } from "../camera.mjs";

process.env.PROOF_DATA_DIR = mkdtempSync(path.join(tmpdir(), "proof-convert-"));
const read = async (key: string) => Buffer.from(await new Response(await readFile(key)).arrayBuffer());

it.concurrent.each(Object.keys(CAMERAS) as (keyof typeof CAMERAS)[])("makes a playable MP4 out of a camera's %s", async (kind) => {
  const id = `video-${kind}`, original = await camera(kind);
  // The phone has to notice it can't use this one as it is.
  await expect(withoutDetails(new Blob([new Uint8Array(original)]))).rejects.toThrow();
  await writeFile(photoKey(id, "source"), original);
  const made = await convert(id);
  // The widescreen MPEG has stretched pixels, so it comes out wider.
  expect(made).toMatchObject(kind === "mpg" ? { width: 426, height: 240 } : { width: 320, height: 240 });
  expect(made.seconds).toBeGreaterThan(0.8);
  const video = await read(photoKey(id, "video"));
  expect(video.includes("avc1")).toBe(true);
  expect(video.includes("mp4a")).toBe(kind !== "silent");
  expect(video.indexOf("moov")).toBeLessThan(video.indexOf("mdat"));
  expect((await withoutDetails(new Blob([new Uint8Array(video)]))).size).toBe(video.length);
  expect(await sharp(await read(photoKey(id, "full"))).metadata()).toMatchObject({ format: "jpeg", width: made.width });
}, 30_000);
it("says so when there's no video in the file", async () => {
  await writeFile(photoKey("video-bad", "source"), Buffer.from("not a video"));
  await expect(convert("video-bad")).rejects.toThrow(/No picture/);
  expect(await fileSize(photoKey("video-bad", "video"))).toBeNull();
});
