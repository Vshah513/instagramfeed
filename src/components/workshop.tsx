"use client";
import {
  DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors,
} from "@dnd-kit/core";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import type { Photo, Post } from "@/lib/optimistic";
import { act, makeId, useProof } from "@/lib/store";
import { buzz, setUi, useUi } from "@/lib/ui";
import { useUploads } from "@/lib/uploads";
import { Bubble, Check, Close, Plus, Stack, Trash } from "./icons";
import { ImportButton, discard, useLoose } from "./photo-picker";
import { Button, Framed, IconButton, RATIO, cx, stiff } from "./ui";

export const STATUS_LABEL = { idea: "Idea", draft: "On the feed", ready: "Ready", posted: "Posted" } as const;

export function Workshop() {
  const { state, isOwner } = useProof();
  const loose = useLoose();
  const uploads = useUploads();
  const [picked, setPicked] = useState<string[]>([]);
  const [dragging, setDragging] = useState<string | null>(null);
  const planned = state.posts.filter((p) => p.source === "planned" && p.status !== "posted");
  const live = picked.filter((id) => loose.some((p) => p.id === id));
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );
  const start = async (groups: string[][]) => {
    setPicked([]);
    const ids = groups.map(() => makeId());
    const jobs = groups.map((photoIds, i) => act({ type: "createPost", id: ids[i], photoIds, caption: "" }));
    if (groups.length === 1 && isOwner && (await jobs[0]).ok) setUi({ editing: ids[0] });
  };
  const empty = !planned.length && !loose.length && !uploads.length;

  return (
    <DndContext id="workshop" sensors={sensors} collisionDetection={pointerWithin}
      onDragStart={(e) => { setDragging(String(e.active.id)); buzz(); }}
      onDragCancel={() => setDragging(null)}
      onDragEnd={(e) => {
        setDragging(null);
        if (!e.over) return;
        const id = String(e.active.id);
        const ids = live.includes(id) ? live : [id];
        void act({ type: "addPhotos", postId: String(e.over.id), photoIds: ids, role: "slide" });
        setPicked([]); buzz(14);
      }}>
      <header className="flex min-h-11 items-center justify-between gap-4 pt-2 pb-6">
        <h1 className="title">Workshop</h1>
        {!empty && <ImportButton className="bg-surface/70! backdrop-blur-md"><Plus size={19} />Photos</ImportButton>}
      </header>

      {empty && (
        <div className="grid min-h-[58dvh] content-center justify-items-start gap-6">
          <p className="max-w-[17ch] text-[clamp(1.6rem,6.4vw,2.1rem)] leading-[1.12] font-medium tracking-[-0.035em]">
            {isOwner ? "Bring in a few photos you might post." : "Nothing here yet. Got a photo that would fit?"}
          </p>
          <ImportButton tone="solid"><Plus size={19} />Choose photos</ImportButton>
          <p className="quiet hidden lg:block">You can also drop them anywhere on this page.</p>
        </div>
      )}

      {planned.length > 0 && (
        <section aria-label="Posts" className="columns-2 gap-3 xl:columns-3 [&>*]:mb-5 [&>*]:break-inside-avoid">
          {planned.map((p) => <PostCard key={p.id} post={p} hot={dragging !== null} />)}
        </section>
      )}

      {(loose.length > 0 || uploads.length > 0) && (
        <section aria-labelledby="loose" className="pt-6">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 id="loose" className="heading">Loose photos</h2>
            <p className="quiet text-[14px]">{live.length ? `${live.length} picked` : "Tap to pick"}</p>
          </div>
          <ul className="grid grid-cols-4 gap-1.5 xl:grid-cols-6">
            {uploads.map((u) => (
              <li key={u.id} className="relative aspect-square overflow-hidden rounded-[10px] bg-sunk">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u.url} alt="Adding" className="size-full animate-pulse object-cover" />
              </li>
            ))}
            {loose.map((p) => (
              <LoosePhoto key={p.id} photo={p} order={live.indexOf(p.id)}
                onToggle={() => setPicked((n) => (n.includes(p.id) ? n.filter((x) => x !== p.id) : [...n, p.id]))} />
            ))}
          </ul>
        </section>
      )}

      <AnimatePresence>
        {live.length > 0 && (
          <motion.div initial={{ y: 90, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 90, opacity: 0 }} transition={stiff}
            className="fixed inset-x-0 bottom-[calc(var(--safe-b)+84px)] z-20 flex justify-center px-4 lg:absolute lg:bottom-6">
            <div className="flex items-center gap-1 rounded-full bg-surface p-1.5 shadow-[0_8px_30px_rgb(0_0_0/0.2)]">
              <IconButton label="Clear" onClick={() => setPicked([])}><Close size={19} /></IconButton>
              {isOwner && <IconButton label="Delete picked photos" onClick={() => {
                if (confirm(live.length === 1 ? "Delete this photo?" : `Delete ${live.length} photos?`)) { void discard(live); setPicked([]); }
              }}><Trash size={19} /></IconButton>}
              {live.length > 1 && live.length <= 12 && <Button className="px-4" onClick={() => start(live.map((id) => [id]))}>{live.length} posts</Button>}
              <Button tone="solid" disabled={live.length > 20} onClick={() => start([live])}>
                {isOwner ? (live.length > 1 ? "One carousel" : "Make a post") : "Suggest as a post"}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <DragOverlay dropAnimation={null}>
        {dragging && <div className="relative aspect-square w-24 rotate-2 overflow-hidden rounded-[12px] shadow-[0_16px_40px_rgb(0_0_0/0.35)]">
          <Framed frame={{ photoId: dragging, focusX: 0.5, focusY: 0.5, zoom: 1 }} />
        </div>}
      </DragOverlay>
    </DndContext>
  );
}

