import { BlobNotFoundError, del, get, head, put } from "@vercel/blob";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

/** A video has all three: its still frame in both sizes, and the clip. */
export type Size = "full" | "thumb" | "video";
export const MAX_FILE_BYTES = 12 * 1024 * 1024;
/** The app stops accepting photos here, so storage can never become a real cost. */
export const QUOTA_BYTES = 5 * 1024 ** 3;
export const GUEST_QUOTA_BYTES = 250 * 1024 ** 2;

export const photoKey = (id: string, size: Size) => `photos/${id}/${size}.${size === "video" ? "mp4" : "jpg"}`;
export const KEY_PATTERN = /^photos\/([\w-]{6,64})\/(?:(?:full|thumb)\.jpg|video\.mp4)$/;
export const isVideoKey = (key: string) => key.endsWith(".mp4");

export const usesBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN || !!process.env.BLOB_STORE_ID;
const root = () => path.resolve(/* turbopackIgnore: true */ process.env.PROOF_DATA_DIR ?? ".data", "files");
const local = (key: string) => {
  if (process.env.VERCEL) throw new Error("Photo storage is not connected to this deployment.");
  if (!KEY_PATTERN.test(key)) throw new Error("Bad key");
  return path.join(root(), key);
};

export async function fileSize(key: string): Promise<number | null> {
  try {
    return usesBlob() ? (await head(key)).size : (await fs.stat(local(key))).size;
  } catch (e) {
    if (e instanceof BlobNotFoundError || (e as { code?: string }).code === "ENOENT") return null;
    throw e;
  }
}

export async function writeFile(key: string, body: ArrayBuffer) {
  if (usesBlob()) {
    await put(key, body, { access: "private", contentType: isVideoKey(key) ? "video/mp4" : "image/jpeg", allowOverwrite: true });
    return;
  }
  const file = local(key);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, Buffer.from(body));
}

export async function readFile(key: string): Promise<ReadableStream | null> {
  if (usesBlob()) return (await get(key, { access: "private" }))?.stream ?? null;
  if ((await fileSize(key)) === null) return null;
  return Readable.toWeb(createReadStream(local(key))) as ReadableStream;
}

/** All of a video, or the part a browser asked for. iPhones won't play one unless they can ask for parts. */
export async function readVideo(id: string, range: string | null): Promise<Response | null> {
  const key = photoKey(id, "video");
  const answer = (body: ReadableStream | null, status: number, length: string | null, part: string | null) => new Response(body, {
    status, headers: { "Accept-Ranges": "bytes", ...(length ? { "Content-Length": length } : {}), ...(part ? { "Content-Range": part } : {}) },
  });
  if (usesBlob()) {
    const r = await get(key, { access: "private", headers: range ? { Range: range } : {} });
    if (!r?.stream) return null;
    const part = r.headers.get("content-range");
    return answer(r.stream, part ? 206 : 200, r.headers.get("content-length"), part);
  }
  const size = await fileSize(key);
  if (size === null) return null;
  const open = (o: { start: number; end: number }) => Readable.toWeb(createReadStream(local(key), o)) as ReadableStream;
  const [, a, b] = range?.match(/^bytes=(\d*)-(\d*)$/) ?? [];
  if (!a && !b) return answer(open({ start: 0, end: size - 1 }), 200, String(size), null);
  const start = a ? Number(a) : Math.max(0, size - Number(b));
  const end = a && b ? Math.min(Number(b), size - 1) : size - 1;
  if (start > end) return answer(null, 416, null, `bytes */${size}`);
  return answer(open({ start, end }), 206, String(end - start + 1), `bytes ${start}-${end}/${size}`);
}

export async function deleteFiles(ids: string[]) {
  const keys = ids.flatMap((id) => [photoKey(id, "full"), photoKey(id, "thumb"), photoKey(id, "video")]);
  if (!keys.length) return;
  if (usesBlob()) await del(keys);
  else await Promise.all(keys.map((k) => fs.rm(local(k), { force: true })));
}
