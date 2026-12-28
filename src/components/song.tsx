"use client";
import { useEffect, useState } from "react";
import type { Song } from "@/lib/actions";
import type { Post } from "@/lib/optimistic";
import { mute, play, stop, usePlayer } from "@/lib/player";
import { searchSongs } from "@/lib/songs";
import { act, useProof } from "@/lib/store";
import { Close, Note, Pause, Play, Plus } from "./icons";
import { Button, Field, IconButton, Sheet, cx, inputClass } from "./ui";

function Art({ song, className }: { song: Song; className?: string }) {
  // Album art comes straight from Apple at the size it's shown.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={song.art} alt="" loading="lazy" className={cx("shrink-0 bg-sunk object-cover", className)} />;
}

/** Cover, title and artist, with a button to hear it. */
export function SongCard({ song, children }: { song: Song; children?: React.ReactNode }) {
  const now = usePlayer();
  const on = now.on && now.url === song.preview;
  return (
    <div className="flex min-w-0 items-center gap-3">
      <button type="button" aria-label={`${on ? "Pause" : "Play"} ${song.title}`} onClick={() => (on ? mute() : play(song.preview))}
        className="relative size-14 shrink-0 overflow-hidden rounded-[12px] active:scale-95">
        <Art song={song} className="size-full" />
        <span className="absolute inset-0 grid place-items-center bg-black/35 text-white">{on ? <Pause size={22} /> : <Play size={22} />}</span>
      </button>
      <div className="min-w-0 flex-1"><p className="truncate font-medium">{song.title}</p><p className="quiet truncate text-[14px]">{song.artist}</p></div>
      {children}
    </div>
  );
}

/** Apple asks for this next to any clip it provides. */
function Credit({ song }: { song?: Song }) {
  return (
    <p className="quiet text-[13px]">Previews provided courtesy of iTunes.
      {song && <> <a href={song.link} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center font-medium text-ink underline underline-offset-3">Open in Apple Music</a></>}</p>
  );
}

export function SongSection({ post }: { post: Post }) {
  const { isOwner } = useProof();
  const [picking, setPicking] = useState(false);
  const { song } = post;
  useEffect(() => stop, []);
  const pick = (next: Song | null) => void act({ type: "setSong", postId: post.id, song: next });
  return (
    <section aria-labelledby="song-h">
      <h3 id="song-h" className="heading mb-3">Song</h3>
      {song ? (
        <div className="space-y-3">
          <SongCard song={song}>
            <Button className="px-4 text-[14px]" onClick={() => setPicking(true)}>{isOwner ? "Change" : "Suggest another"}</Button>
            {isOwner && <IconButton label="Remove song" className="-ml-2" onClick={() => { stop(); pick(null); }}><Close size={19} /></IconButton>}
          </SongCard>
          {isOwner && <Part key={`${song.id}-${song.part}`} song={song} onSave={(part) => pick({ ...song, part })} />}
          {!isOwner && song.part && <p className="quiet text-[14px]">Part to use: {song.part}</p>}
          <Credit song={song} />
        </div>
      ) : <Button onClick={() => setPicking(true)}><Note size={19} />{isOwner ? "Add a song" : "Suggest a song"}</Button>}
      <Picker open={picking} onClose={() => { stop(); setPicking(false); }} confirm={isOwner ? "Use" : "Suggest"} onPick={(s) => { stop(); setPicking(false); pick(s); }} />
    </section>
  );
}
function Part({ song, onSave }: { song: Song; onSave: (part: string) => void }) {
  const [text, setText] = useState(song.part);
  return (
    <Field label="Part to use">
      <input className={inputClass} maxLength={60} value={text} placeholder="The chorus, around 0:48" onChange={(e) => setText(e.target.value)}
        onBlur={() => { if (text.trim() !== song.part) onSave(text.trim()); }} />
    </Field>
  );
}

function Picker({ open, onClose, onPick, confirm }: { open: boolean; onClose: () => void; onPick: (s: Song) => void; confirm: string }) {
  return <Sheet open={open} onClose={onClose} title="Choose a song" tall>{open && <Search onPick={onPick} confirm={confirm} />}</Sheet>;
}
function Search({ onPick, confirm }: { onPick: (s: Song) => void; confirm: string }) {
  const [term, setTerm] = useState("");
  const [found, setFound] = useState<{ term: string; songs: Song[] | null }>({ term: "", songs: [] });
  const [again, setAgain] = useState(0);
  const wanted = term.trim();
  useEffect(() => {
    if (wanted.length < 2) return;
    const stopAsking = new AbortController();
    // Apple allows about 20 searches a minute, so wait for a pause in typing.
    const t = setTimeout(() => {
      searchSongs(wanted, stopAsking.signal).then((songs) => setFound({ term: wanted, songs }))
        .catch(() => { if (!stopAsking.signal.aborted) setFound({ term: wanted, songs: null }); });
    }, 450);
    return () => { clearTimeout(t); stopAsking.abort(); };
  }, [wanted, again]);
  const busy = wanted.length >= 2 && found.term !== wanted;
  const songs = wanted.length >= 2 ? found.songs : [];
  return (
    <div className="space-y-4">
      <input className={inputClass} type="search" autoFocus aria-label="Search songs" placeholder="Song or artist" value={term} enterKeyHint="search" autoComplete="off" onChange={(e) => setTerm(e.target.value)} />
      <div role="status" className="empty:hidden">
        {busy ? <p className="quiet">Searching…</p> : songs === null ? (
          <div className="flex items-center gap-3"><p className="flex-1">Song search isn&apos;t answering. It may need a minute.</p><Button onClick={() => { setFound({ term: "", songs: [] }); setAgain((n) => n + 1); }}>Try again</Button></div>
        ) : wanted.length >= 2 && !songs.length ? <p className="quiet">Nothing found for “{wanted}”.</p> : null}
      </div>
      {songs && songs.length > 0 && (
        <ul className={cx("divide-y divide-line transition-opacity", busy && "opacity-50")}>
          {songs.map((s) => <li key={s.id} className="py-2.5"><SongCard song={s}><Button className="px-4 text-[14px]" aria-label={`${confirm} ${s.title} by ${s.artist}`} onClick={() => onPick(s)}><Plus size={16} />{confirm}</Button></SongCard></li>)}
        </ul>
      )}
      <Credit />
    </div>
  );
}

/** The sticker a story shows when it has music. */
export function SongSticker({ song }: { song: Song }) {
  return (
    <span className="flex max-w-[78%] items-center gap-2.5 rounded-[14px] bg-white p-2 pr-4 text-[#0c1014] shadow-[0_4px_18px_rgb(0_0_0/0.25)]">
      <Art song={song} className="size-11 rounded-[8px]" />
      <span className="min-w-0"><span className="block truncate text-[14px] font-semibold">{song.title}</span><span className="block truncate text-[13px] text-[#4b525a]">{song.artist}</span></span>
    </span>
  );
}
