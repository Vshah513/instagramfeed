import { and, asc, count, desc, eq, inArray, max, ne, sql, sum } from "drizzle-orm";
import type { DB } from "@/db";
import {
  comments, highlights, people, photos, postPhotos, posts, profile, reactions, suggestions,
} from "@/db/schema";
import { GUEST_ACTIONS, type Action, type NewPhoto, type Suggestible } from "./actions";
import { actorId, type Actor } from "./auth";
import { MAX_VIDEO_BYTES } from "./media";
import { fitsWhole } from "./story";
import { newId, newToken, sha256 } from "./secrets";
import { GUEST_QUOTA_BYTES, MAX_FILE_BYTES, QUOTA_BYTES, deleteFiles, fileSize, photoKey } from "./storage";

export class Refused extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}
const need = <T>(v: T | undefined | null, what: string): T => {
  if (v == null) throw new Refused(`That ${what} no longer exists.`, 404);
  return v;
};

export type Result = { ok: true; inviteToken?: string };

/** Single entry point for every change. Permission is decided here, not in the interface. */
export async function perform(db: DB, actor: Actor, a: Action): Promise<Result> {
  if (actor.role === "guest" && !GUEST_ACTIONS.has(a.type)) {
    throw new Refused("Only the owner can do that. Send it as a suggestion instead.", 403);
  }
  const doomed: string[] = [];
  const result = await db.transaction((tx) => run(tx as unknown as DB, actor, a, doomed));
  // Files go only after the database agrees they're gone.
  if (doomed.length) await deleteFiles(doomed);
  return result;
}

async function planned(db: DB, postId: string) {
  // Lock the post so two edits can't interleave their slide orders.
  const [p] = await db.select().from(posts).where(eq(posts.id, postId)).for("update");
  need(p, "post");
  if (p.source !== "planned") throw new Refused("That post is already on Instagram.");
  return p;
}
async function anyPost(db: DB, postId: string) {
  const [p] = await db.select().from(posts).where(eq(posts.id, postId));
  return need(p, "post");
}
async function requirePhotos(db: DB, ids: string[]) {
  if (new Set(ids).size !== ids.length) throw new Refused("The same photo is listed twice.");
  const rows = await db.select().from(photos).where(inArray(photos.id, ids));
  if (rows.length !== ids.length) throw new Refused("One of those photos no longer exists.", 404);
  return rows;
}
const slidesOf = (db: DB, postId: string) =>
  db.select().from(postPhotos).where(and(eq(postPhotos.postId, postId), eq(postPhotos.role, "slide")))
    .orderBy(asc(postPhotos.rank));

async function writeSlideOrder(db: DB, postId: string, ids: string[]) {
  for (const [rank, photoId] of ids.entries()) {
    await db.update(postPhotos).set({ rank, role: "slide" })
      .where(and(eq(postPhotos.postId, postId), eq(postPhotos.photoId, photoId)));
  }
}

const whole = (shots: { id: string; width: number; height: number }[], id: string) => {
  const s = shots.find((x) => x.id === id);
  return !!s && fitsWhole(s.width, s.height);
};

