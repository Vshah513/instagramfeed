"use client";
import { useState } from "react";
import type { Suggestible } from "@/lib/actions";
import { feedOf, predict, type Post, type Suggestion } from "@/lib/optimistic";
import type { State } from "@/lib/state";
import { act, toast, useProof } from "@/lib/store";
import { setUi } from "@/lib/ui";
import { Link as LinkIcon, Plus } from "./icons";
import { ago } from "@/lib/ago";
import { InstallHint, Settings, SignOut } from "./settings";
import { SongCard } from "./song";
import { Button, Field, Framed, GridCrop, Sheet, cx, inputClass } from "./ui";

export function describe(a: Suggestible): string {
  switch (a.type) {
    case "createPost": return a.kind === "story" ? "a new story" : a.photoIds.length > 1 ? `a new post with ${a.photoIds.length} photos` : "a new post";
    case "addPhotos": return a.role === "alternate" ? "another cover option" : a.photoIds.length > 1 ? `adding ${a.photoIds.length} photos` : "adding a photo";
    case "setCover": return "a different cover";
    case "orderSlides": return "a new photo order";
    case "setCaption": return "a caption";
    case "setSong": return a.song ? `the song “${a.song.title}”` : "no song";
    case "movePost": return "a new spot in the grid";
  }
}

export function People() {
  const { state, isOwner } = useProof();
  const open = state.suggestions.filter((s) => s.status === "open");
  if (!isOwner) return <MyIdeas />;
  return (
    <>
      <header className="flex min-h-11 items-center justify-between gap-4 pt-2 pb-6"><h1 className="title">People</h1><Invite /></header>
      {open.length > 0 && (
        <section aria-labelledby="review" className="mb-10">
          <h2 id="review" className="heading mb-4">{open.length === 1 ? "One suggestion to look at" : `${open.length} suggestions to look at`}</h2>
          <ul className="space-y-8">{open.map((s) => <Review key={s.id} s={s} state={state} />)}</ul>
        </section>
      )}
      {state.people.length === 0 ? (
        <p className="max-w-[20ch] pt-[8dvh] text-[clamp(1.6rem,6.4vw,2.1rem)] leading-[1.12] font-medium tracking-[-0.035em]">Ask someone whose eye you trust.</p>
      ) : (
        <section aria-labelledby="who">
          <h2 id="who" className="heading mb-2">Who&apos;s in</h2>
          <ul className="divide-y divide-line">{state.people.map((p) => <Person key={p.id} p={p} />)}</ul>
        </section>
      )}
      <Settings />
    </>
  );
}

function Review({ s, state }: { s: Suggestion; state: State }) {
  const { who } = useProof();
  const a = s.action;
  // Ideas aren't on the grid yet, so preview a new post as if it had been tried on.
  const after = predict(state, a);
  const id = a.type === "createPost" ? a.id : a.postId;
  const shown = (st: State): State => (a.type === "createPost" ? { ...st, posts: st.posts.map((p) => (p.id === id ? { ...p, status: "draft" as const } : p)) } : st);
  const before = state.posts.find((p) => p.id === id);
  const then = after.posts.find((p) => p.id === id);
  const onGrid = (a.type === "createPost" && a.kind !== "story") || a.type === "movePost" || (a.type === "setCover" && before?.status !== "idea");
  return (
    <li className="rounded-(--radius-card) bg-surface p-4">
      <p><b className="font-semibold">{who(s.personId)}</b> suggests {describe(a)}</p>
      {s.note && <p className="quiet mt-1">“{s.note}”</p>}
      <div className="mt-4 grid grid-cols-2 gap-3">
        {a.type === "setCaption" ? (
          <><Side label="Now"><p className="quiet line-clamp-6 text-[14px] whitespace-pre-wrap">{before?.caption || "No caption"}</p></Side>
            <Side label="Suggested"><p className="line-clamp-6 text-[14px] whitespace-pre-wrap">{a.caption || "No caption"}</p></Side></>
        ) : a.type === "setSong" ? (
          <div className="col-span-2 space-y-3">{a.song && <SongCard song={a.song} />}<p className="quiet text-[14px]">{before?.song ? `Instead of ${before.song.title} by ${before.song.artist}` : "There's no song on it yet"}</p></div>
        ) : onGrid ? (
          <><Side label="Now"><MiniGrid posts={feedOf(state)} focus={id} /></Side><Side label="Suggested"><MiniGrid posts={feedOf(shown(after))} focus={id} /></Side></>
        ) : (
          <><Side label="Now">{!before ? <p className="quiet text-[14px]">Not there yet</p> : <MiniSlides post={before} alt={a.type === "addPhotos" && a.role === "alternate"} />}</Side>
            <Side label="Suggested">{then && <MiniSlides post={then} alt={a.type === "addPhotos" && a.role === "alternate"} fresh={a.type === "addPhotos" ? a.photoIds : []} />}</Side></>
        )}
      </div>
      <div className="mt-4 flex gap-2">
        <Button tone="solid" className="flex-1" onClick={async () => { if ((await act({ type: "decide", suggestionId: s.id, accept: true })).ok) toast("Accepted"); }}>Accept</Button>
        <Button className="flex-1" onClick={() => void act({ type: "decide", suggestionId: s.id, accept: false })}>Pass</Button>
        {before && <Button tone="plain" onClick={() => setUi({ editing: id })}>Open</Button>}
      </div>
    </li>
  );
}
function Side({ label, children }: { label: string; children: React.ReactNode }) {
  return <figure className="min-w-0"><figcaption className="quiet mb-1.5 text-[13px]">{label}</figcaption>{children}</figure>;
}
function MiniGrid({ posts, focus }: { posts: Post[]; focus: string }) {
  const at = Math.max(0, posts.findIndex((p) => p.id === focus));
  const from = Math.max(0, Math.floor(at / 3) - 1) * 3;
  const tiles = posts.slice(from, from + 9);
  return (
    <div className="grid grid-cols-3 gap-px overflow-hidden rounded-[12px]">
      {Array.from({ length: 9 }, (_, i) => tiles[i]).map((p, i) => (
        <span key={p?.id ?? i} className={cx("relative aspect-[3/4] overflow-hidden bg-sunk", p && p.id !== focus && "opacity-55")}>
          {p?.slides[0] && <GridCrop frame={p.slides[0]} ratio={p.ratio} />}
          {p?.id === focus && <span className="absolute inset-0 ring-3 ring-accent ring-inset" />}
        </span>
      ))}
    </div>
  );
}
function MiniSlides({ post, alt, fresh = [] }: { post: Post; alt?: boolean; fresh?: string[] }) {
  const frames = alt ? [post.slides[0], ...post.alternates] : post.slides;
  return (
    <div className="grid grid-cols-3 gap-1">
      {frames.slice(0, 9).map((f) => <span key={f.photoId} className={cx("relative aspect-[3/4] overflow-hidden rounded-[8px] bg-sunk", fresh.includes(f.photoId) && "ring-2 ring-accent")}><Framed frame={f} /></span>)}
    </div>
  );
}

