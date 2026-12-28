"use client";
import { useSyncExternalStore } from "react";
import type { NewPhoto } from "./actions";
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
    await upload(key, body, { access: "private", handleUploadUrl: "/api/photos/upload", contentType: "image/jpeg" });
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
  const queue = files.filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name))
    .map((file) => ({ id: makeId(), file }));
  if (!queue.length) { toast("Those aren't photos.", "bad"); return []; }
  set([...items, ...queue.map(({ id }) => ({ id, url: null }))]);
  const importer = import("./import-photo");
  const bring = async ({ id, file }: { id: string; file: File }): Promise<string | null> => {
    let url = "";
    try {
      const p = await reading(async () => (await importer).prepare(file));
      url = URL.createObjectURL(p.thumb);
      set(items.map((x) => (x.id === id ? { id, url } : x)));
      await sending(() => Promise.all([send(mode, `photos/${id}/full.jpg`, p.full), send(mode, `photos/${id}/thumb.jpg`, p.thumb)]));
      return (await save({ id, width: p.width, height: p.height, stats: p.stats })) ? id : null;
    } catch (e) {
      console.error(e);
      return null;
    } finally {
      set(items.filter((x) => x.id !== id));
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };
  const ids = await Promise.all(queue.map(bring));
  const failed = ids.filter((id) => !id).length;
  if (failed) toast(failed === 1 ? "One photo couldn't be added." : `${failed} photos couldn't be added.`, "bad");
  return aligned ? ids : ids.filter((id) => id !== null);
}
