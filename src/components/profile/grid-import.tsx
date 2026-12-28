"use client";
import { useEffect, useRef, useState } from "react";
import type { PhotoStats } from "@/lib/actions";
import { feedOf } from "@/lib/optimistic";
import { act, makeId, toast, useProof } from "@/lib/store";
import { importPhotos } from "@/lib/uploads";
import { Check } from "../icons";
import { Button, Sheet, cx } from "../ui";

type Tile = { key: string; url: string; blob: Blob; stats: PhotoStats; here: string | null };

/** Fills the grid from screenshots of your own profile. Works for private accounts, with nothing to sign in to. */
export function GridImport({ className, children }: { className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button className={className} onClick={() => setOpen(true)}>{children}</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Bring in your posts" tall>{open && <Body onClose={() => setOpen(false)} />}</Sheet>
    </>
  );
}

function Body({ onClose }: { onClose: () => void }) {
  const { state, photo } = useProof();
  const input = useRef<HTMLInputElement>(null);
  const [tiles, setTiles] = useState<Tile[] | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"reading" | "adding" | null>(null);
  const [note, setNote] = useState("");
  const made = useRef<string[]>([]);
  useEffect(() => { const urls = made.current; return () => urls.forEach((u) => URL.revokeObjectURL(u)); }, []);

  const read = async (files: File[]) => {
    setBusy("reading"); setNote("");
    try {
      const { cutScreenshot } = await import("@/lib/import-photo");
      const { sameTile, stitch } = await import("@/lib/grid-shot");
      const shots: { blob: Blob; stats: PhotoStats }[][] = [];
      let missed = 0;
      // One at a time: full screenshots are large, and phones have little memory to spare.
      for (const f of files) {
        const cut = await cutScreenshot(f).catch(() => []);
        if (cut.length) shots.push(cut); else missed++;
      }
      const feed = feedOf(state);
      const next = stitch(shots).map((t) => {
        const url = URL.createObjectURL(t.blob);
        made.current.push(url);
        const here = feed.find((p) => { const s = photo.get(p.slides[0]?.photoId)?.stats; return s && sameTile(s, t.stats); });
        return { ...t, key: makeId(), url, here: here?.id ?? null };
      });
      if (next.length) { setTiles(next); setOff(new Set()); }
      if (missed) setNote(missed === files.length ? "No complete rows of posts found. Use screenshots from the Instagram app on a phone, uncropped, with at least one full row showing."
        : missed === 1 ? "One screenshot had no complete rows, so it was skipped." : `${missed} screenshots had no complete rows, so they were skipped.`);
    } finally { setBusy(null); }
  };

  const fresh = tiles?.filter((t) => !t.here && !off.has(t.key)) ?? [];
  const add = async () => {
    setBusy("adding");
    const files = fresh.map((t, i) => new File([t.blob], `post-${i}.jpg`, { type: "image/jpeg" }));
    const got = await importPhotos(files, state.uploads, true);
    // Posts newer than ones already here go above them. Everything else goes at the end.
    const anchor = tiles!.findIndex((t) => t.here);
    const newer = new Set(anchor < 0 ? [] : tiles!.slice(0, anchor).map((t) => t.key));
    const groups = [{ before: tiles![anchor]?.here ?? null, list: got.filter((_, i) => newer.has(fresh[i].key)) }, { before: null, list: got.filter((_, i) => !newer.has(fresh[i].key)) }];
    let ok = true, n = 0;
    for (const g of groups) {
      const posts = g.list.filter((id) => !!id).map((photoId) => ({ id: makeId(), photoId: photoId! }));
      if (!posts.length) continue;
      n += posts.length;
      ok = (await act({ type: "addPastPosts", posts, ratio: "3:4", before: g.before })).ok && ok;
    }
    setBusy(null);
    if (ok && n) { toast(n === 1 ? "One post added" : `${n} posts added`); onClose(); }
  };

  return (
    <div className="space-y-6">
      <input ref={input} type="file" accept="image/*" multiple hidden data-testid="screenshots" onChange={(e) => {
        const files = [...(e.target.files ?? [])];
        e.target.value = "";
        if (files.length) void read(files);
      }} />
      {!tiles ? (
        <>
          <p>Take screenshots of your own profile and they&apos;re cut into posts here. Your account can stay private.</p>
          <ol className="list-decimal space-y-3 pl-5 marker:font-medium">
            <li>In the Instagram app, open your profile and scroll until your posts fill the screen.</li>
            <li>Take a screenshot. Scroll down a bit less than a full screen and take another, as far back as you like.</li>
            <li>Choose them here. Repeated posts are only added once.</li>
          </ol>
          <Button tone="solid" className="w-full" disabled={!!busy} onClick={() => input.current?.click()}>{busy ? "Finding your posts…" : "Choose screenshots"}</Button>
          {note && <p role="alert">{note}</p>}
        </>
      ) : (
        <>
          <p>{fresh.length === 0 ? "Everything here is already on your feed or left out." : "Newest first. Tap any you want to leave out."}</p>
          {note && <p role="status" className="quiet">{note}</p>}
          <ul className="grid grid-cols-3 gap-1 pb-20">
            {tiles.map((t, i) => {
              const on = !t.here && !off.has(t.key);
              return (
                <li key={t.key}>
                  <button type="button" disabled={!!t.here || !!busy} aria-pressed={on} aria-label={`Post ${i + 1}${t.here ? ", already here" : ""}`}
                    onClick={() => setOff((s) => { const n = new Set(s); if (!n.delete(t.key)) n.add(t.key); return n; })}
                    className="photo relative block aspect-[3/4] w-full overflow-hidden rounded-[8px] bg-sunk">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={t.url} alt="" className={cx("absolute inset-0 size-full object-cover transition-opacity", !on && "opacity-25")} />
                    {on && <span className="absolute right-1.5 bottom-1.5 grid size-5.5 place-items-center rounded-full bg-accent text-accent-ink"><Check size={13} strokeWidth={3} /></span>}
                    {t.here && <span className="absolute inset-x-1 bottom-1.5 text-center text-[12px] font-medium">Already here</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="sticky bottom-0 flex justify-center gap-2">
            <Button className="shadow-[0_8px_24px_rgb(0_0_0/0.22)]" disabled={!!busy} onClick={() => input.current?.click()}>Start over</Button>
            <Button tone="solid" className="shadow-[0_8px_24px_rgb(0_0_0/0.22)]" disabled={!!busy || !fresh.length} onClick={add}>
              {busy === "adding" ? "Adding…" : busy ? "Finding your posts…" : fresh.length === 1 ? "Add 1 post" : `Add ${fresh.length} posts`}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