async function shareLink(name: string, token: string) {
  const url = `${location.origin}/join/${token}`;
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) { await navigator.share({ title: "Proof", text: `${name}, help me pick my next post`, url }); return; }
  } catch (e) { if ((e as Error).name === "AbortError") return; }
  try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { toast("Copy the link shown here.", "bad"); }
}

function Invite() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const close = () => { setOpen(false); setName(""); setToken(null); };
  return (
    <>
      <Button className="bg-surface/70! backdrop-blur-md" onClick={() => setOpen(true)}><Plus size={19} />Invite</Button>
      <Sheet open={open} onClose={close} title="Invite someone">
        {token ? <LinkCard name={name} token={token} /> : (
          <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); const r = await act({ type: "invite", name: name.trim() }); if (r.inviteToken) setToken(r.inviteToken); }}>
            <Field label="Their name"><input className={inputClass} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
            <p className="quiet">They&apos;ll see your workshop and feed, and can suggest things. Nothing changes until you accept it.</p>
            <Button tone="solid" type="submit" className="w-full" disabled={!name.trim()}>Make their link</Button>
          </form>
        )}
      </Sheet>
    </>
  );
}
function LinkCard({ name, token }: { name: string; token: string }) {
  return (
    <div className="space-y-5">
      <p>This link is just for {name}. Anyone who has it can get in as them, so send it privately. For safety it&apos;s only shown once.</p>
      <input readOnly className={inputClass + " text-[14px]!"} aria-label="Invite link" data-testid="invite-link" value={`${location.origin}/join/${token}`} onFocus={(e) => e.currentTarget.select()} />
      <Button tone="solid" className="w-full" onClick={() => void shareLink(name, token)}><LinkIcon size={19} />Send link</Button>
    </div>
  );
}
function Person({ p }: { p: State["people"][number] }) {
  const [token, setToken] = useState<string | null>(null);
  return (
    <li className="flex min-h-16 items-center gap-2 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{p.name}</p>
        <p className="quiet text-[14px]">{p.revoked ? "Link turned off" : !p.joined ? "Hasn't opened the link yet" : p.lastSeen ? `Last here ${ago(p.lastSeen)}` : "Joined"}</p>
      </div>
      <Button tone="plain" onClick={async () => { const r = await act({ type: "renewInvite", personId: p.id }); if (r.inviteToken) setToken(r.inviteToken); }}>New link</Button>
      {!p.revoked && <Button tone="danger" onClick={() => { if (confirm(`Turn off ${p.name}'s link? They'll be signed out right away.`)) void act({ type: "revoke", personId: p.id }); }}>Turn off</Button>}
      <Sheet open={token !== null} onClose={() => setToken(null)} title={`Link for ${p.name}`}>{token && <LinkCard name={p.name} token={token} />}</Sheet>
    </li>
  );
}

function MyIdeas() {
  const { state } = useProof();
  return (
    <>
      <header className="flex min-h-11 items-center pt-2 pb-6"><h1 className="title">Your ideas</h1></header>
      {!state.suggestions.length && <p className="quiet max-w-[36ch]">Open a post and change its caption, order or cover, or drag a post around the feed. It&apos;s sent as a suggestion, so you can&apos;t break anything.</p>}
      <ul className="divide-y divide-line">
        {state.suggestions.map((s) => (
          <li key={s.id} className="flex min-h-16 items-center gap-3 py-2">
            <div className="min-w-0 flex-1"><p className="first-letter:uppercase">{describe(s.action)}</p>
              <p className={cx("text-[14px]", s.status === "accepted" ? "font-medium text-accent" : "quiet")}>{s.status === "open" ? "Waiting" : s.status === "accepted" ? "Accepted" : "Passed on"}</p></div>
            {s.status === "open" && <Button tone="plain" onClick={() => void act({ type: "withdraw", suggestionId: s.id })}>Take back</Button>}
          </li>
        ))}
      </ul>
      <div className="mt-10 space-y-6 border-t border-line pt-6"><InstallHint /><SignOut /></div>
    </>
  );
}
