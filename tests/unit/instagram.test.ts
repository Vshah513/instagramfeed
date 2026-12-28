import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DB } from "@/db";
import * as schema from "@/db/schema";
import { perform } from "@/lib/apply";
import { connect, renew, sync, trustedImage } from "@/lib/instagram";
import { unseal } from "@/lib/secrets";
import { readState } from "@/lib/state";
import { fileSize, photoKey, writeFile } from "@/lib/storage";
import { makePhoto } from "../photos.mjs";

process.env.PROOF_DATA_DIR = mkdtempSync(path.join(tmpdir(), "proof-ig-"));
const TOKEN = "T".repeat(60);
let db: DB, picture: Buffer;
let media: Record<string, unknown>[], asked: URL[], answer: (u: URL) => Response | null;
const json = (b: unknown, status = 200) => Response.json(b, { status });
const item = (n: number, over = {}) => ({
  id: `100${n}`, media_type: "IMAGE", media_url: `https://scontent.cdninstagram.com/${n}.jpg`, permalink: `https://www.instagram.com/p/${n}/`,
  timestamp: new Date(Date.UTC(2026, 0, 30 - n)).toISOString(), caption: `c${n}`, ...over,
});

beforeEach(async () => {
  const d = drizzle(new PGlite(), { schema });
  await migrate(d, { migrationsFolder: "drizzle" });
  db = d as unknown as DB;
  picture ??= await makePhoto(1, 800, 1000);
  media = [item(1), item(2), item(3)]; asked = []; answer = () => null;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const u = new URL(String(input)); asked.push(u);
    const special = answer(u);
    if (special) return special;
    if (u.pathname.endsWith("/refresh_access_token")) return json({ access_token: "N".repeat(60), expires_in: 5183944 });
    if (u.pathname.endsWith("/me")) return json({ user_id: "17841400000000001", username: "live", name: "Live Name", followers_count: 10, follows_count: 5, media_count: 3 });
    if (u.pathname.endsWith("/media")) return json({ data: media });
    return new Response(new Uint8Array(picture), { headers: { "content-type": "image/jpeg" } });
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const view = () => readState(db, { role: "owner" });
const ids = async () => (await view()).posts.map((p) => p.id).sort();

describe("sync", () => {
  it("stores the key encrypted and copies posts once", async () => {
    await connect(db, TOKEN);
    const [row] = await db.select().from(schema.igConnection);
    expect(row.tokenSealed).not.toContain("TTTT");
    expect(unseal(row.tokenSealed)).toBe(TOKEN);
    expect(await sync(db)).toEqual({ added: 3, remaining: 0 });
    expect(await sync(db)).toEqual({ added: 0, remaining: 0 });
    const s = await view();
    expect(s.posts).toHaveLength(3);
    expect(s.posts[0]).toMatchObject({ source: "instagram", status: "posted", ratio: "4:5" });
    expect(s.profile).toMatchObject({ username: "live", name: "Live Name", followers: 10, postCount: 3 });
    expect(await fileSize(photoKey("ig-1001", "thumb"))).toBeGreaterThan(1000);
  });

  it("works in batches", async () => {
    media = Array.from({ length: 25 }, (_, i) => item(i));
    await connect(db, TOKEN);
    expect(await sync(db)).toEqual({ added: 18, remaining: 7 });
    expect(await sync(db)).toEqual({ added: 7, remaining: 0 });
  });

  it("falls back to basic fields when Instagram refuses the extra ones", async () => {
    answer = (u) => (/caption|followers/.test(u.searchParams.get("fields") ?? "") ? json({ error: { code: 100 } }, 400) : null);
    await connect(db, TOKEN);
    expect((await sync(db)).added).toBe(3);
  });

  it("uses a reel's cover, a carousel's first photo, and skips posts with no picture", async () => {
    media = [
      item(1, { media_type: "VIDEO", media_url: "https://scontent.cdninstagram.com/v.mp4", thumbnail_url: "https://scontent.cdninstagram.com/cover.jpg" }),
      item(2, { media_type: "CAROUSEL_ALBUM", media_url: undefined, children: { data: [{ id: "a", media_type: "IMAGE", media_url: "https://scontent.cdninstagram.com/kid.jpg" }, { id: "b" }] } }),
      item(3, { media_url: undefined }),
    ];
    await connect(db, TOKEN); await sync(db);
    const got = asked.map((u) => u.pathname);
    expect(got).toContain("/cover.jpg"); expect(got).toContain("/kid.jpg"); expect(got).not.toContain("/v.mp4");
    expect(await ids()).toEqual(["ig-1001", "ig-1002"]);
    expect((await view()).posts.find((p) => p.id === "ig-1002")!.igSlides).toBe(2);
  });

  it("removes posts deleted on Instagram, but not older ones it didn't read", async () => {
    await connect(db, TOKEN); await sync(db);
    media = [item(1), item(2)]; // the oldest is simply out of range now
    await sync(db);
    expect(await ids()).toEqual(["ig-1001", "ig-1002", "ig-1003"]);
    media = [item(1), item(3)];
    await sync(db);
    expect(await ids()).toEqual(["ig-1001", "ig-1003"]);
    expect(await fileSize(photoKey("ig-1002", "full"))).toBeNull();
  });

  it("explains an expired key, keeps posts, and never repeats the key in errors", async () => {
    await connect(db, TOKEN); await sync(db);
    answer = () => json({ error: { code: 190, message: `bad ${TOKEN}` } }, 400);
    await expect(sync(db)).rejects.toThrow(/expired/);
    const s = await view();
    expect(s.instagram!.error).toMatch(/expired/);
    expect(JSON.stringify(s)).not.toContain("TTTT");
    expect(s.posts).toHaveLength(3);
  });

  it("only fetches pictures from Instagram's servers", async () => {
    expect(trustedImage("https://scontent-lax3-1.cdninstagram.com/a.jpg")).toBe(true);
    expect(trustedImage("https://instagram.fbos1-1.fna.fbcdn.net/a.jpg")).toBe(true);
    for (const bad of ["http://scontent.cdninstagram.com/a", "https://evilcdninstagram.com/a", "https://cdninstagram.com.evil.io/a", "https://169.254.169.254/", "https://x@fbcdn.net/a", "https://fbcdn.net:8080/a", "file:///etc/passwd"]) expect(trustedImage(bad), bad).toBe(false);
    media = [item(1, { media_url: "https://evil.example/a.jpg" }), item(2)];
    await connect(db, TOKEN);
    expect((await sync(db)).added).toBe(1);
    expect(asked.some((u) => u.hostname === "evil.example")).toBe(false);
  });
});

it("renews the key once it's a day old", async () => {
  expect(await renew(db)).toBe("none");
  await connect(db, TOKEN);
  expect(await renew(db)).toBe("early");
  await db.update(schema.igConnection).set({ refreshedAt: new Date(Date.now() - 3 * 86_400_000) });
  expect(await renew(db)).toBe("renewed");
  const [row] = await db.select().from(schema.igConnection);
  expect(unseal(row.tokenSealed)).toBe("N".repeat(60));
  expect(+row.expiresAt!).toBeGreaterThan(Date.now() + 59 * 86_400_000);
});

it("turns a planned post into the live one, keeping everything on it", async () => {
  const owner = { role: "owner" } as const;
  await connect(db, TOKEN); await sync(db);
  for (const k of ["full", "thumb"] as const) await writeFile(photoKey("my-photo", k), new ArrayBuffer(50));
  await perform(db, owner, { type: "registerPhoto", id: "my-photo", width: 1080, height: 1350, stats: null });
  await perform(db, owner, { type: "createPost", id: "my-post", photoIds: ["my-photo"], caption: "draft" });
  await perform(db, owner, { type: "updatePost", postId: "my-post", notes: "keep me" });
  await perform(db, owner, { type: "comment", id: "comment-1", postId: "my-post", body: "nice" });
  await perform(db, owner, { type: "linkPost", postId: "my-post", instagramPostId: "ig-1001" });
  const p = (await view()).posts.find((x) => x.id === "my-post")!;
  expect(p).toMatchObject({ source: "instagram", caption: "c1", notes: "keep me", permalink: "https://www.instagram.com/p/1/" });
  expect(p.slides[0].photoId).toBe("my-photo");
  expect(p.comments).toHaveLength(1);
  expect(await ids()).toEqual(["ig-1002", "ig-1003", "my-post"]);
  expect(await fileSize(photoKey("ig-1001", "full"))).toBeNull();
  await sync(db);
  expect(await ids()).toEqual(["ig-1002", "ig-1003", "my-post"]);
  expect(await db.select().from(schema.photos).where(eq(schema.photos.id, "ig-1001"))).toEqual([]);
});
