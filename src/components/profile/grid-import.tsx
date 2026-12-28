"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PhotoStats } from "@/lib/actions";
import { sameTile, stitch } from "@/lib/grid-shot";
import { sameMark } from "@/lib/highlight-shot";
import type { CutHighlight, CutPost } from "@/lib/import-photo";
import { feedOf } from "@/lib/optimistic";
import { act, makeId, toast, useProof } from "@/lib/store";
import { importPhotos } from "@/lib/uploads";
import { Check } from "../icons";
import { Button, Sheet, cx } from "../ui";

type Kept = { key: string; url: string };
type Shot = { posts: (CutPost & Kept)[]; highlights: (CutHighlight & Kept)[] };
/** A highlight's name as read from the screenshot, and as typed over it. */
type Name = { read?: string; typed?: string };

const some = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const both = (posts: number, highlights: number) =>
  [posts && some(posts, "post"), highlights && some(highlights, "highlight")].filter(Boolean).join(" and ");
const plainly = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Fills the profile from screenshots of your own. Works for private accounts, with nothing to sign in to. */
export function GridImport({ className, children, onDone }: { className?: string; children: React.ReactNode; onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button className={className} onClick={() => setOpen(true)}>{children}</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Bring in your profile" tall>
        {open && <Body onDone={() => { setOpen(false); onDone?.(); }} />}
      </Sheet>
    </>
  );
}

