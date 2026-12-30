import ffmpeg from "ffmpeg-static";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { photoKey, saveTo, writeFile } from "./storage";

/** The result has to fit next to the original in a server's small scratch space. */
const MOST = 120 * 1024 * 1024;

function run(args: string[]): Promise<{ code: number | null; said: string }> {
  return new Promise((ok, no) => {
    const p = spawn(ffmpeg!, ["-hide_banner", "-nostdin", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let said = "";
    p.stderr.on("data", (d) => { said = (said + d).slice(-20_000); });
    p.on("error", no);
    p.on("close", (code) => ok({ code, said }));
  });
}
const lengthOf = (said: string) => {
  const m = said.match(/Duration: (\d+):(\d+):([\d.]+)/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
};

export type Converted = { width: number; height: number; seconds: number };

/** Turns whatever a camera recorded into an MP4 every phone and browser plays, with its still. Drops all details about where and how it was filmed. */
export async function convert(id: string): Promise<Converted> {
  const dir = await fs.mkdtemp(path.join(tmpdir(), "video-"));
  const from = path.join(dir, "in"), to = path.join(dir, "out.mp4"), still = path.join(dir, "still.png");
  try {
    if (!(await saveTo(photoKey(id, "source"), from))) throw new Error("The original never arrived.");
    // Asked for no output, it describes the file and then complains, so its exit code means nothing here.
    const about = (await run(["-i", from])).said;
    if (!/Stream #.*Video:/.test(about)) throw new Error(`No picture in it.\n${about.slice(-1500)}`);
    const rate = Math.round(Math.min(10_000, (MOST * 8) / 1000 / (lengthOf(about) ?? 180) - 200));
    if (rate < 300) throw new Error("Too long.");
    const made = await run(["-y", "-i", from, "-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1",
      // Camcorders film in half-frames and with stretched pixels. Both look wrong on a phone unless undone.
      "-vf", "yadif=deint=interlaced,scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1,scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p",
      "-fpsmax", "60", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-maxrate", `${rate}k`, "-bufsize", `${rate * 2}k`,
      "-c:a", "aac", "-b:a", "160k", "-ac", "2", "-ar", "48000", "-movflags", "+faststart", to]);
    if (made.code !== 0) throw new Error(`Converting failed.\n${made.said.slice(-1500)}`);
    const seconds = lengthOf((await run(["-i", to])).said);
    if (!seconds) throw new Error("Nothing came out.");
    const shot = await run(["-y", "-ss", String(Math.min(0.1, seconds / 2)), "-i", to, "-frames:v", "1", still]);
    if (shot.code !== 0) throw new Error(`No still.\n${shot.said.slice(-1500)}`);
    const { width, height } = await sharp(still).metadata();
    const [full, thumb, video] = await Promise.all([
      sharp(still).jpeg({ quality: 88 }).toBuffer(),
      sharp(still).resize(640, 640, { fit: "outside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer(),
      fs.readFile(to),
    ]);
    await Promise.all([writeFile(photoKey(id, "full"), full), writeFile(photoKey(id, "thumb"), thumb), writeFile(photoKey(id, "video"), video)]);
    return { width, height, seconds };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
