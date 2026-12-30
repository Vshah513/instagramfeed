"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { storiesOf, type Post } from "@/lib/optimistic";
import { mute, play, stop, usePlayer } from "@/lib/player";
import { isVideo } from "@/lib/media";
import { photoUrl, useProof } from "@/lib/store";
import { holdFor } from "@/lib/story";
import { setUi, useUi } from "@/lib/ui";
import { Close, Note, Pause, Play, SoundOff, SoundOn } from "../icons";
import { SongSticker } from "../song";
import { Framed, IconButton } from "../ui";

/** Plays one story, or with "all" everything behind the profile ring, the way Instagram does. */
export function StoryPlayer() {
  const { state } = useProof();
  const { story } = useUi();
  if (!story) return null;
  const posts = story === "all" ? storiesOf(state) : state.posts.filter((p) => p.id === story);
  return posts.length ? <Player key={story} posts={posts} /> : null;
}
const close = () => setUi({ story: null });

function Player({ posts }: { posts: Post[] }) {
  const { state, isOwner, photo } = useProof();
  const dialog = useRef<HTMLDialogElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const clip = useRef<HTMLVideoElement>(null);
  const pressed = useRef(0);
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const [silent, setSilent] = useState(false);
  const now = usePlayer();

  const shots = posts.flatMap((post) => post.slides.map((frame, i) => ({ post, frame, i })));
  const count = shots.length;
  const { post, frame, i } = shots[Math.min(at, count - 1)];
  const { song } = post;
  const still = paused || held;
  const seconds = photo.get(frame.photoId)?.seconds;
  const refused = useCallback(() => setSilent(true), []);

  const [round, setRound] = useState(0);
  const go = useCallback((by: number) => {
    // Going back from the first photo starts it over.
    if (at + by < 0) setRound((n) => n + 1);
    else if (at + by >= count) close();
    else setAt(at + by);
  }, [at, count]);

  useEffect(() => {
    const d = dialog.current!;
    if (!d.open) d.showModal();
    // Otherwise the first button takes focus and shows an outline over the photo.
    d.focus();
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = was; d.close(); stop(); };
  }, []);

  // The song carries on across the photos of one story, and changes with the next story.
  const url = song?.preview ?? null;
  useEffect(() => {
    if (!url) stop();
    else if (still || silent) mute();
    else play(url);
  }, [url, still, silent]);

  // Counted by hand rather than with a CSS animation, which reduced-motion settings would end at once.
  const done = useRef(0);
  useEffect(() => { done.current = 0; if (bar.current) bar.current.style.width = "0%"; if (clip.current) clip.current.currentTime = 0; }, [at, round]);
  const hold = holdFor(song, seconds);
  useEffect(() => {
    if (still) return;
    let last = 0, id = 0;
    const step = (t: number) => {
      last ||= t;
      const v = clip.current;
      // A video keeps its own time, so a slow connection doesn't cut it short.
      if (v && !v.error) done.current = v.ended ? hold : v.currentTime * 1000;
      else done.current += Math.min(100, Math.max(0, t - last));
      last = t;
      if (bar.current) bar.current.style.width = `${Math.min(100, (done.current / hold) * 100)}%`;
      if (done.current >= hold) go(1);
      else id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [still, hold, go]);

  const next = shots[at + 1]?.frame.photoId;
  useEffect(() => { if (next) new Image().src = photoUrl(next, "full"); }, [next]);

  const zone = (by: number) => ({
    onPointerDown: () => { pressed.current = Date.now(); setHeld(true); },
    onPointerUp: () => setHeld(false), onPointerCancel: () => setHeld(false), onPointerLeave: () => setHeld(false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    // Letting go after holding to look closer shouldn't also skip ahead. The keyboard has no hold.
    onClick: (e: React.MouseEvent) => { if (e.detail === 0 || Date.now() - pressed.current < 300) go(by); },
  });
  const p = state.profile;
  const sounding = song ? now.on && now.url === url : !silent;

  return (
    <dialog ref={dialog} tabIndex={-1} className="sheet bg-black! outline-none!" aria-label="Story preview" onCancel={(e) => { e.preventDefault(); close(); }}
      onKeyDown={(e) => { const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (by) { e.preventDefault(); go(by); } }}>
      <div className="flex h-full flex-col items-center justify-center gap-3 pt-(--safe-t) pb-[calc(var(--safe-b)+12px)]">
        <div data-story={post.id} data-photo={frame.photoId} className="ig relative min-h-0 w-full overflow-hidden rounded-[14px] bg-black! text-white! select-none"
          style={{ aspectRatio: "9 / 16", maxWidth: "calc((100dvh - var(--safe-t) - var(--safe-b) - 80px) * 0.5625)" }}>
          <Framed key={frame.photoId} frame={frame} size="full" eager alt={`Story ${isVideo(photo.get(frame.photoId)) ? "video" : "photo"} ${i + 1} of ${post.slides.length}`}
            playback={{ playing: !still, muted: silent || !!song, once: true, video: clip, onRefused: refused }} />
          <span aria-hidden="true" className="absolute inset-x-0 top-0 h-32 bg-linear-to-b from-black/55 to-transparent" />
          <button type="button" aria-label="Previous photo" className="photo absolute inset-y-0 left-0 w-1/3 touch-manipulation -outline-offset-3!" {...zone(-1)} />
          <button type="button" aria-label="Next photo" className="photo absolute inset-y-0 right-0 w-2/3 touch-manipulation -outline-offset-3!" {...zone(1)} />
          {song && <span className="pointer-events-none absolute inset-x-0 bottom-[14%] flex justify-center"><SongSticker song={song} /></span>}

          <div className={`pointer-events-none absolute inset-x-0 top-0 p-2.5 transition-opacity ${held ? "opacity-0" : ""}`}>
            <div className="flex gap-1" aria-hidden="true">
              {post.slides.map((s, n) => (
                <span key={s.photoId} className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/35">
                  <span ref={n === i ? bar : undefined} key={n === i ? "now" : "rest"} className="block h-full rounded-full bg-white" style={{ width: n < i ? "100%" : "0%" }} />
                </span>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className="relative block size-8 shrink-0 overflow-hidden rounded-full bg-white/25">{p.avatarPhotoId && <Framed frame={{ photoId: p.avatarPhotoId, focusX: 0.5, focusY: 0.5, zoom: 1 }} eager />}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{p.username}</p>
                {song && <p className="flex items-center gap-1 text-[12px] leading-4"><Note size={12} className="shrink-0" /><span className="truncate">{song.artist} · {song.title}</span></p>}
              </div>
              <div className="pointer-events-auto flex">
                {(song || seconds != null) && <IconButton label={sounding ? "Turn sound off" : "Turn sound on"} onClick={() => {
                  if (sounding) { setSilent(true); return; }
                  setSilent(false); setPaused(false);
                  // Started from the tap itself, which is what phones insist on.
                  if (song) play(song.preview);
                }}>{sounding ? <SoundOn /> : <SoundOff />}</IconButton>}
                <IconButton label={paused ? "Resume" : "Pause"} onClick={() => setPaused(!paused)}>{paused ? <Play /> : <Pause />}</IconButton>
                <IconButton label="Close story" onClick={close}><Close /></IconButton>
              </div>
            </div>
          </div>
        </div>
        <button type="button" className="min-h-11 shrink-0 rounded-full bg-white/15 px-5 text-[15px] font-medium text-white" onClick={() => setUi({ story: null, editing: post.id })}>
          {isOwner ? "Edit story" : "Suggest changes"}</button>
      </div>
    </dialog>
  );
}
