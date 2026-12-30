"use client";
import { useEffect, useState } from "react";
import type { Post } from "@/lib/optimistic";
import { countOf, isVideo } from "@/lib/media";
import { act, toast, useProof } from "@/lib/store";
import { Check } from "../icons";
import { SongCard } from "../song";
import { Button, Framed, RATIO, Sheet, VideoMark } from "../ui";

export function PostIt({ post }: { post: Post }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button tone={post.status === "ready" ? "solid" : "soft"} className="w-full" onClick={() => setOpen(true)}>Post it</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Post it">{open && <Body post={post} onClose={() => setOpen(false)} />}</Sheet>
    </>
  );
}

function Body({ post, onClose }: { post: Post; onClose: () => void }) {
  const [files, setFiles] = useState<File[] | null>(null);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sent, setSent] = useState(false);
  // Phones only open the share sheet straight from a tap, so the photos are made ready beforehand.
  const { photo } = useProof();
  const [first] = useState({ post, photo });
  const story = post.kind === "story";
  useEffect(() => {
    let live = true;
    void import("@/lib/render").then((m) => m.renderPost(first.post, (id) => first.photo.get(id)))
      .then((f) => { if (live) setFiles(f); }).catch(() => { if (live) setError(true); });
    return () => { live = false; };
  }, [first]);

  const share = !!files && matchMedia("(pointer: coarse)").matches && !!navigator.canShare?.({ files });
  const n = post.slides.length, shots = post.slides.map((s) => photo.get(s.photoId)), count = countOf(shots);
  const copy = () => navigator.clipboard.writeText(post.caption).then(() => setCopied(true), () => toast("Couldn't copy the caption.", "bad"));
  const send = async () => {
    if (!files) return;
    if (post.caption && !copied) void copy();
    if (share) {
      try { await navigator.share({ files }); } catch (e) { if ((e as Error).name !== "AbortError") toast("Sharing didn't open. Try again.", "bad"); return; }
    } else {
      for (const f of files) {
        const url = URL.createObjectURL(f);
        const a = Object.assign(document.createElement("a"), { href: url, download: f.name });
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        await new Promise((r) => setTimeout(r, 250));
      }
    }
    setSent(true);
  };

  return (
    <div className="space-y-6">
      <ul className="hscroll -mx-5 flex gap-2 px-5">
        {post.slides.map((s) => <li key={s.photoId} className="relative h-44 shrink-0 overflow-hidden rounded-(--radius-tile) bg-sunk" style={{ aspectRatio: RATIO[post.ratio] }}><Framed frame={s} /><VideoMark id={s.photoId} className="bottom-2 left-2" /></li>)}
      </ul>
      {story ? null : post.caption ? (
        <div className="flex items-start gap-3">
          <p className="line-clamp-3 min-w-0 flex-1 whitespace-pre-wrap">{post.caption}</p>
          <Button className="min-h-10 px-4 text-[14px]" onClick={copy}>{copied ? <><Check size={16} />Copied</> : "Copy caption"}</Button>
        </div>
      ) : <p className="quiet">This post has no caption yet.</p>}
      {post.song && (
        <div className="space-y-3">
          <SongCard song={post.song} />
          <p>{post.song.part && <>Use this part: {post.song.part}. </>}Songs can&apos;t be sent along, so search for it under {story ? "Music in the story stickers" : "Add music"} in Instagram.</p>
        </div>
      )}
      {error ? <p role="alert">The {count.split(" ")[1]} couldn&apos;t be prepared. Close this and try again.</p> : sent ? (
        <div className="space-y-3">
          <p>Once it&apos;s up on Instagram, mark it here so it stops counting as planned.</p>
          <Button tone="solid" className="w-full" onClick={() => { void act({ type: "updatePost", postId: post.id, status: "posted" }); toast("Marked as posted"); onClose(); }}>It&apos;s posted</Button>
          <Button className="w-full" onClick={send}>{share ? "Open sharing again" : "Download again"}</Button>
        </div>
      ) : (
        <>
          <Button tone="solid" className="w-full" disabled={!files} onClick={send}>
            {!files ? "Getting it ready…" : share ? "Share to Instagram" : `Download ${n > 1 ? count : count.split(" ")[1]}`}
          </Button>
          <p className="quiet text-[14px]">{story ? (share || !files ? "Pick Instagram, then choose Story." : "Send these to your phone, since stories are posted from the app.") : share || !files ? "Pick Instagram, then paste the caption. It's copied for you." : "Then upload at instagram.com and paste the caption. It's copied for you."}{n > 1 && " They're numbered in order."}{shots.some(isVideo) && " Videos go at their full size, so set their crop in Instagram."}</p>
        </>
      )}
    </div>
  );
}
