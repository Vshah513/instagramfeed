import { and, eq, gte, inArray, notInArray } from "drizzle-orm";
import sharp from "sharp";
import type { DB } from "@/db";
import { igConnection, photos, postPhotos, posts, profile } from "@/db/schema";
import { Refused, assertRoom, dropCopies } from "./apply";
import { seal, sha256, unseal } from "./secrets";
import { deleteFiles, photoKey, writeFile } from "./storage";

/** Read-only sync through Instagram's official API. Nothing here can post or change anything there. */
const BASE = "https://graph.instagram.com";
const VERSION = "v27.0";
const DAY = 86_400_000;
const LATEST = 60, PER_RUN = 18, MAX_IMAGE = 25 * 1024 * 1024;

type Json = Record<string, unknown>;
export class InstagramError extends Error {
  constructor(message: string, readonly code: number | null, readonly field = false) { super(message); }
}

async function call(path: string, params: Record<string, string>, token: string): Promise<Json> {
  const url = new URL(path, BASE);
  for (const [k, v] of Object.entries({ ...params, access_token: token })) url.searchParams.set(k, v);
  let res: Response;
  // The address holds the token, so failures are reported without it.
  try { res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) }); }
  catch { throw new InstagramError("Instagram didn't answer. Try again in a bit.", null); }
  const body = (await res.json().catch(() => ({}))) as { error?: { code?: number; type?: string } } & Json;
  if (res.ok && !body.error) return body;
  const code = body.error?.code ?? null;
  if (code === 190 || res.status === 401) throw new InstagramError("Instagram's key has expired or been turned off. Connect again with a new one.", 190);
  if (code === 4 || code === 17 || code === 32 || res.status === 429) throw new InstagramError("Instagram asked us to slow down. Try again in an hour.", code);
  throw new InstagramError("Instagram couldn't answer that. Try again later.", code, code === 100);
}
/** Asks for everything useful, and settles for the basics if this account type lacks a field. */
async function callWith(path: string, wide: string, basic: string, token: string, params: Record<string, string> = {}) {
  try { return await call(path, { ...params, fields: wide }, token); }
  catch (e) {
    if (e instanceof InstagramError && e.field) return call(path, { ...params, fields: basic }, token);
    throw e;
  }
}

const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.round(v)) : null);

export async function readAccount(token: string) {
  const raw = await callWith(`/${VERSION}/me`,
    "user_id,username,name,account_type,profile_picture_url,followers_count,follows_count,media_count",
    "user_id,username", token);
  const username = str(raw.username);
  if (!username) throw new InstagramError("Instagram didn't say whose account this is.", null);
  return {
    username, name: str(raw.name), picture: str(raw.profile_picture_url),
    followers: num(raw.followers_count), following: num(raw.follows_count), posts: num(raw.media_count),
  };
}

export type Media = { id: string; image: string | null; permalink: string | null; takenAt: Date; caption: string; slides: number };
export async function readMedia(token: string): Promise<Media[]> {
  const basic = "id,media_type,media_url,thumbnail_url,permalink,timestamp";
  const out: Media[] = [];
  let after: string | null = null;
  do {
    const page: Json = await callWith(`/${VERSION}/me/media`,
      `${basic},caption,children{id,media_type,media_url,thumbnail_url}`, basic, token, { limit: "30", ...(after ? { after } : {}) });
    for (const m of (Array.isArray(page.data) ? page.data : []) as Json[]) {
      const id = str(m.id), at = new Date(str(m.timestamp) ?? NaN);
      if (!id || !/^\d{1,40}$/.test(id) || Number.isNaN(+at)) continue;
      const kids = ((m.children as Json | undefined)?.data ?? []) as Json[];
      const still = (x: Json | undefined) => x && (x.media_type === "VIDEO" ? str(x.thumbnail_url) : str(x.media_url) ?? str(x.thumbnail_url));
      out.push({
        id, takenAt: at, permalink: safeLink(str(m.permalink)), caption: (str(m.caption) ?? "").slice(0, 2200),
        image: still(m) || still(kids[0]) || null, slides: Math.max(1, kids.length),
      });
    }
    const paging = page.paging as { next?: unknown; cursors?: { after?: unknown } } | undefined;
    after = paging?.next ? str(paging.cursors?.after) : null;
  } while (after && out.length < LATEST);
  return out.slice(0, LATEST);
}