function PostCard({ post, hot }: { post: Post; hot: boolean }) {
  const { state } = useProof();
  const { editing } = useUi();
  const { setNodeRef, isOver } = useDroppable({ id: post.id });
  const waiting = state.suggestions.filter((s) => s.postId === post.id && s.status === "open").length;
  const talk = post.comments.length + waiting;
  return (
    <article ref={setNodeRef} className={cx("transition-[scale] duration-200", isOver && "scale-[0.96]")}>
      <button type="button" onClick={() => setUi({ editing: post.id })} data-post={post.id} className="block w-full text-left"
        aria-label={`Open post: ${post.caption.split("\n")[0] || "no caption"}, ${STATUS_LABEL[post.status]}`}>
        <span className={cx("settle relative block overflow-hidden rounded-(--radius-card) bg-sunk transition-shadow",
          (isOver || editing === post.id) && "ring-3 ring-accent", hot && !isOver && "ring-1 ring-line")} style={{ aspectRatio: RATIO[post.ratio] }}>
          {post.slides[0] && <Framed frame={post.slides[0]} />}
          {post.slides.length > 1 && <Stack size={20} className="absolute top-3 right-3 text-white drop-shadow-[0_1px_3px_rgb(0_0_0/0.5)]" />}
        </span>
        <span className="mt-2.5 block px-1">
          <span className={cx("line-clamp-2 text-[14px] leading-snug", post.caption ? "text-ink" : "quiet")}>{post.caption.split("\n")[0] || "No caption yet"}</span>
          <span className="quiet mt-1 flex items-center gap-2 text-[13px]">
            <span className={cx("inline-flex items-center gap-1", post.status === "ready" && "font-medium text-accent")}>
              {post.status === "ready" && <Check size={14} />}{STATUS_LABEL[post.status]}
            </span>
            {talk > 0 && <span className="num inline-flex items-center gap-1"><Bubble size={14} />{talk}</span>}
          </span>
        </span>
      </button>
    </article>
  );
}

function LoosePhoto({ photo, order, onToggle }: { photo: Photo; order: number; onToggle: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: photo.id });
  const on = order >= 0;
  return (
    <li>
      <button ref={setNodeRef} type="button" {...attributes} {...listeners} role="button" aria-pressed={on} aria-label="Loose photo" onClick={onToggle}
        className={cx("photo settle relative block aspect-square w-full overflow-hidden rounded-[10px] bg-sunk transition-[transform,opacity] duration-200", on && "scale-[0.92] ring-3 ring-accent", isDragging && "opacity-30")}>
        <Framed frame={{ photoId: photo.id, focusX: 0.5, focusY: 0.5, zoom: 1 }} />
        {on && <span className="num absolute top-1.5 right-1.5 grid size-5.5 place-items-center rounded-full bg-accent text-[12px] font-semibold text-accent-ink">{order + 1}</span>}
      </button>
    </li>
  );
}
