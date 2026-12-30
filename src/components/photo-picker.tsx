"use client";
import { useEffect, useRef, useState } from "react";
import { countOf, isVideo } from "@/lib/media";
import { act, toast, useProof } from "@/lib/store";
import { importPhotos, useUploads, type Upload } from "@/lib/uploads";
import { Check, Plus } from "./icons";
import { Button, Framed, Sheet, VideoMark, cx } from "./ui";

export function ImportButton({ onDone, className, children, tone = "soft" }: {
  onDone?: (ids: string[]) => void; className?: string; children: React.ReactNode; tone?: "solid" | "soft" | "plain";
}) {
  const input = useRef<HTMLInputElement>(null);
  const { state } = useProof();
  const opened = useRef(0);
  useEffect(() => { // React has no onCancel for inputs
    const el = input.current!;
    const cancelled = (e: Event) => {
      e.stopPropagation(); // or the sheet around it would close too
      // iPhones hand over nothing until every photo is ready, never say why, and drop them all if one fails.
      if (Date.now() - opened.current > 30_000) toast("Photos stuck? Ones kept in iCloud have to download first. Try fewer at a time.", "good", 9000);
    };
    el.addEventListener("cancel", cancelled);
    return () => el.removeEventListener("cancel", cancelled);
  }, []);
  return (
    <>
      <Button tone={tone} className={className} onClick={() => { opened.current = Date.now(); input.current?.click(); }}>{children}</Button>
      {/* Naming .heic here as well makes Safari on a Mac convert every other photo to it first. */}
      <input ref={input} type="file" accept="image/*,video/*,.avi,.mts,.m2ts,.mpg,.mpeg,.mod,.tod,.mkv,.wmv,.3gp,.mxf,.dv" multiple hidden data-testid="import"
        onChange={async (e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (!files.length) return;
          const ids = await importPhotos(files, state.uploads);
          onDone?.(ids);
        }} />
    </>
  );
}

/** Holds a photo's place while it's read and sent. */
export function Arriving({ upload }: { upload: Upload }) {
  if (!upload.url) return <span className="block size-full animate-pulse bg-line" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={upload.url} alt="" className="size-full animate-pulse object-cover" />;
}

/** Photos not yet in any post, or in use as a profile or highlight picture. For friends, that also means only their own unsent uploads plus the shared tray. */
export function useLoose() {
  const { state } = useProof();
  const used = new Set(state.posts.flatMap((p) => [...p.slides, ...p.alternates].map((f) => f.photoId)));
  const covers = new Set(state.highlights.map((h) => h.photoId));
  const offered = new Set(state.suggestions.filter((s) => s.status === "open")
    .flatMap((s) => ("photoIds" in s.action && s.action.type !== "orderSlides" ? s.action.photoIds : [])));
  return state.photos.filter((p) =>
    p.addedBy !== "instagram" && p.id !== state.profile.avatarPhotoId && !covers.has(p.id) && !used.has(p.id)
    && (p.approved || (p.addedBy === state.me.id && !offered.has(p.id))));
}

export function PhotoPicker({ open, onClose, title, confirm, max = 20, exclude, onPick }: {
  open: boolean; onClose: () => void; title: string; confirm: (count: string) => string; max?: number;
  exclude?: Set<string>; onPick: (ids: string[]) => void;
}) {
  const { state } = useProof();
  const [picked, setPicked] = useState<string[]>([]);
  const uploads = useUploads();
  const choices = state.photos.filter((p) => !exclude?.has(p.id) && (p.approved || p.addedBy === state.me.id)
    // Photos already on Instagram can be a profile or highlight picture, but not posted again.
    && (max === 1 || p.addedBy !== "instagram"));
  const toggle = (id: string) => setPicked((now) =>
    now.includes(id) ? now.filter((x) => x !== id) : max === 1 ? [id] : now.length < max ? [...now, id] : now);
  const close = () => { setPicked([]); onClose(); };
  return (
    <Sheet open={open} onClose={close} title={title} tall
      action={<ImportButton tone="plain" onDone={(ids) => setPicked((n) => (max === 1 ? ids.slice(0, 1) : [...n, ...ids].slice(0, max)))}><Plus size={20} />New</ImportButton>}>
      {choices.length + uploads.length === 0 && <p className="quiet py-16 text-center">Nothing here yet. Tap New to bring in a photo or video.</p>}
      <ul className="grid grid-cols-3 gap-2 pb-20">
        {uploads.map((u) => <li key={u.id} className="relative aspect-[3/4] overflow-hidden rounded-(--radius-tile) bg-sunk">
          <Arriving upload={u} /></li>)}
        {choices.map((p) => {
          const n = picked.indexOf(p.id);
          return (
            <li key={p.id}>
              <button type="button" aria-pressed={n >= 0} aria-label={isVideo(p) ? "Video" : "Photo"} onClick={() => toggle(p.id)}
                className={cx("relative block aspect-[3/4] w-full overflow-hidden rounded-(--radius-tile) bg-sunk transition-[scale] duration-200", n >= 0 && "scale-[0.94] ring-3 ring-accent")}>
                <Framed frame={{ photoId: p.id, focusX: 0.5, focusY: 0.5, zoom: 1 }} />
                <VideoMark id={p.id} className="bottom-1.5 left-1.5" />
                {n >= 0 && <span className="num absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-accent text-[13px] font-semibold text-accent-ink">{max === 1 ? <Check size={15} /> : n + 1}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {picked.length > 0 && (
        <div className="sticky bottom-0 flex justify-center">
          <Button tone="solid" className="shadow-[0_8px_24px_rgb(0_0_0/0.22)]" onClick={() => { onPick(picked); close(); }}>{confirm(countOf(picked.map((id) => state.photos.find((p) => p.id === id))))}</Button>
        </div>
      )}
    </Sheet>
  );
}

export const discard = (ids: string[]) => act({ type: "deletePhotos", photoIds: ids });
