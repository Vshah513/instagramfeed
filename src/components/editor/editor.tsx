"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RATIOS, type Ratio } from "@/lib/actions";
import type { Post } from "@/lib/optimistic";
import { isVideo } from "@/lib/media";
import { act, toast, useProof } from "@/lib/store";
import { setUi, useWide } from "@/lib/ui";
import { Discussion } from "../discussion";
import { Back, Close, Eye, Play, Plus, Swap, Trash } from "../icons";
import { PhotoPicker } from "../photo-picker";
import { SongSection } from "../song";
import { Button, Framed, IconButton, Segmented, Sheet, VideoMark, inputClass } from "../ui";
import { PostIt } from "./post-it";
import { SecondEye } from "./second-eye";
import { SlideStrip } from "./slide-strip";
import { Stage } from "./stage";

export const FOLD = 125;

export function EditorSheet({ post }: { post: Post | undefined }) {
  // Keep the last post while the sheet slides away.
  const last = useRef(post);
  // eslint-disable-next-line react-hooks/refs
  if (post) last.current = post;
  // eslint-disable-next-line react-hooks/refs
  const shown = post ?? last.current;
  return (
    <Sheet open={!!post} onClose={() => setUi({ editing: null })} title={shown?.kind === "story" ? "Story" : "Post"} tall action={shown && <TryOn post={shown} />}>
      {shown && <EditorBody key={shown.id} post={shown} />}
    </Sheet>
  );
}
export function EditorPane({ post }: { post: Post }) {
  return (
    <section aria-label="Post editor" className="pb-16">
      <div className="mt-1 mb-4 flex items-center justify-between">
        <IconButton label="Back to workshop" className="-ml-3" onClick={() => setUi({ editing: null })}><Back /></IconButton>
        <TryOn post={post} />
      </div>
      <EditorBody key={post.id} post={post} />
    </section>
  );
}

/** Sends the cover from wherever it sits in the editor to its place on the grid. */
function TryOn({ post }: { post: Post }) {
  const { isOwner } = useProof();
  const wide = useWide();
  const router = useRouter();
  // On a laptop the profile is already beside you, so only the first try-on is worth a button.
  if (post.status === "idea" ? !isOwner : wide) return null;
  if (post.kind === "story") {
    return <Button tone="solid" className="px-4 whitespace-nowrap" onClick={() => {
      if (post.status === "idea") { void act({ type: "updatePost", postId: post.id, status: "draft" }); toast("Tap the profile photo to play it"); }
      if (!wide) { setUi({ editing: null }); router.push("/feed"); }
    }}>{post.status === "idea" ? "Try it on" : "See it on"}</Button>;
  }
  const go = () => {
    const r = document.querySelector("[data-stage]")!.getBoundingClientRect();
    setUi({
      flight: { postId: post.id, frame: post.slides[0], ratio: post.ratio, from: { left: r.left, top: r.top, width: r.width, height: r.height } },
      editing: wide ? post.id : null, viewing: null,
    });
    if (!wide) router.push("/feed");
    // Let the feed appear first, so the other tiles are seen making room.
    if (post.status === "idea") setTimeout(() => void act({ type: "updatePost", postId: post.id, status: "draft" }), wide ? 0 : 60);
  };
  return <Button tone="solid" className="px-4 whitespace-nowrap" onClick={go}>{post.status === "idea" ? "Try it on" : "See it on"}</Button>;
}

