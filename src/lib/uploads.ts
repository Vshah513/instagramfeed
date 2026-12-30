"use client";
import { useSyncExternalStore } from "react";
import type { NewPhoto } from "./actions";
import { MAX_SOURCE_BYTES, MAX_VIDEO_BYTES } from "./media";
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
    await upload(key, body, { access: "private", handleUploadUrl: "/api/photos/upload", contentType: body.type || "application/octet-stream", multipart: body.size > 20 * 1024 * 1024 });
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
const reading = gate(2), sending = gate(6), converting = gate(1);

/** Sends the original to be made into a video every device plays. For the many formats cameras use. */
async function convert(mode: "blob" | "local", id: string, file: File): Promise<NewPhoto> {
  toast("Converting your video. This can take a few minutes, so keep this open.", "good", 9000);
  await send(mode, `photos/${id}/source.bin`, new Blob([file], { type: "application/octet-stream" }));
  const made = await fetch("/api/photos/convert", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })
    .then((res) => res.json()).catch(() => { throw new Unusable("took too long to convert. Keep the app open, or try a shorter one."); });
  if (made.error) throw new Unusable("couldn't be read. The file may be damaged.");
  return { id, width: made.width, height: made.height, seconds: made.seconds, stats: null };
}
class Unusable extends Error {}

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
  const isClip = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|qt|avi|divx|mts|m2ts|m2t|ts|mpe?g|mpv|m2v|vob|mod|tod|mkv|webm|wmv|asf|3gp|3g2|flv|f4v|mxf|dv|ogv|insv|lrv)$/i.test(f.name)
    // Phones often don't know what a camera's file is, so try it.
    || f.type === "" || f.type === "application/octet-stream";
  const isPhoto = (f: File) => f.type.startsWith("image/") || /\.(heic|heif|jpe?g|png)$/i.test(f.name);
  const known = files.filter((f) => isPhoto(f) || isClip(f));
  if (!known.length) { toast("Those aren't photos or videos.", "bad"); return []; }
  const queue = known.filter((f) => isPhoto(f) || f.size <= MAX_SOURCE_BYTES).map((file) => ({ id: makeId(), file, clip: !isPhoto(file) }));
  if (queue.length < known.length) toast("Videos can be up to 350 MB. Trim it, or pick a shorter one.", "bad", 6000);
  if (!queue.length) return [];
  set([...items, ...queue.map(({ id }) => ({ id, url: null }))]);
  const importer = import("./import-photo");
  const why = new Map<string, string>();
  const bring = async ({ id, file, clip }: { id: string; file: File; clip: boolean }): Promise<string | null> => {
    let url = "";
    try {
      const p = !clip ? await reading(async () => (await importer).prepare(file))
        : file.size > MAX_VIDEO_BYTES ? null
        : await reading(async () => (await importer).prepareVideo(file)).catch((e) => { console.warn("needs converting:", e); return null; });
      if (!p) return (await save(await converting(() => convert(mode, id, file)))) ? id : null;
      url = URL.createObjectURL(p.thumb);
      set(items.map((x) => (x.id === id ? { id, url } : x)));
      await sending(() => Promise.all([send(mode, `photos/${id}/full.jpg`, p.full), send(mode, `photos/${id}/thumb.jpg`, p.thumb),
        ...(p.video ? [send(mode, `photos/${id}/video.mp4`, p.video)] : [])]));
      return (await save({ id, width: p.width, height: p.height, stats: p.stats, seconds: p.seconds })) ? id : null;
    } catch (e) {
      console.error(e);
      if (clip) why.set(id, e instanceof Unusable ? e.message : "didn't finish uploading. Check your connection and try again.");
      return null;
    } finally {
      set(items.filter((x) => x.id !== id));
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };
  const ids = await Promise.all(queue.map(bring));
  const lost = queue.filter((_, i) => !ids[i]), failed = lost.length;
  if (failed && lost.every((q) => q.clip)) toast(`${failed === 1 ? "That video" : `${failed} videos`} ${why.get(lost[0].id) ?? "couldn't be added."}`, "bad", 7000);
  else if (failed) toast(failed === 1 ? "One photo couldn't be added." : `${failed} photos couldn't be added.`, "bad");
  return aligned ? ids : ids.filter((id) => id !== null);
}
