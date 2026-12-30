"use client";
import {
  DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useLayoutEffect, useRef, useState } from "react";
import { dropIndex, type Post } from "@/lib/optimistic";
import { isVideo } from "@/lib/media";
import { act, useProof } from "@/lib/store";
import { buzz, setUi, useUi } from "@/lib/ui";
import { Bubble, Check, Pin, Reel, Stack } from "../icons";
import { Button, GridCrop, cx } from "../ui";

export function ProfileGrid({ posts }: { posts: Post[] }) {
  const { state } = useProof();
  const { clean } = useUi();
  const box = useRef<HTMLUListElement>(null);
  const spots = useRef(new Map<string, [number, number]>());
  const dropped = useRef(false);
  const key = posts.map((p) => p.id).join();
  const movable = posts.filter((p) => p.source === "planned" && !p.pinned).map((p) => p.id);

  // When the order changes by itself, tiles glide to their new places instead of jumping.
  useLayoutEffect(() => {
    const before = spots.current;
    const after = new Map<string, [number, number]>();
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.current?.querySelectorAll<HTMLElement>(":scope > [data-tile]").forEach((el) => {
      const id = el.dataset.tile!;
      after.set(id, [el.offsetLeft, el.offsetTop]);
      const was = before.get(id);
      if (!before.size || dropped.current || calm || !was) return;
      const dx = was[0] - el.offsetLeft, dy = was[1] - el.offsetTop;
      if (dx || dy) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 520, easing: "cubic-bezier(0.2, 0, 0, 1)" });
    });
    spots.current = after;
    dropped.current = false;
  }, [key]);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 240, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  if (!posts.length) {
    return (
      <div className="relative">
        <ul className="grid grid-cols-3 gap-px" aria-hidden="true">
          {Array.from({ length: 9 }, (_, i) => <li key={i} className="aspect-[3/4] bg-(--ig-empty)" />)}
        </ul>
        <p className="absolute inset-x-8 top-[18%] text-center text-[15px] text-(--ig-dim)">
          Your grid starts here. Open a post in the workshop and tap Try it on.
        </p>
      </div>
    );
  }
  return (
    <DndContext id="grid" sensors={sensors} collisionDetection={closestCenter} onDragStart={() => buzz()}
      onDragEnd={({ active, over }) => {
        if (!over || active.id === over.id) return;
        const id = String(active.id);
        const after = arrayMove(movable, movable.indexOf(id), movable.indexOf(String(over.id)));
        const all = state.posts.filter((p) => p.source === "planned").map((p) => p.id);
        dropped.current = true;
        buzz(14);
        void act({ type: "movePost", postId: id, index: dropIndex(all, after, id) });
      }}>
      <SortableContext items={movable} strategy={rectSortingStrategy}>
        <ul ref={box} className="relative grid grid-cols-3 gap-px" aria-label="Posts">
          {posts.map((p, i) => <Tile key={p.id} post={p} clean={clean} index={i} fixed={!movable.includes(p.id)} />)}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function Tile({ post, clean, index, fixed }: { post: Post; clean: boolean; index: number; fixed: boolean }) {
  const { state, isOwner, photo } = useProof();
  const { flight } = useUi();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: post.id, disabled: fixed });
  const options = post.source === "planned" ? [post.slides[0], ...post.alternates] : [post.slides[0]];
  const [turn, setTurn] = useState(0);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const at = turn % options.length;
  const frame = options[at];
  const landing = flight?.postId === post.id;
  const waiting = state.suggestions.filter((s) => s.postId === post.id && s.status === "open").length;
  const planned = post.source === "planned" && post.status !== "posted";
  if (!frame) return null;

  return (
    <li ref={setNodeRef} data-tile={post.id} style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cx("relative aspect-[3/4]", isDragging && "z-10")}>
      <button type="button" {...attributes} {...listeners}
        aria-label={`Post ${index + 1}${planned ? ", planned" : ""}${post.caption ? `: ${post.caption.split("\n")[0].slice(0, 60)}` : ""}`}
        className={cx("photo relative block size-full overflow-hidden bg-(--ig-empty) transition-[scale,box-shadow,border-radius] duration-200",
          options.length > 1 && "touch-pan-y", isDragging && "scale-[1.06] rounded-[10px] shadow-[0_18px_44px_rgb(0_0_0/0.4)]")}
        onPointerDownCapture={(e) => { swipe.current = { x: e.clientX, y: e.clientY }; swiped.current = false; }}
        onPointerUp={(e) => {
          const s = swipe.current;
          swipe.current = null;
          if (!s || isDragging || options.length < 2 || e.pointerType === "mouse") return;
          const dx = e.clientX - s.x;
          if (Math.abs(dx) > 24 && Math.abs(dx) > Math.abs(e.clientY - s.y) * 1.4) {
            swiped.current = true; buzz();
            setTurn((t) => (t + (dx < 0 ? 1 : options.length - 1)) % options.length);
          }
        }}
        onClick={() => { if (!swiped.current && !isDragging) setUi({ viewing: post.id }); }}>
        <span className={cx("absolute inset-0", landing && "opacity-0")}>
          <span key={frame.photoId} className={cx("absolute inset-0 overflow-hidden", turn > 0 && "settle")}><GridCrop frame={frame} ratio={post.ratio} eager={index < 12} /></span>
          {post.pinned && <Pin size={17} className="absolute top-2 right-2 fill-white text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.5)]" />}
          {!post.pinned && Math.max(post.slides.length, post.igSlides ?? 0) > 1 && <Stack size={18} className="absolute top-2 right-2 text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.5)]" />}
          {!post.pinned && Math.max(post.slides.length, post.igSlides ?? 0) <= 1 && isVideo(photo.get(frame.photoId)) && <Reel size={18} data-video className="absolute top-2 right-2 text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.5)]" />}
          {!clean && planned && (
            <span className="absolute bottom-2 left-2 flex items-center gap-1">
              <span className="grid size-5 place-items-center rounded-full bg-accent text-accent-ink ring-2 ring-white/90">{post.status === "ready" && <Check size={12} strokeWidth={3} />}</span>
              {waiting > 0 && <span className="num flex h-5 items-center gap-0.5 rounded-full bg-white/95 px-1.5 text-[11px] font-semibold text-black"><Bubble size={11} />{waiting}</span>}
            </span>
          )}
          {!clean && options.length > 1 && (
            <span className="absolute right-2 bottom-2.5 flex gap-1" aria-hidden="true">
              {options.map((o, i) => <span key={o.photoId} className={cx("size-1.5 rounded-full shadow-[0_0_2px_rgb(0_0_0/0.5)]", i === at ? "bg-white" : "bg-white/45")} />)}
            </span>
          )}
        </span>
      </button>
      {options.length > 1 && !isDragging && !clean && (
        <button type="button" aria-label="Show the next cover option" onClick={() => setTurn((t) => t + 1)}
          className="absolute right-0 bottom-0 hidden h-9 w-14 lg:block" />
      )}
      {at > 0 && !clean && (
        <Button tone="solid" className="absolute inset-x-1.5 top-1.5 min-h-8! px-2! text-[12px]!"
          onClick={() => { void act({ type: "setCover", postId: post.id, photoId: frame.photoId }); setTurn(0); }}>
          {isOwner ? "Keep this" : "Suggest this"}
        </Button>
      )}
    </li>
  );
}