function EditorBody({ post }: { post: Post }) {
  const { photo, isOwner } = useProof();
  const [sel, setSel] = useState(post.slides[0]?.photoId);
  const [adding, setAdding] = useState<"slide" | "alternate" | null>(null);
  const all = [...post.slides, ...post.alternates];
  const current = all.find((f) => f.photoId === sel) ?? post.slides[0];
  if (!current) return null;
  const isAlt = post.alternates.includes(current);
  const isCover = post.slides[0] === current;
  const story = post.kind === "story";

  return (
    <div className="space-y-7">
      <Stage key={current.photoId} postId={post.id} frame={current} photo={photo.get(current.photoId)} ratio={post.ratio} editable={isOwner && !current.fit} />

      <SlideStrip post={post} selected={current.photoId} onSelect={setSel} onAdd={() => setAdding("slide")} />

      <div className="flex flex-wrap items-center gap-2">
        {isOwner && !story && <Segmented className="max-w-52 min-w-36 flex-1" label="Shape" value={post.ratio} options={RATIOS.map((r) => ({ value: r as Ratio, label: r }))}
          onChange={(ratio) => { if (ratio !== "9:16") void act({ type: "updatePost", postId: post.id, ratio }); }} />}
        {isOwner && story && <Segmented className="max-w-52 min-w-36 flex-1" label="Photo size" value={current.fit ? "whole" : "fill"} options={[{ value: "fill", label: "Fill" }, { value: "whole", label: "Whole" }]}
          onChange={(v) => void act({ type: "framePhoto", postId: post.id, photoId: current.photoId, focusX: current.focusX, focusY: current.focusY, zoom: current.zoom, fit: v === "whole" })} />}
        <Button onClick={() => setUi(story ? { story: post.id } : { viewing: post.id })}>{story ? <Play size={18} /> : <Eye size={19} />}{story ? "Play" : "Preview"}</Button>
        {!isCover && !story && <Button onClick={() => void act({ type: "setCover", postId: post.id, photoId: current.photoId })}><Swap size={18} />{isOwner ? "Make cover" : "Suggest as cover"}</Button>}
        {isOwner && (isAlt || post.slides.length > 1) && (
          <IconButton label={`Take this ${isVideo(photo.get(current.photoId)) ? "video" : "photo"} out of the post`} className="bg-sunk" onClick={() => {
            void act({ type: "removeFromPost", postId: post.id, photoId: current.photoId });
            setSel(post.slides.find((s) => s !== current)?.photoId ?? "");
          }}><Trash size={19} /></IconButton>
        )}
      </div>

      <SongSection post={post} />

      {!story && <><SecondEye post={post} onLook={setSel} />

      <section aria-labelledby="covers">
        <h3 id="covers" className="heading">Other covers</h3>
        <p className="quiet mt-0.5 mb-3 text-[14px]">Keep a few options, then swipe between them on the feed.</p>
        <ul className="hscroll -mx-5 flex gap-2 px-5 py-1">
          {post.alternates.map((f) => (
            <li key={f.photoId} className="shrink-0">
              <button type="button" aria-label="Cover option" aria-current={f === current} onClick={() => setSel(f.photoId)}
                className={`relative block h-20 w-16 overflow-hidden rounded-[12px] bg-sunk ${f === current ? "ring-2 ring-accent ring-offset-2 ring-offset-paper" : ""}`}>
                <Framed frame={f} /><VideoMark id={f.photoId} />
              </button>
            </li>
          ))}
          <li><button type="button" onClick={() => setAdding("alternate")} aria-label="Add a cover option" className="grid h-20 w-16 place-items-center rounded-[12px] bg-sunk text-ink2 active:scale-95"><Plus /></button></li>
        </ul>
      </section>

      <Caption post={post} /></>}
      {isOwner && <Notes post={post} />}
      <Discussion post={post} />

      {isOwner && (
        <div className="space-y-3">
        <PostIt post={post} />
        <div className="flex items-center justify-between gap-3">
          {post.status === "posted" ? <p className="flex-1">Marked as posted. <button type="button" className="min-h-11 font-medium text-accent" onClick={() => void act({ type: "updatePost", postId: post.id, status: "ready" })}>Undo</button></p> : <Segmented className="flex-1" label="Status" value={post.status}
            options={[{ value: "idea", label: "Idea" }, { value: "draft", label: story ? "On profile" : "On feed" }, { value: "ready", label: "Ready" }]}
            onChange={(status) => void act({ type: "updatePost", postId: post.id, status })} />}
          <IconButton label={story ? "Delete story" : "Delete post"} className="text-[#b3261e] dark:text-[#ff9b92]" onClick={() => {
            if (!confirm(`Delete this ${post.kind}? Its photos go back to your loose photos.`)) return;
            setUi({ editing: null });
            void act({ type: "deletePost", postId: post.id });
          }}><Trash /></IconButton>
        </div>
        </div>
      )}

      <PhotoPicker open={adding !== null} onClose={() => setAdding(null)} title={adding === "alternate" ? "Cover options" : "Add photos or videos"}
        max={adding === "slide" ? 20 - post.slides.length : 8} exclude={new Set(all.map((f) => f.photoId))}
        confirm={(count) => `${isOwner ? "Add" : "Suggest"} ${count}`}
        onPick={(photoIds) => void act({ type: "addPhotos", postId: post.id, photoIds, role: adding ?? "slide" })} />
    </div>
  );
}

