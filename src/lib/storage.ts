import { BlobNotFoundError, del, get, head, put } from "@vercel/blob";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeStream } from "node:stream/web";

/** A video has its still frame in both sizes, and the clip. "source" is an original waiting to be converted. */
export type Size = "full" | "thumb" | "video" | "source";
export const MAX_FILE_BYTES = 12 * 1024 * 1024;
/** The app stops accepting photos here, so storage can never become a real cost. */
export const QUOTA_BYTES = 5 * 1024 ** 3;
export const GUEST_QUOTA_BYTES = 250 * 1024 ** 2;

export const photoKey = (id: string, size: Size) => `photos/${id}/${size}.${size === "video" ? "mp4" : size === "source" ? "bin" : "jpg"}`;
export const KEY_PATTERN = /^photos\/([\w-]{6,64})\/(?:(?:full|thumb)\.jpg|video\.mp4|source\.bin)$/;
export const isVideoKey = (key: string) => key.endsWith(".mp4");
export const isSourceKey = (key: string) => key.endsWith(".bin");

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

export async function writeFile(key: string, body: ArrayBuffer | Buffer) {
  if (usesBlob()) {
    await put(key, body, { access: "private", contentType: isVideoKey(key) ? "video/mp4" : "image/jpeg", allowOverwrite: true });
    return;
  }
  const file = local(key);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, new Uint8Array(body));
}

export async function readFile(key: string): Promise<ReadableStream | null> {
  if (usesBlob()) return (await get(key, { access: "private" }))?.stream ?? null;
  if ((await fileSize(key)) === null) return null;
  return Readable.toWeb(createReadStream(local(key))) as ReadableStream;
}

/** Copies a stored file to this disk a piece at a time, since originals can be larger than memory. */
export async function saveTo(key: string, file: string): Promise<boolean> {
  const stream = await readFile(key);
  if (!stream) return false;
  await pipeline(Readable.fromWeb(stream as NodeStream), createWriteStream(file));
  return true;
}
export async function deleteSource(id: string) {
  const key = photoKey(id, "source");
  if (usesBlob()) await del(key);
  else await fs.rm(local(key), { force: true });
}

function partOf(range: string | null, size: number) {
  const [, a, b] = range?.match(/^bytes=(\d*)-(\d*)$/) ?? [];
  if (!a && !b) return null;
  return { start: a ? Number(a) : Math.max(0, size - Number(b)), end: a && b ? Math.min(Number(b), size - 1) : size - 1 };
}
function cutOut(stream: ReadableStream<Uint8Array>, start: number, end: number): ReadableStream {
  const reader = stream.getReader();
  let at = 0;
  return new ReadableStream({
    async pull(out) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return out.close();
        const piece = value.subarray(Math.max(0, start - at), Math.max(0, end + 1 - at));
        at += value.length;
        if (piece.length) out.enqueue(piece);
        if (at > end) { out.close(); return void reader.cancel(); }
        if (piece.length) return;
      }
    },
    cancel: (why) => reader.cancel(why),
  });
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
    const part = r.headers.get("content-range"), total = Number(r.headers.get("content-length"));
    const want = !part && total ? partOf(range, total) : null;
    if (!want) return answer(r.stream, part ? 206 : 200, r.headers.get("content-length"), part);
    // Storage sent all of it anyway, so pick the part out here.
    if (want.start > want.end) { await r.stream.cancel(); return answer(null, 416, null, `bytes */${total}`); }
    return answer(cutOut(r.stream, want.start, want.end), 206, String(want.end - want.start + 1), `bytes ${want.start}-${want.end}/${total}`);
  }
  const size = await fileSize(key);
  if (size === null) return null;
  const open = (o: { start: number; end: number }) => Readable.toWeb(createReadStream(local(key), o)) as ReadableStream;
  const want = partOf(range, size);
  if (!want) return answer(open({ start: 0, end: size - 1 }), 200, String(size), null);
  const { start, end } = want;
  if (start > end) return answer(null, 416, null, `bytes */${size}`);
  return answer(open({ start, end }), 206, String(end - start + 1), `bytes ${start}-${end}/${size}`);
}

export async function deleteFiles(ids: string[]) {
  const keys = ids.flatMap((id) => [photoKey(id, "full"), photoKey(id, "thumb"), photoKey(id, "video")]);
  if (!keys.length) return;
  if (usesBlob()) await del(keys);
  else await Promise.all(keys.map((k) => fs.rm(local(k), { force: true })));
}