/** Shape changes to a post. Shared by the owner's own edits and accepted suggestions. */
async function change(db: DB, a: Suggestible) {
  switch (a.type) {
    case "createPost": {
      const shots = await requirePhotos(db, a.photoIds);
      const story = a.kind === "story";
      if (a.photoIds.length > 20) throw new Refused("Instagram allows 20 photos in a post.");
      const [{ low }] = await db.select({ low: sql<number>`coalesce(min(${posts.rank}), 0)` }).from(posts)
        .where(eq(posts.source, "planned"));
      await db.insert(posts).values({
        id: a.id, caption: a.caption, rank: Number(low) - 1, ...(story ? { kind: "story" as const, ratio: "9:16" as const } : {}),
      });
      await db.insert(postPhotos).values(a.photoIds.map((photoId, rank) => ({ postId: a.id, photoId, rank, fit: story && whole(shots, photoId) })));
      return;
    }
    case "addPhotos": {
      const p = await planned(db, a.postId);
      const shots = await requirePhotos(db, a.photoIds);
      const slides = await slidesOf(db, a.postId);
      if (a.role === "slide" && slides.length + a.photoIds.length > 20) {
        throw new Refused("Instagram allows 20 photos in a post.");
      }
      const [{ top }] = await db.select({ top: max(postPhotos.rank) }).from(postPhotos)
        .where(and(eq(postPhotos.postId, a.postId), eq(postPhotos.role, a.role)));
      await db.insert(postPhotos).values(
        a.photoIds.map((photoId, i) => ({ postId: a.postId, photoId, role: a.role, rank: (top ?? -1) + 1 + i, fit: p.kind === "story" && whole(shots, photoId) })),
      ).onConflictDoNothing();
      return;
    }
    case "setCover": {
      await planned(db, a.postId);
      const all = await db.select().from(postPhotos).where(eq(postPhotos.postId, a.postId)).orderBy(asc(postPhotos.rank));
      const pick = need(all.find((r) => r.photoId === a.photoId), "photo");
      const slides = all.filter((r) => r.role === "slide").map((r) => r.photoId);
      if (pick.role === "slide") {
        await writeSlideOrder(db, a.postId, [a.photoId, ...slides.filter((s) => s !== a.photoId)]);
      } else {
        // An alternate trades places with the current cover, so nothing is lost.
        const old = slides[0];
        if (old) {
          await db.update(postPhotos).set({ role: "alternate", rank: pick.rank })
            .where(and(eq(postPhotos.postId, a.postId), eq(postPhotos.photoId, old)));
        }
        await writeSlideOrder(db, a.postId, [a.photoId, ...slides.slice(1)]);
      }
      return;
    }
    case "orderSlides": {
      await planned(db, a.postId);
      const current = (await slidesOf(db, a.postId)).map((s) => s.photoId);
      const same = current.length === a.photoIds.length && new Set([...current, ...a.photoIds]).size === current.length;
      if (!same) throw new Refused("The photos in this post have changed since then.", 409);
      return writeSlideOrder(db, a.postId, a.photoIds);
    }
    case "setCaption":
      await planned(db, a.postId);
      await db.update(posts).set({ caption: a.caption }).where(eq(posts.id, a.postId));
      return;
    case "setSong":
      await planned(db, a.postId);
      await db.update(posts).set({ song: a.song }).where(eq(posts.id, a.postId));
      return;
    case "movePost": {
      await planned(db, a.postId);
      const rows = await db.select({ id: posts.id }).from(posts).where(eq(posts.source, "planned"))
        .orderBy(asc(posts.rank), desc(posts.createdAt)).for("update");
      const ids = rows.map((r) => r.id).filter((x) => x !== a.postId);
      ids.splice(Math.min(a.index, ids.length), 0, a.postId);
      for (const [rank, pid] of ids.entries()) await db.update(posts).set({ rank }).where(eq(posts.id, pid));
      return;
    }
  }
}

const photosIn = (a: Suggestible): string[] =>
  a.type === "createPost" || a.type === "addPhotos" ? a.photoIds : [];

async function register(db: DB, actor: Actor, list: NewPhoto[]) {
  const sized = await Promise.all(list.map(async (p) => {
    const [full, thumb, video] = await Promise.all([
      fileSize(photoKey(p.id, "full")), fileSize(photoKey(p.id, "thumb")), p.seconds ? fileSize(photoKey(p.id, "video")) : 0,
    ]);
    if (full === null || thumb === null || video === null) throw new Refused(`The upload didn't finish. Try that ${p.seconds ? "video" : "photo"} again.`);
    if (full > MAX_FILE_BYTES || thumb > MAX_FILE_BYTES) throw new Refused("That photo is too large.");
    if (video > MAX_VIDEO_BYTES) throw new Refused("That video is too large.");
    return { ...p, bytes: full + thumb + video };
  }));
  await assertRoom(db, actor, sized.reduce((n, p) => n + p.bytes, 0));
  // A moment apart, so photos saved together still have a settled order.
  const now = Date.now();
  await db.insert(photos).values(sized.map(({ id, width, height, stats, seconds, bytes }, i) => ({
    id, width, height, stats, seconds, bytes, addedBy: actorId(actor), approved: actor.role === "owner", createdAt: new Date(now + i),
  }))).onConflictDoNothing();
}

