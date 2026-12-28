"use client";
import { useSyncExternalStore } from "react";
import { act, makeId, toast } from "./store";

export type Upload = { id: string; url: string };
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

/** Brings photos in two at a time, which keeps phone memory in check. Returns the ids that made it. */
export async function importPhotos(files: File[], mode: "blob" | "local"): Promise<string[]>;
/** With `aligned`, answers one entry per file, null where one failed. */
export async function importPhotos(files: File[], mode: "blob" | "local", aligned: true): Promise<(string | null)[]>;
export async function importPhotos(files: File[], mode: "blob" | "local", aligned = false): Promise<(string | null)[]> {
  const { prepare } = await import("./import-photo");
  const queue = files.filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name))
    .map((file) => ({ id: makeId(), file }));
  if (!queue.length) { toast("Those aren't photos.", "bad"); return []; }
  const done = new Map<string, true>();
  let failed = 0;
  const jobs = [...queue];
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { id, file } = job;
      let url = "";
      try {
        const p = await prepare(file);
        url = URL.createObjectURL(p.thumb);
        set([...items, { id, url }]);
        await Promise.all([send(mode, `photos/${id}/full.jpg`, p.full), send(mode, `photos/${id}/thumb.jpg`, p.thumb)]);
        const r = await act({ type: "registerPhoto", id, width: p.width, height: p.height, stats: p.stats }, { quiet: true });
        if (r.ok) done.set(id, true); else failed++;
      } catch (e) {
        console.error(e); failed++;
      } finally {
        set(items.filter((x) => x.id !== id));
        if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    }
  };
  await Promise.all([worker(), worker()]);
  if (failed) toast(failed === 1 ? "One photo couldn't be added." : `${failed} photos couldn't be added.`, "bad");
  const ids = queue.map((q) => (done.has(q.id) ? q.id : null));
  return aligned ? ids : ids.filter((id) => id !== null);
}
