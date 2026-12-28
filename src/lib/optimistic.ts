import type { Action } from "./actions";
import type { State } from "./state";
import { fitsWhole } from "./story";

export type Post = State["posts"][number];
export type Frame = Post["slides"][number];
export type Photo = State["photos"][number];
export type Highlight = State["highlights"][number];
export type Suggestion = State["suggestions"][number];

const frame = (photoId: string): Frame => ({ photoId, focusX: 0.5, focusY: 0.5, zoom: 1 });
const storyFrame = (s: State) => (photoId: string): Frame => {
  const p = s.photos.find((x) => x.id === photoId);
  return p && fitsWhole(p.width, p.height) ? { ...frame(photoId), fit: true } : frame(photoId);
};
const patch = (s: State, id: string, f: (p: Post) => Post): State =>
  ({ ...s, posts: s.posts.map((p) => (p.id === id ? f(p) : p)) });

/**
 * What the state will look like after an action, without asking the server.
 * Used for instant edits, and for the before/after previews of a suggestion.
 */
export function predict(s: State, a: Action): State {
  switch (a.type) {
    case "createPost":
      if (s.posts.some((p) => p.id === a.id)) return s;
      return {
        ...s,
        posts: [{
          id: a.id, kind: a.kind ?? "post", song: null, source: "planned", status: "idea", caption: a.caption, notes: "", ratio: a.kind === "story" ? "9:16" : "4:5", takenAt: null,
          permalink: null, igSlides: null, pinned: false, hidden: false, credits: [], slides: a.photoIds.map(a.kind === "story" ? storyFrame(s) : frame), alternates: [],
          comments: [], reactions: [],
        }, ...s.posts],
      };
    case "addPhotos":
      return patch(s, a.postId, (p) => {
        const have = new Set([...p.slides, ...p.alternates].map((x) => x.photoId));
        const add = a.photoIds.filter((x) => !have.has(x)).map(p.kind === "story" ? storyFrame(s) : frame);
        return a.role === "slide" ? { ...p, slides: [...p.slides, ...add] } : { ...p, alternates: [...p.alternates, ...add] };
      });
    case "setCover":
      return patch(s, a.postId, (p) => {
        const inSlides = p.slides.find((x) => x.photoId === a.photoId);
        if (inSlides) return { ...p, slides: [inSlides, ...p.slides.filter((x) => x !== inSlides)] };
        const alt = p.alternates.find((x) => x.photoId === a.photoId);
        if (!alt) return p;
        return {
          ...p, slides: [alt, ...p.slides.slice(1)],
          alternates: p.alternates.map((x) => (x === alt ? p.slides[0] : x)),
        };
      });
    case "orderSlides":
      return patch(s, a.postId, (p) => {
        const next = a.photoIds.map((id) => p.slides.find((x) => x.photoId === id)).filter((x) => !!x);
        return next.length === p.slides.length ? { ...p, slides: next } : p;
      });
    case "setCaption": return patch(s, a.postId, (p) => ({ ...p, caption: a.caption }));
    case "setSong": return patch(s, a.postId, (p) => ({ ...p, song: a.song }));
    case "movePost": {
      const planned = s.posts.filter((p) => p.source === "planned");
      const moving = planned.find((p) => p.id === a.postId);
      if (!moving) return s;
      const rest = planned.filter((p) => p !== moving);
      rest.splice(Math.min(a.index, rest.length), 0, moving);
      return { ...s, posts: [...rest, ...s.posts.filter((p) => p.source !== "planned")] };
    }
    case "updatePost": {
      const { status, ratio, notes, pinned, hidden } = a;
      const set = Object.fromEntries(Object.entries({ status, ratio, notes, pinned, hidden }).filter(([, v]) => v !== undefined));
      return patch(s, a.postId, (p) => ({ ...p, ...set }));
    }
    case "framePhoto": {
      const f = (x: Frame) => (x.photoId === a.photoId ? { ...x, focusX: a.focusX, focusY: a.focusY, zoom: a.zoom, ...(a.fit === undefined ? {} : { fit: a.fit }) } : x);
      return patch(s, a.postId, (p) => ({ ...p, slides: p.slides.map(f), alternates: p.alternates.map(f) }));
    }
    case "removeFromPost":
      return patch(s, a.postId, (p) => ({
        ...p,
        slides: p.slides.length > 1 || p.slides[0]?.photoId !== a.photoId ? p.slides.filter((x) => x.photoId !== a.photoId) : p.slides,
        alternates: p.alternates.filter((x) => x.photoId !== a.photoId),
      }));
    case "linkPost": {
      const live = s.posts.find((p) => p.id === a.instagramPostId);
      if (!live) return s;
      return {
        ...s,
        posts: s.posts.filter((p) => p !== live).map((p) => (p.id === a.postId ? {
          ...p, source: "instagram" as const, status: "posted" as const, takenAt: live.takenAt, permalink: live.permalink,
          igSlides: live.igSlides, caption: live.caption || p.caption, pinned: live.pinned,
        } : p)),
      };
    }
    case "deletePost": return { ...s, posts: s.posts.filter((p) => p.id !== a.postId) };
    case "updateProfile": {
      const { type: _type, ...set } = a;
      return { ...s, profile: { ...s.profile, ...set } };
    }
    case "saveHighlight": {
      const { type: _type, ...h } = a;
      const has = s.highlights.some((x) => x.id === h.id);
      return { ...s, highlights: has ? s.highlights.map((x) => (x.id === h.id ? h : x)) : [...s.highlights, h] };
    }
    case "orderHighlights":
      return { ...s, highlights: a.ids.map((id) => s.highlights.find((h) => h.id === id)).filter((h) => !!h) };
    case "deleteHighlight": return { ...s, highlights: s.highlights.filter((h) => h.id !== a.id) };
    case "decide": {
      const g = s.suggestions.find((x) => x.id === a.suggestionId);
      if (!g) return s;
      const next = a.accept ? predict(s, g.action) : s;
      return {
        ...next,
        suggestions: next.suggestions.map((x) => (x.id === g.id ? { ...x, status: a.accept ? "accepted" as const : "passed" as const } : x)),
      };
    }
    case "withdraw": return { ...s, suggestions: s.suggestions.filter((x) => x.id !== a.suggestionId) };
    case "comment":
      return patch(s, a.postId, (p) => (p.comments.some((c) => c.id === a.id) ? p : {
        ...p, comments: [...p.comments, { id: a.id, author: s.me.id, body: a.body, at: new Date().toISOString() }],
      }));
    case "deleteComment":
      return { ...s, posts: s.posts.map((p) => ({ ...p, comments: p.comments.filter((c) => c.id !== a.id) })) };
    case "react":
      return patch(s, a.postId, (p) => ({
        ...p, reactions: [...p.reactions.filter((r) => r.author !== s.me.id), ...(a.kind ? [{ author: s.me.id, kind: a.kind }] : [])],
      }));
    default: return s;
  }
}