async function run(db: DB, actor: Actor, a: Action, doomed: string[]): Promise<Result> {
  const me = actorId(actor);
  switch (a.type) {
    case "createPost": case "addPhotos": case "setCover": case "orderSlides": case "setCaption": case "setSong": case "movePost":
      await change(db, a);
      break;

    case "registerPhoto":
      await register(db, actor, [a]);
      break;
    case "registerPhotos":
      await register(db, actor, a.photos);
      break;
    case "setPhotoStats":
      await db.update(photos).set({ stats: a.stats }).where(eq(photos.id, a.photoId));
      break;
    case "deletePhotos": {
      // Losing a post's only photo would leave an empty tile, so those are refused.
      const used = await db.select({ postId: postPhotos.postId }).from(postPhotos)
        .where(and(inArray(postPhotos.photoId, a.photoIds), eq(postPhotos.role, "slide")));
      if (used.length) throw new Refused("A photo there is still used in a post. Remove it from the post first.", 409);
      const gone = await db.delete(photos).where(inArray(photos.id, a.photoIds)).returning({ id: photos.id });
      await db.update(profile).set({ avatarPhotoId: null }).where(inArray(profile.avatarPhotoId, a.photoIds));
      doomed.push(...gone.map((g) => g.id));
      break;
    }
    case "updatePost": {
      const p = await anyPost(db, a.postId);
      if (p.source === "instagram" && (a.status || a.ratio)) throw new Refused("That post is already on Instagram.");
      if (p.kind === "story" && (a.ratio || a.pinned || a.hidden)) throw new Refused("Stories can't do that.");
      const { status, ratio, notes, pinned, hidden } = a;
      if (pinned) {
        const [{ n }] = await db.select({ n: count() }).from(posts).where(and(eq(posts.pinned, true), ne(posts.id, p.id)));
        if (n >= 3) throw new Refused("Instagram allows three pinned posts. Unpin one first.");
      }
      const set = Object.fromEntries(Object.entries({ status, ratio, notes, pinned, hidden }).filter(([, v]) => v !== undefined));
      if (Object.keys(set).length) await db.update(posts).set(set).where(eq(posts.id, a.postId));
      break;
    }
    case "framePhoto":
      await planned(db, a.postId);
      await db.update(postPhotos).set({ focusX: a.focusX, focusY: a.focusY, zoom: a.zoom, ...(a.fit === undefined ? {} : { fit: a.fit }) })
        .where(and(eq(postPhotos.postId, a.postId), eq(postPhotos.photoId, a.photoId)));
      break;
    case "removeFromPost": {
      await planned(db, a.postId);
      const slides = (await slidesOf(db, a.postId)).map((s) => s.photoId);
      if (slides.length === 1 && slides[0] === a.photoId) {
        throw new Refused("A post needs at least one photo. Delete the post instead.");
      }
      await db.delete(postPhotos).where(and(eq(postPhotos.postId, a.postId), eq(postPhotos.photoId, a.photoId)));
      await writeSlideOrder(db, a.postId, slides.filter((s) => s !== a.photoId));
      break;
    }
    case "addPastPosts": {
      const ids = a.posts.map((p) => p.photoId);
      await requirePhotos(db, ids);
      const order = await db.select({ id: posts.id, rank: posts.rank }).from(posts).where(eq(posts.source, "planned"))
        .orderBy(asc(posts.rank), desc(posts.createdAt)).for("update");
      const at = a.before ? order.findIndex((p) => p.id === a.before) : -1;
      // Ranks are fractions, so new posts can slot in between two others without moving either.
      const high = at >= 0 ? order[at].rank : null;
      const low = at > 0 ? order[at - 1].rank : high !== null ? high - 1 : (order.at(-1)?.rank ?? 0);
      const step = high !== null ? (high - low) / (a.posts.length + 1) : 1;
      const [{ last }] = await db.select({ last: max(posts.rank) }).from(posts).where(eq(posts.source, "planned"));
      const from = high !== null ? low : Math.max(low, last ?? 0);
      await db.insert(posts).values(a.posts.map((p, i) => ({ id: p.id, status: "posted" as const, ratio: a.ratio, rank: from + step * (i + 1) })));
      await db.insert(postPhotos).values(a.posts.map((p) => ({ postId: p.id, photoId: p.photoId })));
      break;
    }
    case "linkPost": {
      // The planned post becomes the live one, so its photos, notes, comments and credits all stay.
      const mine = await planned(db, a.postId);
      if (mine.kind === "story") throw new Refused("That's a story, not a post.");
      const live = await anyPost(db, a.instagramPostId);
      if (live.source !== "instagram") throw new Refused("That isn't an Instagram post.");
      const copies = await slidesOf(db, live.id);
      await db.update(comments).set({ postId: mine.id }).where(eq(comments.postId, live.id));
      await db.delete(posts).where(eq(posts.id, live.id));
      await db.update(posts).set({
        source: "instagram", igId: live.igId, permalink: live.permalink, igSlides: live.igSlides, takenAt: live.takenAt,
        status: "posted", caption: live.caption || mine.caption, pinned: live.pinned,
      }).where(eq(posts.id, mine.id));
      await db.update(suggestions).set({ status: "passed", decidedAt: new Date() })
        .where(and(eq(suggestions.postId, mine.id), eq(suggestions.status, "open")));
      doomed.push(...await dropCopies(db, copies.map((c) => c.photoId)));
      break;
    }
    case "deletePost":
      await planned(db, a.postId);
      await db.delete(posts).where(eq(posts.id, a.postId));
      break;

    case "updateProfile": {
      const { type: _type, ...set } = a;
      if (a.avatarPhotoId) await requirePhotos(db, [a.avatarPhotoId]);
      await db.insert(profile).values({ id: 1, ...set }).onConflictDoUpdate({ target: profile.id, set: { id: 1, ...set } });
      break;
    }
    case "saveHighlight": {
      const { type: _type, ...h } = a;
      if (h.kind === "photo") await requirePhotos(db, [need(h.photoId, "photo")]);
      const [{ top }] = await db.select({ top: max(highlights.rank) }).from(highlights);
      await db.insert(highlights).values({ ...h, rank: (top ?? -1) + 1 })
        .onConflictDoUpdate({ target: highlights.id, set: h });
      break;
    }
    case "orderHighlights":
      for (const [rank, hid] of a.ids.entries()) await db.update(highlights).set({ rank }).where(eq(highlights.id, hid));
      break;
    case "deleteHighlight":
      await db.delete(highlights).where(eq(highlights.id, a.id));
      break;

    case "invite": {
      const token = newToken();
      await db.insert(people).values({ id: newId(), name: a.name, tokenHash: sha256(token) });
      return { ok: true, inviteToken: token };
    }
    case "renewInvite": {
      const token = newToken();
      const [p] = await db.update(people).set({ tokenHash: sha256(token), revokedAt: null, joinedAt: null })
        .where(eq(people.id, a.personId)).returning();
      need(p, "person");
      return { ok: true, inviteToken: token };
    }
    case "revoke":
      await db.update(people).set({ revokedAt: new Date() }).where(eq(people.id, a.personId));
      break;

    case "suggest": {
      if (actor.role !== "guest") throw new Refused("You can make that change directly.");
      const s = a.action;
      const ids = photosIn(s);
      if (ids.length) {
        // Friends may offer their own uploads or photos already in the workshop, never someone else's pending ones.
        for (const p of await requirePhotos(db, ids)) {
          if (!p.approved && p.addedBy !== me) throw new Refused("One of those photos no longer exists.", 404);
        }
      }
      const postId = s.type === "createPost" ? null : s.postId;
      if (postId && (await anyPost(db, postId)).source !== "planned") throw new Refused("That post is already on Instagram.");
      const [{ n }] = await db.select({ n: count() }).from(suggestions)
        .where(and(eq(suggestions.personId, me), eq(suggestions.status, "open")));
      if (n >= 60) throw new Refused("You have a lot waiting already. Let those get reviewed first.", 429);
      // A second caption idea for the same post replaces the first rather than piling up.
      if (postId && s.type !== "addPhotos") {
        await db.delete(suggestions).where(and(
          eq(suggestions.personId, me), eq(suggestions.postId, postId), eq(suggestions.status, "open"),
          sql`${suggestions.action}->>'type' = ${s.type}`,
        ));
      }
      await db.insert(suggestions).values({ id: newId(), personId: me, postId, action: s, note: a.note });
      break;
    }
    case "withdraw":
      await db.delete(suggestions).where(and(
        eq(suggestions.id, a.suggestionId), eq(suggestions.status, "open"),
        actor.role === "guest" ? eq(suggestions.personId, me) : undefined,
      ));
      break;
    case "decide": {
      const [s] = await db.select().from(suggestions).where(eq(suggestions.id, a.suggestionId)).for("update");
      need(s, "suggestion");
      if (s.status !== "open") throw new Refused("That one was already decided.", 409);
      if (a.accept) {
        const ids = photosIn(s.action);
        if (ids.length) await db.update(photos).set({ approved: true }).where(inArray(photos.id, ids));
        await change(db, s.action);
        const target = s.action.type === "createPost" ? s.action.id : s.action.postId;
        const p = await anyPost(db, target);
        if (!p.credits.includes(s.personId)) {
          await db.update(posts).set({ credits: [...p.credits, s.personId] }).where(eq(posts.id, target));
        }
      }
      await db.update(suggestions).set({ status: a.accept ? "accepted" : "passed", decidedAt: new Date() })
        .where(eq(suggestions.id, s.id));
      break;
    }

    case "comment": {
      await anyPost(db, a.postId);
      const [{ n }] = await db.select({ n: count() }).from(comments).where(eq(comments.postId, a.postId));
      if (n >= 500) throw new Refused("This thread is full.");
      await db.insert(comments).values({ id: a.id, postId: a.postId, author: me, body: a.body });
      break;
    }
    case "deleteComment":
      await db.delete(comments).where(and(
        eq(comments.id, a.id), actor.role === "guest" ? eq(comments.author, me) : undefined,
      ));
      break;
    case "react":
      await anyPost(db, a.postId);
      if (a.kind === null) {
        await db.delete(reactions).where(and(eq(reactions.postId, a.postId), eq(reactions.author, me)));
      } else {
        await db.insert(reactions).values({ postId: a.postId, author: me, kind: a.kind })
          .onConflictDoUpdate({ target: [reactions.postId, reactions.author], set: { kind: a.kind } });
      }
      break;
  }
  return { ok: true };
}

