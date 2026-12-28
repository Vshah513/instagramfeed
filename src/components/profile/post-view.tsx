"use client";
import { useRef, useState } from "react";
import type { Post } from "@/lib/optimistic";
import { act, useProof } from "@/lib/store";
import { setUi, useIgDark } from "@/lib/ui";
import { Discussion } from "../discussion";
import { FOLD } from "../editor/editor";
import { Bubble, Heart, Save, Send } from "../icons";
import { Button, Framed, RATIO, Sheet, cx } from "../ui";

export function PostViewer({ post }: { post: Post | undefined }) {
  const last = useRef(post);
  // eslint-disable-next-line react-hooks/refs
  if (post) last.current = post;
  // eslint-disable-next-line react-hooks/refs
  const shown = post ?? last.current;
  return <Sheet open={!!post} onClose={() => setUi({ viewing: null })} title="On the feed" tall>{shown && <Body key={shown.id} post={shown} />}</Sheet>;
}
function Body({ post }: { post: Post }) {
  const { state, isOwner, photo } = useProof();
  const igDark = useIgDark();
  const [slide, setSlide] = useState(0);
  const [more, setMore] = useState(false);
  const p = state.profile;
  const planned = post.source === "planned";
  const first = photo.get(post.slides[0]?.photoId);
  // A synced copy has its own shape; anything planned here keeps the crop you chose.
  const shape = first?.addedBy !== "instagram" ? RATIO[post.ratio] : Math.max(0.75, Math.min(1.91, first.width / first.height));
  const total = Math.max(post.slides.length, post.igSlides ?? 0);
  const long = post.caption.length > FOLD || post.caption.includes("\n");
  const cut = post.caption.split("\n")[0].slice(0, FOLD).trimEnd();
  return (
    <div className="space-y-6">
      <article className="ig -mx-5 pb-3" data-dark={igDark}>
        <header className="flex items-center gap-2.5 px-3 py-2.5">
          <span className="relative block size-8 overflow-hidden rounded-full bg-(--ig-empty)">{p.avatarPhotoId && <Framed frame={{ photoId: p.avatarPhotoId, focusX: 0.5, focusY: 0.5, zoom: 1 }} />}</span>
          <p className="truncate font-semibold">{p.username}</p>
        </header>
        <div className="relative">
          <div className="hscroll flex snap-x snap-mandatory" tabIndex={post.slides.length > 1 ? 0 : undefined} role="group" aria-label="Photos"
            onScroll={(e) => setSlide(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
            {post.slides.map((s, i) => (
              <div key={s.photoId} className="relative w-full shrink-0 snap-center overflow-hidden bg-(--ig-empty)" style={{ aspectRatio: shape }}>
                <Framed frame={s} size="full" eager={i < 2} alt={`Photo ${i + 1} of ${post.slides.length}`} />
              </div>
            ))}
          </div>
          {total > 1 && <span className="num absolute top-3 right-3 rounded-full bg-black/65 px-2.5 py-1 text-[12px] text-white">{slide + 1}/{total}</span>}
        </div>
        <div className="relative flex items-center gap-4 px-3 pt-3 pb-2" aria-hidden="true">
          <Heart size={25} /><Bubble size={24} /><Send size={23} /><Save size={24} className="ml-auto" />
          {post.slides.length > 1 && <span className="absolute inset-x-0 flex justify-center gap-1">{post.slides.map((s, i) => <span key={s.photoId} className={cx("size-1.5 rounded-full", i === slide ? "bg-[#1a8cd8]" : "bg-(--ig-line)")} />)}</span>}
        </div>
        {post.caption && (
          <p className="px-3 break-words whitespace-pre-wrap"><b className="font-semibold">{p.username}</b> {more || !long ? post.caption : <>{cut}<button type="button" className="text-(--ig-dim)" onClick={() => setMore(true)}>… more</button></>}</p>
        )}
      </article>
      <div className="flex flex-wrap gap-2">
        {planned && <Button tone="solid" onClick={() => setUi({ viewing: null, editing: post.id })}>{isOwner ? "Edit post" : "Suggest changes"}</Button>}
        {isOwner && <Button onClick={() => void act({ type: "updatePost", postId: post.id, pinned: !post.pinned })}>{post.pinned ? "Unpin" : "Pin to top"}</Button>}
        {post.permalink && <a href={post.permalink} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-full bg-sunk px-5 text-[15px] font-medium">Open on Instagram</a>}
        {isOwner && !planned && <Button onClick={() => { void act({ type: "updatePost", postId: post.id, hidden: true }); setUi({ viewing: null }); }}>Hide in preview</Button>}
        {isOwner && planned && post.status !== "posted" && <Button onClick={() => { void act({ type: "updatePost", postId: post.id, status: "idea" }); setUi({ viewing: null }); }}>Take off the feed</Button>}
      </div>
      <Discussion post={post} />
    </div>
  );
}
