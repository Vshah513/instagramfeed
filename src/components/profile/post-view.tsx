"use client";
import { useEffect, useRef, useState } from "react";
import type { Post } from "@/lib/optimistic";
import { mute, play, stop, usePlayer } from "@/lib/player";
import { isVideo } from "@/lib/media";
import { act, useProof } from "@/lib/store";
import { setUi, useIgDark } from "@/lib/ui";
import { Discussion } from "../discussion";
import { FOLD } from "../editor/editor";
import { Back, Bubble, Heart, Next, Note, Save, Send, SoundOff, SoundOn } from "../icons";
import { Button, Framed, IconButton, RATIO, Sheet, cx } from "../ui";

export function PostViewer({ post }: { post: Post | undefined }) {
  const last = useRef(post);
  // eslint-disable-next-line react-hooks/refs
  if (post) last.current = post;
  // eslint-disable-next-line react-hooks/refs
  const shown = post ?? last.current;
  return <Sheet open={!!post} onClose={() => setUi({ viewing: null })} title={shown?.status === "idea" ? "Preview" : "On the feed"} tall>{shown && <Body key={shown.id} post={shown} />}</Sheet>;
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
  const strip = useRef<HTMLDivElement>(null);
  const turn = (by: number) => strip.current?.scrollBy({ left: by * strip.current.clientWidth, behavior: "smooth" });
  const { song } = post;
  const now = usePlayer();
  const [loud, setLoud] = useState(false);
  const filming = isVideo(photo.get(post.slides[slide]?.photoId));
  // A song plays over the post, so its videos stay quiet.
  const sounding = song ? now.on && now.url === song.preview : loud;
  const clip = song?.preview;
  useEffect(() => { if (!clip) return; play(clip); return stop; }, [clip]);
  const cut = post.caption.split("\n")[0].slice(0, FOLD).trimEnd();
  return (
    <div className="space-y-6">
      <article className="ig -mx-5 pb-3" data-dark={igDark}>
        <header className="flex items-center gap-2.5 px-3 py-2.5">
          <span className="relative block size-8 overflow-hidden rounded-full bg-(--ig-empty)">{p.avatarPhotoId && <Framed frame={{ photoId: p.avatarPhotoId, focusX: 0.5, focusY: 0.5, zoom: 1 }} />}</span>
          <div className="min-w-0"><p className="truncate font-semibold">{p.username}</p>
            {song && <p className="flex items-center gap-1 text-[12px] leading-4"><Note size={12} className="shrink-0" /><span className="truncate">{song.artist} · {song.title}</span></p>}</div>
        </header>
        <div className="group relative">
          <div ref={strip} className="hscroll flex snap-x snap-mandatory" tabIndex={post.slides.length > 1 ? 0 : undefined} role="group" aria-label="Photos"
            onScroll={(e) => setSlide(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
            {post.slides.map((s, i) => (
              <div key={s.photoId} className="relative w-full shrink-0 snap-center overflow-hidden bg-(--ig-empty)" style={{ aspectRatio: shape }}>
                <Framed frame={s} size="full" eager={i < 2} alt={`${isVideo(photo.get(s.photoId)) ? "Video" : "Photo"} ${i + 1} of ${post.slides.length}`}
                  playback={{ playing: i === slide, muted: !!song || !loud || i !== slide }} />
              </div>
            ))}
          </div>
          {total > 1 && <span className="num absolute top-3 right-3 rounded-full bg-black/65 px-2.5 py-1 text-[12px] text-white">{slide + 1}/{total}</span>}
          {/* A mouse can't swipe, so it gets arrows. */}
          {slide > 0 && <IconButton label="Previous photo" className="absolute top-1/2 left-2 hidden! size-8! -translate-y-1/2 bg-white/85 text-black pointer-fine:grid!" onClick={() => turn(-1)}><Back size={16} /></IconButton>}
          {slide < post.slides.length - 1 && <IconButton label="Next photo" className="absolute top-1/2 right-2 hidden! size-8! -translate-y-1/2 bg-white/85 text-black pointer-fine:grid!" onClick={() => turn(1)}><Next size={16} /></IconButton>}
          {(song || filming) && <IconButton label={sounding ? "Turn sound off" : "Turn sound on"} className="absolute right-1.5 bottom-1.5" onClick={() => (!song ? setLoud(!loud) : sounding ? mute() : play(song.preview))}>
            <span className="grid size-7 place-items-center rounded-full bg-black/65 text-white">{sounding ? <SoundOn size={15} /> : <SoundOff size={15} />}</span></IconButton>}
        </div>
        <div className="relative flex items-center gap-4 px-3 pt-3 pb-2" aria-hidden="true">
          <Heart size={25} /><Bubble size={24} /><Send size={23} /><Save size={24} className="ml-auto" />
          {post.slides.length > 1 && <Dots n={post.slides.length} at={slide} />}
        </div>
        {post.caption && (
          <p className="px-3 break-words whitespace-pre-wrap"><b className="font-semibold">{p.username}</b> {more || !long ? post.caption : <>{cut}<button type="button" className="text-(--ig-dim)" onClick={() => setMore(true)}>… more</button></>}</p>
        )}
      </article>
      <div className="flex flex-wrap gap-2">
        {planned && <Button tone="solid" onClick={() => setUi({ viewing: null, editing: post.id })}>{isOwner ? "Edit post" : "Suggest changes"}</Button>}
        {isOwner && post.status !== "idea" && <Button onClick={() => void act({ type: "updatePost", postId: post.id, pinned: !post.pinned })}>{post.pinned ? "Unpin" : "Pin to top"}</Button>}
        {post.permalink && <a href={post.permalink} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-full bg-sunk px-5 text-[15px] font-medium">Open on Instagram</a>}
        {isOwner && !planned && <Button onClick={() => { void act({ type: "updatePost", postId: post.id, hidden: true }); setUi({ viewing: null }); }}>Hide in preview</Button>}
        {isOwner && planned && post.status !== "posted" && post.status !== "idea" && <Button onClick={() => { void act({ type: "updatePost", postId: post.id, status: "idea" }); setUi({ viewing: null }); }}>Take off the feed</Button>}
      </div>
      <Discussion post={post} />
    </div>
  );
}

/** Only five dots show at once, and the outer ones shrink when there are more that way. */
function Dots({ n, at }: { n: number; at: number }) {
  const from = Math.max(0, Math.min(at - 2, n - 5));
  return (
    <span className="absolute inset-x-0 flex items-center justify-center gap-1">
      {Array.from({ length: Math.min(5, n) }, (_, k) => from + k).map((i) => (
        <span key={i} className={cx("size-1.5 rounded-full transition-[scale,background-color]", i === at ? "bg-[#1a8cd8]" : "bg-(--ig-line)",
          ((i === from && from > 0) || (i === from + 4 && from + 5 < n)) && "scale-60")} />
      ))}
    </span>
  );
}
