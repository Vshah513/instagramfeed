"use client";
import type { Song } from "./actions";

type Hit = { kind?: string; trackId: number; trackName: string; artistName: string; artworkUrl100?: string; previewUrl?: string; trackViewUrl: string };

/**
 * Apple's public song search. It's free, needs no key, and is asked straight from this device.
 * Don't add `media=music`: with it, iPhones are redirected into the Music app instead of getting an answer.
 */
export async function searchSongs(term: string, signal: AbortSignal): Promise<Song[]> {
  const res = await fetch(`https://itunes.apple.com/search?${new URLSearchParams({ term, entity: "song", limit: "25" })}`, { signal });
  if (!res.ok) throw new Error(`song search ${res.status}`);
  const { results } = (await res.json()) as { results: Hit[] };
  return results.filter((r) => r.kind === "song" && r.previewUrl && r.artworkUrl100).map((r) => ({
    id: r.trackId, title: r.trackName.slice(0, 200), artist: r.artistName.slice(0, 200),
    art: r.artworkUrl100!.replace("100x100", "200x200"), preview: r.previewUrl!, link: r.trackViewUrl, part: "",
  }));
}
