"use client";
import { useEffect, useMemo, useState } from "react";
import type { Post } from "@/lib/optimistic";
import { samePicture } from "@/lib/second-eye";
import { act, toast, useProof } from "@/lib/store";
import { Button, GridCrop } from "./ui";

const KEY = "proof-not-a-match";
const refused = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; } };
const WEEKS = 21 * 86_400_000;

/** When a planned post turns up on Instagram, offers to join the two. Never does it alone. */
export function LiveMatch() {
  const { state, photo } = useProof();
  const [pair, setPair] = useState<{ mine: string; live: string } | null>(null);
  const [no, setNo] = useState<string[]>(refused);
  // Compare again only when something relevant changed, not on every poll.
  const todo = useMemo(() => {
    const live = state.posts.filter((p) => p.source === "instagram"
      && photo.get(p.slides[0]?.photoId)?.addedBy === "instagram" && photo.get(p.slides[0]?.photoId)?.stats);
    const mine = state.posts.filter((p) => p.kind === "post" && p.source === "planned" && p.status !== "idea");
    return JSON.stringify({ live, mine }, (k, v) => (["comments", "reactions", "caption", "notes"].includes(k) ? undefined : v));
  }, [state, photo]);

  useEffect(() => {
    const { live: all, mine } = JSON.parse(todo) as { live: Post[]; mine: Post[] };
    const live = all.filter((p) => Date.now() - +new Date(p.takenAt ?? 0) < WEEKS);
    if (!live.length || !mine.length) return;
    let on = true;
    void (async () => {
      const [{ cropped }, { measure }] = await Promise.all([import("@/lib/render"), import("@/lib/import-photo")]);
      for (const m of mine) {
        // Compare what was actually posted, which is the crop, not the whole original.
        const c = await cropped(m.slides[0], m.ratio, "thumb", 320);
        const seen = measure(c, c.width, c.height);
        const hit = live.find((l) => !no.includes(`${m.id}:${l.id}`) && samePicture(seen, photo.get(l.slides[0].photoId)!.stats!));
        if (!on) return;
        if (hit) { setPair({ mine: m.id, live: hit.id }); return; }
      }
      setPair(null);
    })().catch(() => {});
    return () => { on = false; };
    // `photo` changes with every poll, while `todo` already covers what matters in it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todo, no]);

  const mine = state.posts.find((p) => p.id === pair?.mine && p.source === "planned");
  const live = state.posts.find((p) => p.id === pair?.live);
  if (!mine || !live) return null;
  return (
    <section aria-label="Matching post" className="fixed inset-x-4 bottom-[calc(var(--safe-b)+88px)] z-20 mx-auto max-w-[440px] rounded-(--radius-card) bg-surface p-4 shadow-[0_12px_40px_rgb(0_0_0/0.24)] lg:bottom-6">
      <div className="flex items-center gap-4">
        <span className="flex shrink-0 -space-x-3">
          {[mine, live].map((p) => <span key={p.id} className="relative block h-16 w-12 overflow-hidden rounded-[10px] bg-sunk ring-2 ring-surface"><GridCrop frame={p.slides[0]} ratio={p.ratio} /></span>)}
        </span>
        <p className="min-w-0 flex-1">This just appeared on your Instagram. Is it the post you planned?</p>
      </div>
      <div className="mt-3 flex gap-2">
        <Button tone="solid" className="flex-1" onClick={async () => { if ((await act({ type: "linkPost", postId: mine.id, instagramPostId: live.id })).ok) toast("It's live"); }}>Yes, that&apos;s it</Button>
        <Button className="flex-1" onClick={() => {
          const next = [...no, `${mine.id}:${live.id}`].slice(-200);
          try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
          setNo(next); setPair(null);
        }}>No</Button>
      </div>
    </section>
  );
}