function Body({ onDone }: { onDone: () => void }) {
  const { state, photo } = useProof();
  const input = useRef<HTMLInputElement>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [names, setNames] = useState<Record<string, Name>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const made = useRef<string[]>([]);
  useEffect(() => { const urls = made.current; return () => urls.forEach((u) => URL.revokeObjectURL(u)); }, []);

  const read = async (files: File[]) => {
    setNote("");
    const got: Shot[] = [];
    try {
      const { cutScreenshot } = await import("@/lib/import-photo");
      const keep = <T extends { blob: Blob }>(t: T): T & Kept => {
        const url = URL.createObjectURL(t.blob);
        made.current.push(url);
        return { ...t, key: makeId(), url };
      };
      // One at a time: full screenshots are large, and phones have little memory to spare.
      for (const [i, f] of files.entries()) {
        setBusy(files.length === 1 ? "Reading your screenshot…" : `Reading ${i + 1} of ${files.length}…`);
        const cut = await cutScreenshot(f).catch(() => null);
        if (cut && cut.posts.length + cut.highlights.length) got.push({ posts: cut.posts.map(keep), highlights: cut.highlights.map(keep) });
      }
    } finally { setBusy(null); }
    if (got.length) setShots((s) => [...s, ...got]);
    const missed = files.length - got.length;
    if (missed) setNote(!got.length ? "No posts or highlights found. Use screenshots from the Instagram app on a phone, uncropped, with at least one full row of posts or your highlights showing."
      : missed === 1 ? "One screenshot had no posts or highlights, so it was skipped." : `${missed} screenshots had no posts or highlights, so they were skipped.`);
    // Names arrive a moment later. Everything else can be looked over meanwhile.
    const marks = got.flatMap((s) => s.highlights);
    if (!marks.length) return;
    const named = (key: string, name: string) => setNames((n) => ({ ...n, [key]: { ...n[key], read: name } }));
    const left = new Set(marks.map((m) => m.key));
    await import("@/lib/read-names").then((r) => r.readNames(marks.map((m) => m.name), (i, name) => { left.delete(marks[i].key); named(marks[i].key, name); }))
      .catch((e) => console.error(e));
    left.forEach((key) => named(key, ""));
  };

  const posts = useMemo(() => stitch(shots.map((s) => s.posts), (a, b) => sameTile(a.stats, b.stats)), [shots]);
  const marks = useMemo(() => stitch(shots.map((s) => s.highlights), sameMark), [shots]);
  /** What's already in the app, by the key of the piece that shows it. */
  const here = useMemo(() => {
    const out = new Map<string, string>();
    const looks = (id: string | null | undefined, s: PhotoStats) => { const o = id ? photo.get(id)?.stats : null; return !!o && sameTile(o, s); };
    const feed = feedOf(state);
    for (const t of posts) { const p = feed.find((x) => looks(x.slides[0]?.photoId, t.stats)); if (p) out.set(t.key, p.id); }
    for (const m of marks) {
      const name = plainly(names[m.key]?.read ?? "");
      // Plain covers look alike, so a cover only settles it when no other highlight here shares it.
      const alone = marks.filter((x) => sameTile(x.stats, m.stats)).length === 1;
      const h = state.highlights.find((x) => name && plainly(x.title) === name) ?? (alone ? state.highlights.find((x) => looks(x.photoId, m.stats)) : undefined);
      if (h) out.set(m.key, h.id);
    }
    return out;
  }, [posts, marks, names, state, photo]);

  const wanted = <T extends Kept>(list: T[]) => list.filter((t) => !here.has(t.key) && !off.has(t.key));
  const newPosts = wanted(posts), newMarks = wanted(marks);
  const total = both(newPosts.length, newMarks.length);
  const reading = newMarks.some((m) => !names[m.key]);
  const toggle = (key: string) => setOff((s) => { const n = new Set(s); if (!n.delete(key)) n.add(key); return n; });
  const nameOf = (key: string) => names[key]?.typed ?? names[key]?.read ?? "";
  const send = (list: Kept[], kind: string) => {
    const blobs = new Map([...posts, ...marks].map((t) => [t.key, t.blob]));
    return importPhotos(list.map((t, i) => new File([blobs.get(t.key)!], `${kind}-${i}.jpg`, { type: "image/jpeg" })), state.uploads, true);
  };

  const addPosts = async () => {
    if (!newPosts.length) return 0;
    const got = await send(newPosts, "post");
    // Posts newer than ones already here go above them. Everything else goes at the end.
    const anchor = posts.findIndex((t) => here.has(t.key));
    const newer = new Set(anchor < 0 ? [] : posts.slice(0, anchor).map((t) => t.key));
    const before = anchor < 0 ? null : here.get(posts[anchor].key)!;
    const groups = [{ before, list: got.filter((_, i) => newer.has(newPosts[i].key)) }, { before: null, list: got.filter((_, i) => !newer.has(newPosts[i].key)) }];
    let n = 0;
    for (const g of groups) {
      const list = g.list.filter((id) => !!id).map((photoId) => ({ id: makeId(), photoId: photoId! }));
      if (list.length && (await act({ type: "addPastPosts", posts: list, ratio: "3:4", before: g.before })).ok) n += list.length;
    }
    return n;
  };
  const addHighlights = async () => {
    if (!newMarks.length) return 0;
    const got = await send(newMarks, "highlight");
    const added = new Map<string, string>();
    for (const [i, m] of newMarks.entries()) {
      const photoId = got[i], id = makeId();
      if (!photoId) continue;
      const r = await act({ type: "saveHighlight", id, title: nameOf(m.key).trim(), kind: "photo", photoId, symbol: null, color: m.stats.palette[0]?.hex ?? "#d9d5cf" });
      if (r.ok) added.set(m.key, id);
    }
    // New ones take the place they have on Instagram, next to the ones already here.
    const was = state.highlights.map((h) => h.id), ids = [...was];
    let last = -1;
    for (const [i, m] of marks.entries()) {
      const old = here.get(m.key), id = added.get(m.key);
      if (old) last = ids.indexOf(old);
      else if (id) {
        const next = marks.slice(i + 1).map((x) => here.get(x.key)).find((x) => !!x);
        const at = last >= 0 ? last + 1 : next ? ids.indexOf(next) : ids.length;
        ids.splice(at, 0, id);
        last = at;
      }
    }
    if (added.size && ids.length <= 100 && ids.slice(0, was.length).some((id, i) => id !== was[i])) await act({ type: "orderHighlights", ids });
    return added.size;
  };
  const add = async () => {
    setBusy("Adding…");
    const p = await addPosts(), h = await addHighlights();
    setBusy(null);
    if (p + h) toast(`${both(p, h).replace(/^1 post$/, "One post").replace(/^1 highlight$/, "One highlight")} added`);
    // Anything that didn't make it stays on screen to try again.
    if (p === newPosts.length && h === newMarks.length) onDone();
  };

  const tick = <span className="absolute right-1.5 bottom-1.5 grid size-5.5 place-items-center rounded-full bg-accent text-accent-ink"><Check size={13} strokeWidth={3} /></span>;
  return (
    <div className="space-y-6">
      <input ref={input} type="file" accept="image/*" multiple hidden data-testid="screenshots" onChange={(e) => {
        const files = [...(e.target.files ?? [])];
        e.target.value = "";
        if (files.length) void read(files);
      }} />
      {!shots.length ? (
        <>
          <p>Take screenshots of your own profile and your posts and highlights are cut out here. Your account can stay private.</p>
          <ol className="list-decimal space-y-3 pl-5 marker:font-medium">
            <li>In the Instagram app, open your profile. For highlights, take a screenshot at the top. If they run off the side, slide them along and take another.</li>
            <li>For posts, scroll down a bit less than a full screen at a time and take a screenshot at each stop, as far back as you like.</li>
            <li>Choose them all here, in any order. Anything repeated is only added once.</li>
          </ol>
          <Button tone="solid" className="w-full" disabled={!!busy} onClick={() => input.current?.click()}>{busy ?? "Choose screenshots"}</Button>
          {note && <p role="alert">{note}</p>}
        </>
      ) : (
        <>
          <p>{total ? "Tap anything you want to leave out." : "Everything here is already in the app or left out."}</p>
          {note && <p role="status" className="quiet">{note}</p>}
          {marks.length > 0 && (
            <section aria-labelledby="found-highlights">
              <h3 id="found-highlights" className="heading">Highlights</h3>
              <p className="quiet mt-1">{reading ? "Reading their names…" : "Check the names. Emoji can't be read, so add those yourself."}</p>
              <ul className="mt-4 grid grid-cols-3 gap-x-3 gap-y-5">
                {marks.map((m, i) => {
                  const on = !here.has(m.key) && !off.has(m.key);
                  return (
                    <li key={m.key} className="text-center">
                      <button type="button" disabled={here.has(m.key) || !!busy} aria-pressed={on} aria-label={`Highlight ${i + 1}${here.has(m.key) ? ", already here" : ""}`}
                        onClick={() => toggle(m.key)} className="relative mx-auto block size-20">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={m.url} alt="" className={cx("size-full rounded-full bg-sunk object-cover ring-1 ring-line transition-opacity", !on && "opacity-25")} />
                        {on && tick}
                      </button>
                      {here.has(m.key) ? <span className="mt-2 block text-[12px] font-medium">Already here</span> : (
                        <input aria-label={`Name of highlight ${i + 1}`} maxLength={16} value={nameOf(m.key)} disabled={!on || !!busy} placeholder={names[m.key] ? "Name" : "…"}
                          onChange={(e) => { const typed = e.target.value; setNames((n) => ({ ...n, [m.key]: { ...n[m.key], typed } })); }}
                          className="mt-2 h-11 w-full min-w-0 rounded-[10px] bg-sunk px-2 text-center text-[16px] disabled:opacity-50" />
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {posts.length > 0 && (
            <section aria-labelledby="found-posts">
              <h3 id="found-posts" className="heading mb-3">Posts, newest first</h3>
              <ul className="grid grid-cols-3 gap-1">
                {posts.map((t, i) => {
                  const on = !here.has(t.key) && !off.has(t.key);
                  return (
                    <li key={t.key}>
                      <button type="button" disabled={here.has(t.key) || !!busy} aria-pressed={on} aria-label={`Post ${i + 1}${here.has(t.key) ? ", already here" : ""}`}
                        onClick={() => toggle(t.key)} className="photo relative block aspect-[3/4] w-full overflow-hidden rounded-[8px] bg-sunk">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={t.url} alt="" className={cx("absolute inset-0 size-full object-cover transition-opacity", !on && "opacity-25")} />
                        {on && tick}
                        {here.has(t.key) && <span className="absolute inset-x-1 bottom-1.5 text-center text-[12px] font-medium">Already here</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <div className="sticky bottom-0 flex justify-center gap-2 pt-14">
            <Button className="shadow-[0_8px_24px_rgb(0_0_0/0.22)]" disabled={!!busy} onClick={() => input.current?.click()}>Add more</Button>
            <Button tone="solid" className="shadow-[0_8px_24px_rgb(0_0_0/0.22)]" disabled={!!busy || !total} onClick={add}>{busy ?? (total ? `Add ${total}` : "Nothing to add")}</Button>
          </div>
        </>
      )}
    </div>
  );
}
