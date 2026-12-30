"use client";
import { useSyncExternalStore } from "react";
import type { NewPhoto } from "./actions";
import { MAX_VIDEO_BYTES } from "./media";
import { act, makeId, toast } from "./store";

/** `url` is empty until the photo has been read. */
export type Upload = { id: string; url: string | null };
let items: Upload[] = [];
const none: Upload[] = [];
const listeners = new Set<() => void>();
const set = (next: Upload[]) => { items = next; listeners.forEach((l) => l()); };
export const useUploads = () => useSyncExternalStore(
  (l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => items, () => none);

async function send(mode: "blob" | "local", key: string, body: Blob) {
  if (mode === "blob") {
    const { upload } = await import("@vercel/blob/client");
    await upload(key, body, { access: "private", handleUploadUrl: "/api/photos/upload", contentType: body.type, multipart: body.size > 20 * 1024 * 1024 });
    return;
  }
  const res = await fetch(`/api/photos/upload?key=${encodeURIComponent(key)}`, { method: "PUT", body });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "upload");
}

/** Lets only so many jobs run at once. The rest wait their turn. */
function gate(max: number) {
  let busy = 0;
  const line: (() => void)[] = [];
  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (busy >= max) await new Promise<void>((go) => line.push(go));
    else busy++;
    try { return await job(); } finally {
      const next = line.shift();
      if (next) next(); else busy--;
    }
  };
}
// Reading a large photo takes a lot of phone memory. Sending the small result doesn't, and mostly waits on the network.
const reading = gate(2), sending = gate(6);

let ready: { photo: NewPhoto; done: (ok: boolean) => void }[] = [];
let saving = false;
/** Saves whatever has finished uploading in one go, rather than one trip per photo. */
async function saveReady() {
  if (saving) return;
  saving = true;
  while (ready.length) {
    const batch = ready.slice(0, 40);
    ready = ready.slice(40);
    const r = await act({ type: "registerPhotos", photos: batch.map((b) => b.photo) }, { quiet: true, silent: batch.length > 1 });
    if (r.ok || batch.length === 1) { batch.forEach((b) => b.done(r.ok)); continue; }
    // One bad photo, or running out of room, shouldn't cost the rest.
    for (const b of batch) b.done((await act({ type: "registerPhotos", photos: [b.photo] }, { quiet: true })).ok);
  }
  saving = false;
}
const save = (photo: NewPhoto) => new Promise<boolean>((done) => { ready.push({ photo, done }); void saveReady(); });

/** Brings photos in. Every one shows a place at once and fills in as it's read. Returns the ids that made it. */
export async function importPhotos(files: File[], mode: "blob" | "local"): Promise<string[]>;
/** With `aligned`, answers one entry per file, null where one failed. */
export async function importPhotos(files: File[], mode: "blob" | "local", aligned: true): Promise<(string | null)[]>;
export async function importPhotos(files: File[], mode: "blob" | "local", aligned = false): Promise<(string | null)[]> {
  const isClip = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|m4v)$/i.test(f.name);
  const known = files.filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name) || isClip(f));
  if (!known.length) { toast("Those aren't photos or videos.", "bad"); return []; }
  const queue = known.filter((f) => !isClip(f) || f.size <= MAX_VIDEO_BYTES).map((file) => ({ id: makeId(), file }));
  if (queue.length < known.length) toast("Videos can be up to 200 MB. Trim it, or pick a shorter one.", "bad", 6000);
  if (!queue.length) return [];
  set([...items, ...queue.map(({ id }) => ({ id, url: null }))]);
  const importer = import("./import-photo");
  const bring = async ({ id, file }: { id: string; file: File }): Promise<string | null> => {
    let url = "";
    try {
      const p = await reading(async () => (isClip(file) ? (await importer).prepareVideo(file) : (await importer).prepare(file)));
      url = URL.createObjectURL(p.thumb);
      set(items.map((x) => (x.id === id ? { id, url } : x)));
      await sending(() => Promise.all([send(mode, `photos/${id}/full.jpg`, p.full), send(mode, `photos/${id}/thumb.jpg`, p.thumb),
        ...(p.video ? [send(mode, `photos/${id}/video.mp4`, p.video)] : [])]));
      return (await save({ id, width: p.width, height: p.height, stats: p.stats, seconds: p.seconds })) ? id : null;
    } catch (e) {
      console.error(e);
      return null;
    } finally {
      set(items.filter((x) => x.id !== id));
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };
  const ids = await Promise.all(queue.map(bring));
  const lost = queue.filter((_, i) => !ids[i]), failed = lost.length;
  if (failed && lost.every((q) => isClip(q.file))) toast(`${failed === 1 ? "One video" : `${failed} videos`} couldn't be added. Try an MP4, or add it from your phone.`, "bad", 6000);
  else if (failed) toast(failed === 1 ? "One photo couldn't be added." : `${failed} photos couldn't be added.`, "bad");
  return aligned ? ids : ids.filter((id) => id !== null);
}