function Caption({ post }: { post: Post }) {
  const { isOwner, state } = useProof();
  const [text, setText] = useState(post.caption);
  const [touched, setTouched] = useState(false);
  const latest = useRef(text);
  useEffect(() => { latest.current = text; }, [text]);
  // Follow changes made elsewhere, such as an accepted suggestion, unless you're mid-edit.
  if (!touched && text !== post.caption) setText(post.caption);

  useEffect(() => {
    if (!isOwner || !touched) return;
    const t = setTimeout(() => {
      void act({ type: "setCaption", postId: post.id, caption: text }).then((r) => { if (r.ok && latest.current === text) setTouched(false); });
    }, 700);
    return () => clearTimeout(t);
  }, [text, touched, isOwner, post.id]);
  // Closing the editor mustn't lose the last few words.
  const unsaved = useRef<string | null>(null);
  useEffect(() => { unsaved.current = isOwner && touched ? text : null; }, [isOwner, touched, text]);
  useEffect(() => () => {
    if (unsaved.current !== null) void act({ type: "setCaption", postId: post.id, caption: unsaved.current });
  }, [post.id]);

  const { snippets } = state.profile;
  const folded = text.length > FOLD || text.includes("\n");
  const cut = text.split("\n")[0].slice(0, FOLD).trimEnd();
  return (
    <section aria-labelledby="caption-h">
      <div className="mb-2 flex items-baseline justify-between">
        <h3 id="caption-h" className="heading">Caption</h3>
        <span className="quiet num text-[13px]">{text.length > 1800 ? `${2200 - text.length} left` : ""}</span>
      </div>
      <textarea aria-labelledby="caption-h" className={inputClass + " min-h-28 resize-none field-sizing-content"} maxLength={2200} value={text}
        placeholder="What does it say?" onChange={(e) => { setText(e.target.value); setTouched(true); }} />
      {folded && <p className="quiet mt-2 text-[14px]">On the feed it stops at “{cut}<span className="text-ink">… more</span>”</p>}
      {isOwner && (
        <div className="hscroll -mx-5 mt-3 flex gap-2 px-5">
          {text.trim() && !snippets.includes(text.trim()) && text.length <= 1000 && <Button className="min-h-10 shrink-0 px-4 text-[14px]" onClick={() => { void act({ type: "updateProfile", snippets: [text.trim(), ...snippets].slice(0, 40) }); toast("Saved to reuse"); }}>Save to reuse</Button>}
          {snippets.map((s) => (
            <span key={s} className="flex shrink-0 items-center rounded-full bg-sunk">
              <button type="button" className="min-h-10 max-w-52 truncate pl-4 text-[14px]" title={s} onClick={() => { setText(text.trim() ? `${text.trimEnd()}\n\n${s}`.slice(0, 2200) : s); setTouched(true); }}>{s.split("\n")[0]}</button>
              <IconButton label="Forget this saved text" className="size-10! text-ink2" onClick={() => void act({ type: "updateProfile", snippets: snippets.filter((x) => x !== s) })}><Close size={14} /></IconButton>
            </span>
          ))}
        </div>
      )}
      {!isOwner && text !== post.caption && (
        <Button className="mt-3" onClick={() => { void act({ type: "setCaption", postId: post.id, caption: text }); setTouched(false); }}>Suggest this caption</Button>
      )}
    </section>
  );
}

function Notes({ post }: { post: Post }) {
  const [text, setText] = useState(post.notes);
  return (
    <section>
      <h3 id="notes-h" className="heading mb-2">Notes</h3>
      <textarea aria-labelledby="notes-h" className={inputClass + " min-h-20 resize-none field-sizing-content"} maxLength={5000} value={text}
        placeholder="Only you can see these" onChange={(e) => setText(e.target.value)}
        onBlur={() => { if (text !== post.notes) void act({ type: "updatePost", postId: post.id, notes: text }); }} />
    </section>
  );
}
