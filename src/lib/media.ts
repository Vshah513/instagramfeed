/** Instagram takes bigger ones, but each has to be sent from a phone and kept in 5 GB. */
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
/** Anything bigger than that, or in a format devices can't play, is sent whole to be converted. */
export const MAX_SOURCE_BYTES = 350 * 1024 * 1024;

type Shot = { seconds?: number | null } | undefined;
/** A video is kept as a still frame plus the clip itself, so anywhere that shows photos can show its still. */
export const isVideo = (p: Shot) => p?.seconds != null;

/** "3 photos", "1 video", or "4 items" when they're mixed. */
export function countOf(shots: Shot[]): string {
  const videos = shots.filter(isVideo).length, n = shots.length;
  const word = !videos ? "photo" : videos === n ? "video" : "item";
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
export const clock = (seconds: number) => {
  const s = Math.max(1, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Phones write where a video was filmed into its description boxes. Renaming those boxes to "free",
 * the format's word for empty space, and blanking them removes that without moving a single frame.
 * Throws when the file isn't an MP4 or MOV that every device can play. Those get converted instead.
 */
export async function withoutDetails(file: Blob): Promise<Blob> {
  const boxAt = (v: DataView, at: number, end: number) => {
    let size = v.getUint32(at), head = 8;
    const type = String.fromCharCode(...new Uint8Array(v.buffer, v.byteOffset + at + 4, 4));
    if (size === 1 && at + 16 <= v.byteLength) { size = Number(v.getBigUint64(at + 8)); head = 16; }
    if (size === 0) size = end - at;
    if (size < head) throw new Error("not a video");
    return { size, head, type };
  };
  const clean = (v: DataView, from: number, to: number) => {
    for (let at = from; at + 8 <= to;) {
      const { size, head, type } = boxAt(v, at, to);
      const end = Math.min(to, at + size);
      if (type === "trak") clean(v, at + head, end);
      if (type === "udta" || type === "meta") {
        new Uint8Array(v.buffer, at + 4, 4).set([0x66, 0x72, 0x65, 0x65]);
        new Uint8Array(v.buffer, at + head, end - at - head).fill(0);
      }
      at += size;
    }
  };
  const parts: Blob[] = [];
  let found = false;
  for (let at = 0; at + 8 <= file.size;) {
    const { size, head, type } = boxAt(new DataView(await file.slice(at, at + 16).arrayBuffer()), 0, file.size - at);
    if (at === 0 && type !== "ftyp") throw new Error("not a video");
    if (type === "moov") {
      const bytes = await file.slice(at, at + size).arrayBuffer();
      // Older cameras put formats inside a MOV that only some devices play.
      const inside = new TextDecoder("latin1").decode(bytes);
      if (!/avc1|avc3|hvc1|hev1|dvh1|vp09|av01/.test(inside)) throw new Error("unusual picture format");
      if (inside.includes("soun") && !/mp4a|Opus/.test(inside)) throw new Error("unusual sound format");
      clean(new DataView(bytes), head, bytes.byteLength);
      parts.push(new Blob([bytes]));
      found = true;
    } else parts.push(file.slice(at, at + size));
    at += size;
  }
  if (!found) throw new Error("not a video");
  return new Blob(parts, { type: "video/mp4" });
}
