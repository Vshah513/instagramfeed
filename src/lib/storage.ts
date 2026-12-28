import { del, get, head, put } from "@vercel/blob";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

export type Size = "full" | "thumb";
export const MAX_FILE_BYTES = 12 * 1024 * 1024;
/** The app stops accepting photos here, so storage can never become a real cost. */
export const QUOTA_BYTES = 5 * 1024 ** 3;
export const GUEST_QUOTA_BYTES = 250 * 1024 ** 2;

export const photoKey = (id: string, size: Size) => `photos/${id}/${size}.jpg`;
export const KEY_PATTERN = /^photos\/([\w-]{6,64})\/(full|thumb)\.jpg$/;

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
    const err = e as { name?: string; code?: string };
    if (err.name === "BlobNotFoundError" || err.code === "ENOENT") return null;
    throw e;
  }
}

export async function writeFile(key: string, body: ArrayBuffer) {
  if (usesBlob()) {
    await put(key, body, { access: "private", contentType: "image/jpeg", allowOverwrite: true });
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

export async function deleteFiles(ids: string[]) {
  const keys = ids.flatMap((id) => [photoKey(id, "full"), photoKey(id, "thumb")]);
  if (!keys.length) return;
  if (usesBlob()) await del(keys);
  else await Promise.all(keys.map((k) => fs.rm(local(k), { force: true })));
}
