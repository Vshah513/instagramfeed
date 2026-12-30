import { and, asc, desc, eq, isNull, or } from "drizzle-orm";
import type { DB } from "@/db";
import {
  comments, highlights, igConnection, people, photos, postPhotos, posts, profile, reactions, suggestions,
} from "@/db/schema";
import type { Actor } from "./auth";
import { QUOTA_BYTES, usesBlob } from "./storage";

/** Everything one person is allowed to see, in one read. */
export async function readState(db: DB, actor: Actor) {
  const owner = actor.role === "owner";
  const me = owner ? "owner" : actor.id;
  const [prof, ph, po, pp, hi, pe, su, co, re, ig] = await Promise.all([
    db.select().from(profile).where(eq(profile.id, 1)),
    db.select().from(photos).where(owner ? undefined : or(eq(photos.approved, true), eq(photos.addedBy, me)))
      .orderBy(desc(photos.createdAt)),
    db.select().from(posts).orderBy(asc(posts.rank), desc(posts.takenAt)),
    db.select().from(postPhotos).orderBy(asc(postPhotos.rank)),
    db.select().from(highlights).orderBy(asc(highlights.rank)),
    db.select().from(people).orderBy(asc(people.createdAt)),
    db.select().from(suggestions).where(owner ? undefined : eq(suggestions.personId, me))
      .orderBy(desc(suggestions.createdAt)).limit(200),
    db.select().from(comments).orderBy(asc(comments.createdAt)),
    db.select().from(reactions),
    owner ? db.select().from(igConnection).where(eq(igConnection.id, 1)) : Promise.resolve([]),
  ]);

  const frames = (postId: string, role: "slide" | "alternate") =>
    pp.filter((r) => r.postId === postId && r.role === role)
      .map(({ photoId, focusX, focusY, zoom, fit }) => ({ photoId, focusX, focusY, zoom, ...(fit ? { fit: fit as boolean } : {}) }));

  const base = prof[0];
  return {
    me: owner ? { role: "owner" as const, id: "owner", name: base?.name || "You" }
      : { role: "guest" as const, id: me, name: actor.name },
    uploads: usesBlob() ? ("blob" as const) : ("local" as const),
    profile: {
      username: base?.username ?? "yourname", name: base?.name ?? "", bio: base?.bio ?? "", link: base?.link ?? "",
      avatarPhotoId: base?.avatarPhotoId ?? null, postCount: base?.postCount ?? null,
      followers: base?.followers ?? 0, following: base?.following ?? 0,
      snippets: owner ? base?.snippets ?? [] : [],
    },
    photos: ph.map(({ id, addedBy, approved, width, height, stats, seconds }) => ({ id, addedBy, approved, width, height, stats, seconds })),
    posts: po.map((p) => ({
      id: p.id, kind: p.kind, song: p.song, source: p.source, status: p.status, caption: p.caption, notes: owner ? p.notes : "",
      ratio: p.ratio, takenAt: p.takenAt?.toISOString() ?? null, permalink: p.permalink, igSlides: p.igSlides,
      pinned: p.pinned, hidden: p.hidden, credits: p.credits,
      slides: frames(p.id, "slide"), alternates: frames(p.id, "alternate"),
      comments: co.filter((c) => c.postId === p.id)
        .map((c) => ({ id: c.id, author: c.author, body: c.body, at: c.createdAt.toISOString() })),
      reactions: re.filter((r) => r.postId === p.id).map((r) => ({ author: r.author, kind: r.kind })),
    })),
    highlights: hi.map(({ rank: _rank, ...h }) => h),
    /** Names only, so friends can see who said what without learning who else has a link. */
    names: Object.fromEntries(pe.map((p) => [p.id, p.name])) as Record<string, string>,
    people: owner ? pe.map((p) => ({
      id: p.id, name: p.name, joined: !!p.joinedAt, revoked: !!p.revokedAt, lastSeen: p.lastSeenAt?.toISOString() ?? null,
    })) : [],
    suggestions: su.map((s) => ({
      id: s.id, personId: s.personId, postId: s.postId, action: s.action, note: s.note, status: s.status,
      at: s.createdAt.toISOString(),
    })),
    storage: owner ? { used: ph.reduce((n, p) => n + p.bytes, 0), limit: QUOTA_BYTES } : null,
    instagram: owner ? {
      connected: !!ig[0], lastSyncAt: ig[0]?.lastSyncAt?.toISOString() ?? null, error: ig[0]?.lastError ?? null,
    } : null,
  };
}
export type State = Awaited<ReturnType<typeof readState>>;

export async function touch(db: DB, actor: Actor) {
  if (actor.role === "guest") {
    await db.update(people).set({ lastSeenAt: new Date() }).where(and(eq(people.id, actor.id), isNull(people.revokedAt)));
  }
}
