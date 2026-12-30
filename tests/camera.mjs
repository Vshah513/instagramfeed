import ffmpeg from "ffmpeg-static";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

/** The formats digital cameras and camcorders have used over the years. */
export const CAMERAS = {
  avi: ["-c:v", "mjpeg", "-pix_fmt", "yuvj422p", "-c:a", "pcm_u8", "-ar", "11025", "-f", "avi"],
  oldmov: ["-c:v", "mjpeg", "-pix_fmt", "yuvj420p", "-c:a", "pcm_s16le", "-f", "mov"],
  pcmmov: ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16be", "-f", "mov"],
  avchd: ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-flags", "+ilme+ildct", "-c:a", "ac3", "-f", "mpegts"],
  mpg: ["-c:v", "mpeg2video", "-c:a", "mp2", "-ar", "44100", "-aspect", "16:9", "-f", "mpeg"],
  tenbit: ["-c:v", "libx264", "-pix_fmt", "yuv422p10le", "-c:a", "aac", "-f", "matroska"],
  silent: ["-c:v", "mpeg4", "-an", "-f", "avi"],
};
export async function camera(kind) {
  const dir = await mkdtemp(path.join(tmpdir(), "camera-")), out = path.join(dir, "clip");
  try {
    await promisify(execFile)(ffmpeg, ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=25:duration=1", "-f", "lavfi", "-i", "sine=duration=1", ...CAMERAS[kind], out]);
    return await readFile(out);
  } finally { await rm(dir, { recursive: true, force: true }); }
}
