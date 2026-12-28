"use client";
import { useMemo } from "react";
import { dropIndex, feedOf, type Post } from "@/lib/optimistic";
import { bestSpot, carouselOrder, checkCaption, checkPhoto, fitAt, twinBeside } from "@/lib/second-eye";
import { act, useProof } from "@/lib/store";
import { Button } from "../ui";

type Tip = { key: string; text: string; do?: { label: string; run: () => void } };
const place = (i: number) => `row ${Math.floor(i / 3) + 1}, ${["left", "middle", "right"][i % 3]}`;

export function SecondEye({ post, onLook }: { post: Post; onLook: (photoId: string) => void }) {
  const { state, photo, isOwner } = useProof();
  const { fit, tips } = useMemo(() => {
    const stats = (p: Post) => photo.get(p.slides[0]?.photoId)?.stats ?? null;
    // An idea isn't on the grid yet, so judge it where trying it on would put it.
    const onFeed = post.status === "idea" ? { ...state, posts: state.posts.map((p) => (p.id === post.id ? { ...p, status: "draft" as const } : p)) } : state;
    const feed = feedOf(onFeed);
    const at = feed.findIndex((p) => p.id === post.id);
    const grid = feed.map(stats);
    const tips: Tip[] = [];

    const twin = at >= 0 ? twinBeside(grid, at) : null;
    if (twin !== null) tips.push({ key: "twin", text: `Nearly the same photo sits right beside it, at ${place(twin)}.` });
    const movable = feed.flatMap((p, i) => (p.source === "planned" && !p.pinned && p.status !== "posted" ? [i] : []));
    const spot = at >= 0 && movable.includes(at) ? bestSpot(grid, at, movable) : null;
    if (spot) {
      tips.push({
        key: "spot", text: `It would sit better at ${place(spot.index)}. The photos there are closer in color and light.`,
        do: { label: isOwner ? "Move it" : "Suggest it", run: () => {
          const ids = feed.map((p) => p.id);
          ids.splice(spot.index, 0, ...ids.splice(at, 1));
          const planned = state.posts.filter((p) => p.source === "planned").map((p) => p.id);
          void act({ type: "movePost", postId: post.id, index: dropIndex(planned, ids, post.id) });
        } },
      });
    }
    const better = carouselOrder(post.slides.map((f) => ({ id: f.photoId, stats: photo.get(f.photoId)?.stats ?? null })));
    if (better) {
      tips.push({ key: "order", text: `Try another order. ${better.reason}`, do: {
        label: isOwner ? "Use it" : "Suggest it",
        run: () => void act({ type: "orderSlides", postId: post.id, photoIds: better.order.map((x) => x.id) }),
      } });
    }
    post.slides.forEach((f, i) => {
      const p = photo.get(f.photoId);
      if (!p) return;
      for (const issue of checkPhoto(p, f, post.ratio, i === 0)) {
        const fix = issue.fix;
        tips.push({
          key: `${issue.kind}-${f.photoId}`, text: post.slides.length > 1 ? `Photo ${i + 1}: ${issue.text}` : issue.text,
          do: fix && isOwner ? { label: "Recenter", run: () => { onLook(f.photoId); void act({ type: "framePhoto", postId: post.id, photoId: f.photoId, focusX: fix.focusX, focusY: fix.focusY, zoom: f.zoom }); } }
            : post.slides.length > 1 ? { label: "Look", run: () => onLook(f.photoId) } : undefined,
        });
      }
    });
    checkCaption(post.caption).forEach((text, i) => tips.push({ key: `caption-${i}`, text }));
    return { fit: at >= 0 ? fitAt(grid, at) : null, tips };
  }, [state, photo, post, isOwner, onLook]);

  return (
    <section aria-labelledby="eye" className="rounded-(--radius-card) bg-surface p-5">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h3 id="eye" className="heading">Second Eye</h3>
          <p className="quiet mt-1 text-[14px]">{fit ? fit.reason : "Put a few more posts on the feed and it can tell you how this one fits."}</p>
        </div>
        {fit && <p className="num text-right leading-none" aria-label={`Fits your feed ${fit.score} out of 100`}>
          <span className="text-[2.5rem] font-medium tracking-[-0.05em]">{fit.score}</span><span className="quiet mt-1 block text-[13px]">of 100</span></p>}
      </div>
      {tips.length > 0 && (
        <ul className="mt-4 divide-y divide-line border-t border-line">
          {tips.slice(0, 5).map((t) => (
            <li key={t.key} className="flex min-h-14 items-center gap-3 py-2 last:pb-0">
              <p className="min-w-0 flex-1 text-[14px]">{t.text}</p>
              {t.do && <Button className="min-h-10 px-4 text-[14px]" onClick={t.do.run}>{t.do.label}</Button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