/** Removes synced photo copies nothing else shows. Returns the ids whose files can go. */
export async function dropCopies(db: DB, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const [inPosts, inHighlights, inProfile] = await Promise.all([
    db.select({ id: postPhotos.photoId }).from(postPhotos).where(inArray(postPhotos.photoId, ids)),
    db.select({ id: highlights.photoId }).from(highlights).where(inArray(highlights.photoId, ids)),
    db.select({ id: profile.avatarPhotoId }).from(profile).where(inArray(profile.avatarPhotoId, ids)),
  ]);
  const kept = new Set([...inPosts, ...inHighlights, ...inProfile].map((x) => x.id));
  const spare = ids.filter((x) => !kept.has(x));
  if (!spare.length) return [];
  const gone = await db.delete(photos).where(and(inArray(photos.id, spare), eq(photos.addedBy, "instagram"))).returning({ id: photos.id });
  return gone.map((g) => g.id);
}

/** Throws when another `bytes` would pass the storage ceiling. Also checked before an upload starts. */
export async function assertRoom(db: DB, actor: Actor, bytes: number) {
  const [{ all }] = await db.select({ all: sum(photos.bytes).mapWith(Number) }).from(photos);
  if ((all ?? 0) + bytes > QUOTA_BYTES) throw new Refused("Photo storage is full. Delete some photos first.", 413);
  if (actor.role === "guest") {
    const [{ mine }] = await db.select({ mine: sum(photos.bytes).mapWith(Number) }).from(photos)
      .where(eq(photos.addedBy, actor.id));
    if ((mine ?? 0) + bytes > GUEST_QUOTA_BYTES) throw new Refused("You've reached your photo limit here.", 413);
  }
}