const safeLink = (u: string | null) => (u && /^https:\/\/(www\.)?instagram\.com\//.test(u) ? u : null);
/** Only Instagram's own image servers. Anything else would let a bad reply send us somewhere it shouldn't. */
export function trustedImage(u: string): boolean {
  try {
    const { protocol, hostname, port, username } = new URL(u);
    return protocol === "https:" && !port && !username && /(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(hostname);
  } catch { return false; }
}
async function fetchImage(url: string): Promise<Buffer> {
  if (!trustedImage(url)) throw new Error("untrusted image host");
  const res = await fetch(url, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (!res.ok || Number(res.headers.get("content-length") ?? 0) > MAX_IMAGE) throw new Error(`image ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > MAX_IMAGE) throw new Error("image too large");
  return body;
}
const bytesOf = (b: Buffer) => new Uint8Array(b).buffer as ArrayBuffer;

/** Copies one picture into our own storage, because Instagram's links stop working after a while. */
async function store(db: DB, id: string, source: Buffer) {
  const img = sharp(source, { limitInputPixels: 60_000_000 }).rotate().flatten({ background: "#fff" });
  const full = await img.clone().resize(1440, 1440, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 86 })
    .toBuffer({ resolveWithObject: true });
  const thumb = await img.clone().resize(640, 640, { fit: "outside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  const bytes = full.data.length + thumb.length;
  await assertRoom(db, { role: "owner" }, bytes);
  await Promise.all([writeFile(photoKey(id, "full"), bytesOf(full.data)), writeFile(photoKey(id, "thumb"), bytesOf(thumb))]);
  return { id, addedBy: "instagram", width: full.info.width, height: full.info.height, bytes, stats: null };
}

export async function connect(db: DB, token: string) {
  const account = await readAccount(token);
  const row = { tokenSealed: seal(token), expiresAt: new Date(Date.now() + 60 * DAY), refreshedAt: new Date(), lastSyncAt: null, lastError: null };
  await db.insert(igConnection).values({ id: 1, ...row }).onConflictDoUpdate({ target: igConnection.id, set: row });
  return account.username;
}

/** Brings in what's new, a few pictures at a time. Call again while `remaining` is above zero. */
export async function sync(db: DB): Promise<{ remaining: number; added: number }> {
  const [link] = await db.select().from(igConnection).where(eq(igConnection.id, 1));
  if (!link) throw new Refused("Instagram isn't connected.");
  try {
    const token = unseal(link.tokenSealed);
    const account = await readAccount(token);
    const media = await readMedia(token);
    const known = new Map((await db.select().from(posts).where(eq(posts.source, "instagram"))).map((p) => [p.igId, p]));

    for (const m of media) {
      const have = known.get(m.id);
      if (have && ((m.caption && have.caption !== m.caption) || have.igSlides !== m.slides)) {
        await db.update(posts).set({ caption: m.caption || have.caption, igSlides: m.slides }).where(eq(posts.id, have.id));
      }
    }
    const missing = media.filter((m) => m.image && !known.has(m.id));
    const batch = missing.slice(0, PER_RUN);
    let added = 0, failed = 0;
    const queue = [...batch];
    const worker = async () => {
      for (let m = queue.shift(); m; m = queue.shift()) {
        const item = m, id = `ig-${m.id}`.padEnd(6, "_");
        try {
          const photo = await store(db, id, await fetchImage(item.image!));
          const shape = photo.width / photo.height;
          await db.transaction(async (tx) => {
            await tx.insert(photos).values(photo).onConflictDoNothing();
            const made = await tx.insert(posts).values({
              id, source: "instagram", igId: item.id, permalink: item.permalink, igSlides: item.slides, status: "posted",
              caption: item.caption, takenAt: item.takenAt, ratio: shape < 0.775 ? "3:4" : shape < 0.9 ? "4:5" : "1:1",
            }).onConflictDoNothing().returning({ id: posts.id });
            if (made.length) await tx.insert(postPhotos).values({ postId: id, photoId: id });
          });
          added++;
        } catch (e) {
          if (e instanceof Refused) throw e;
          failed++;
          console.error("instagram photo", item.id, (e as Error).message);
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);

    await forgetRemoved(db, media);
    await updateProfile(db, account);
    await db.update(igConnection).set({
      lastSyncAt: new Date(), lastError: failed ? `${failed} ${failed === 1 ? "photo" : "photos"} couldn't be copied. They'll be tried again next time.` : null,
    }).where(eq(igConnection.id, 1));
    // If a whole batch failed, asking again right away would only loop.
    return { added, remaining: added ? missing.length - batch.length : 0 };
  } catch (e) {
    const known = e instanceof InstagramError || e instanceof Refused;
    if (!known) console.error("instagram sync", (e as Error).message);
    const message = known ? e.message : "Something went wrong while syncing.";
    await db.update(igConnection).set({ lastError: message }).where(eq(igConnection.id, 1));
    throw new Refused(message, 502);
  }
}

/** Posts deleted or archived on Instagram leave here too, but only within the stretch we just read. */
async function forgetRemoved(db: DB, media: Media[]) {
  if (!media.length) return;
  const oldest = new Date(Math.min(...media.map((m) => +m.takenAt)));
  const gone = await db.select({ id: posts.id }).from(posts)
    .where(and(eq(posts.source, "instagram"), gte(posts.takenAt, oldest), notInArray(posts.igId, media.map((m) => m.id))));
  if (!gone.length) return;
  const ids = gone.map((g) => g.id);
  const used = await db.select({ id: postPhotos.photoId }).from(postPhotos).where(inArray(postPhotos.postId, ids));
  await db.delete(posts).where(inArray(posts.id, ids));
  await deleteFiles(await dropCopies(db, used.map((u) => u.id)));
}

async function updateProfile(db: DB, a: Awaited<ReturnType<typeof readAccount>>) {
  const [now] = await db.select().from(profile).where(eq(profile.id, 1));
  const set: Partial<typeof profile.$inferInsert> = { username: a.username };
  // Your own wording stays: name and picture are only filled in when empty.
  if (a.name && !now?.name) set.name = a.name.slice(0, 64);
  if (a.followers !== null) set.followers = a.followers;
  if (a.following !== null) set.following = a.following;
  if (a.posts !== null) set.postCount = a.posts;
  if (a.picture && !now?.avatarPhotoId) {
    try {
      const body = await fetchImage(a.picture);
      const id = `ig-me-${sha256(body.toString("base64")).slice(0, 16)}`;
      await db.insert(photos).values(await store(db, id, body)).onConflictDoNothing();
      set.avatarPhotoId = id;
    } catch (e) { console.error("instagram picture", (e as Error).message); }
  }
  await db.insert(profile).values({ id: 1, ...set }).onConflictDoUpdate({ target: profile.id, set });
}

/** Keys last 60 days and can be renewed once a day old, so a weekly renewal has many chances to succeed. */
export async function renew(db: DB): Promise<"renewed" | "early" | "none"> {
  const [link] = await db.select().from(igConnection).where(eq(igConnection.id, 1));
  if (!link) return "none";
  if (link.refreshedAt && Date.now() - +link.refreshedAt < 25 * 60 * 60 * 1000) return "early";
  try {
    const raw = await call("/refresh_access_token", { grant_type: "ig_refresh_token" }, unseal(link.tokenSealed));
    const token = str(raw.access_token);
    if (!token) throw new InstagramError("Instagram didn't renew the key.", null);
    await db.update(igConnection).set({
      tokenSealed: seal(token), refreshedAt: new Date(), expiresAt: new Date(Date.now() + (num(raw.expires_in) ?? 60 * 86400) * 1000),
    }).where(eq(igConnection.id, 1));
    return "renewed";
  } catch (e) {
    const message = e instanceof InstagramError ? e.message : "The Instagram key couldn't be renewed.";
    await db.update(igConnection).set({ lastError: message }).where(eq(igConnection.id, 1));
    throw new Refused(message, 502);
  }
}
