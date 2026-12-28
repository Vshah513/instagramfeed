"use client";
import { useMemo, useState } from "react";
import { feedOf, storiesOf, type Highlight } from "@/lib/optimistic";
import { act, makeId, useProof } from "@/lib/store";
import { setUi, useIgDark, useUi } from "@/lib/ui";
import { Eye, Glyph, Grid as GridIcon, Moon, Play, Plus, Reel, Sun, Tagged } from "../icons";
import { ImportButton } from "../photo-picker";
import { Framed, GridCrop, IconButton, cx } from "../ui";
import { GridImport } from "./grid-import";
import { HighlightEditor } from "./highlight-editor";
import { ProfileEditor } from "./profile-editor";
import { ProfileGrid } from "./grid";

const short = (n: number) =>
  n < 10000 ? n.toLocaleString("en-US") : n < 1e6 ? `${(n / 1000).toFixed(n < 1e5 ? 1 : 0).replace(".0", "")}K` : `${(n / 1e6).toFixed(1).replace(".0", "")}M`;

export function Replica() {
  const { state, isOwner } = useProof();
  const { clean } = useUi();
  const igDark = useIgDark();
  const [editing, setEditing] = useState(false);
  const [highlight, setHighlight] = useState<Highlight | "new" | null>(null);
  const posts = useMemo(() => feedOf(state), [state]);
  const hidden = state.posts.filter((x) => x.hidden);
  const stories = storiesOf(state).length;
  const p = state.profile;
  const planned = posts.filter((x) => x.source === "planned" && x.status !== "posted").length;
  const count = p.postCount !== null ? p.postCount + planned : posts.length;

  return (
    <div className="ig min-h-dvh pt-(--safe-t) pb-[calc(var(--safe-b)+96px)] lg:min-h-full lg:p-0" data-dark={igDark}>
      <header className="flex h-12 items-center gap-1 pr-1 pl-4">
        <p className="min-w-0 flex-1 truncate text-[20px] leading-7 font-bold tracking-[-0.01em]">{p.username || "yourname"}</p>
        <IconButton label={igDark ? "Light mode" : "Dark mode"} onClick={() => setUi({ igDark: !igDark })}>{igDark ? <Sun /> : <Moon />}</IconButton>
        <IconButton label={clean ? "Show planning marks" : "Clean view"} aria-pressed={clean} onClick={() => setUi({ clean: !clean })}
          className={clean ? "bg-(--ig-fill)" : ""}><Eye /></IconButton>
      </header>

      <div className="flex items-center gap-7 px-4 pt-2">
        <button type="button" disabled={!isOwner && !stories} onClick={() => (stories ? setUi({ story: "all" }) : setEditing(true))}
          aria-label={stories ? (stories === 1 ? "Play your planned story" : `Play ${stories} planned stories`) : "Edit profile photo"}
          className={cx("relative grid shrink-0 place-items-center rounded-full", stories ? "-m-1.5 size-[98px] bg-[conic-gradient(from_200deg,#f9a13b,#ee3f5e,#c22ba6,#8a35d8,#ee3f5e,#f9a13b)]" : "size-[86px]")}>
          {stories > 0 && <span className="absolute inset-[2.5px] rounded-full bg-(--ig-bg)" />}
          <span className="relative block size-[86px] overflow-hidden rounded-full bg-(--ig-empty)">
            {p.avatarPhotoId ? <Framed frame={{ photoId: p.avatarPhotoId, focusX: 0.5, focusY: 0.5, zoom: 1 }} eager alt="Profile photo" />
              : <span className="grid size-full place-items-center text-(--ig-dim)">{stories ? <Play /> : <Plus />}</span>}
          </span>
        </button>
        <div className="min-w-0 flex-1">
          {p.name && <p className="mb-1.5 truncate font-semibold">{p.name}</p>}
          <dl className="grid grid-cols-3">
            {([["posts", count], ["followers", p.followers], ["following", p.following]] as const).map(([label, n]) => (
              <div key={label} className="flex flex-col-reverse"><dt className="text-[13px]">{label}</dt><dd className="num text-[16px] font-bold">{short(n)}</dd></div>
            ))}
          </dl>
        </div>
      </div>

      <div className="px-4 pt-3">
        {p.bio && <p className="break-words whitespace-pre-wrap">{p.bio}</p>}
        {p.link && <p className="truncate font-semibold text-(--ig-link)">{p.link.replace(/^https?:\/\//, "")}</p>}
        {!p.bio && !p.link && isOwner && !clean && <button type="button" onClick={() => setEditing(true)} className="min-h-8 text-(--ig-dim)">Add your name, bio and numbers</button>}
        <div className="mt-3 flex gap-1.5">
          <button type="button" disabled={!isOwner} onClick={() => setEditing(true)} className="h-8 flex-1 rounded-[8px] bg-(--ig-fill) font-semibold">Edit profile</button>
          <span aria-hidden="true" className="grid h-8 flex-1 place-items-center rounded-[8px] bg-(--ig-fill) font-semibold">Share profile</span>
        </div>
      </div>

      {(state.highlights.length > 0 || (isOwner && !clean)) && (
        <ul className="hscroll flex gap-4 px-4 pt-5 pb-1" aria-label="Highlights">
          {state.highlights.map((h) => (
            <li key={h.id}>
              <button type="button" disabled={!isOwner} onClick={() => setHighlight(h)} className="block w-[66px] text-center text-[12px]">
                <HighlightIcon h={h} /><span className="mt-1 block truncate">{h.title || "\u00a0"}</span>
              </button>
            </li>
          ))}
          {isOwner && !clean && (
            <li><button type="button" onClick={() => setHighlight("new")} className="block w-[66px] text-center text-[12px]">
              <span className="grid size-[66px] place-items-center rounded-full border border-(--ig-line)"><Plus size={26} /></span><span className="mt-1 block">New</span>
            </button></li>
          )}
        </ul>
      )}

      <div className="mt-3 grid grid-cols-3 text-(--ig-dim)" aria-hidden="true">
        <span className="grid h-11 place-items-center border-b-[1.5px] border-(--ig-ink) text-(--ig-ink)"><GridIcon /></span>
        <span className="grid h-11 place-items-center border-b border-(--ig-line)"><Reel /></span>
        <span className="grid h-11 place-items-center border-b border-(--ig-line)"><Tagged /></span>
      </div>
      <ProfileGrid posts={posts} />

      {isOwner && !clean && hidden.length > 0 && (
        <section aria-label="Hidden posts" className="px-4 pt-6 text-center text-(--ig-dim)">
          <p className="mb-3">{hidden.length === 1 ? "One post is hidden here. Tap it to bring it back." : `${hidden.length} posts are hidden here. Tap one to bring it back.`}</p>
          <ul className="flex flex-wrap justify-center gap-1.5">
            {hidden.map((x) => (
              <li key={x.id}><button type="button" aria-label="Show this post again" onClick={() => void act({ type: "updatePost", postId: x.id, hidden: false })}
                className="relative block h-16 w-12 overflow-hidden rounded-[6px] bg-(--ig-empty) opacity-60">{x.slides[0] && <GridCrop frame={x.slides[0]} ratio={x.ratio} />}</button></li>
            ))}
          </ul>
        </section>
      )}
      {isOwner && !clean && !state.instagram?.connected && (
        <div className="px-4 py-7 text-center text-(--ig-dim)">
          <p className="mx-auto mb-3 max-w-[34ch]">Bring in the posts you&apos;ve already shared, so you can see new ones next to them.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <GridImport className="bg-(--ig-fill)! text-(--ig-ink)!">From screenshots</GridImport>
            <ImportButton className="bg-(--ig-fill)! text-(--ig-ink)!" onDone={async (ids) => {
              if (ids.length) void act({ type: "addPastPosts", posts: ids.slice(0, 300).map((photoId) => ({ id: makeId(), photoId })), ratio: "4:5", before: null });
            }}>From your photos</ImportButton>
          </div>
        </div>
      )}

      <ProfileEditor open={editing} onClose={() => setEditing(false)} />
      <HighlightEditor target={highlight} onClose={() => setHighlight(null)} newId={makeId} />
    </div>
  );
}

export function HighlightIcon({ h }: { h: Pick<Highlight, "kind" | "photoId" | "symbol" | "color"> }) {
  const n = parseInt(h.color.slice(1), 16);
  const light = ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150;
  return (
    <span className="block size-[66px] rounded-full border border-(--ig-line,var(--line)) p-[3px]">
      <span className={cx("relative grid size-full place-items-center overflow-hidden rounded-full", light ? "text-[#1c1c1c]" : "text-white")} style={{ background: h.color }}>
        {h.kind === "photo" && h.photoId && <Framed frame={{ photoId: h.photoId, focusX: 0.5, focusY: 0.5, zoom: 1 }} eager />}
        {h.kind === "symbol" && h.symbol && <Glyph name={h.symbol as Parameters<typeof Glyph>[0]["name"]} />}
      </span>
    </span>
  );
}