/** The grid exactly as a visitor would see it: pinned, then planned, then live posts by date. */
export function feedOf(s: State): Post[] {
  const live = s.posts.filter((p) => p.kind === "post" && !p.hidden && !(p.source === "planned" && p.status === "idea"));
  const planned = live.filter((p) => p.source === "planned");
  const real = live.filter((p) => p.source === "instagram")
    .sort((a, b) => (b.takenAt ?? "").localeCompare(a.takenAt ?? ""));
  const all = [...planned, ...real];
  return [...all.filter((p) => p.pinned), ...all.filter((p) => !p.pinned)];
}

/** Stories waiting behind the ring around the profile photo, in the order they'd play. */
export const storiesOf = (s: State): Post[] =>
  s.posts.filter((p) => p.kind === "story" && (p.status === "draft" || p.status === "ready")).reverse();

/** Turns "where it landed among the visible tiles" into an index among all planned posts. */
export function dropIndex(plannedIds: string[], visibleAfter: string[], moved: string): number {
  const rest = plannedIds.filter((id) => id !== moved);
  const at = visibleAfter.indexOf(moved);
  const next = visibleAfter.slice(at + 1).find((id) => rest.includes(id));
  if (next) return rest.indexOf(next);
  const prev = visibleAfter.slice(0, at).reverse().find((id) => rest.includes(id));
  return prev ? rest.indexOf(prev) + 1 : 0;
}
