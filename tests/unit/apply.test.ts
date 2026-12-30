import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/db";
import * as schema from "@/db/schema";
import { eq } from "drizzle-orm";
import { action, type Action } from "@/lib/actions";
import { feedOf, predict, storiesOf } from "@/lib/optimistic";
import { perform } from "@/lib/apply";
import { allowAttempt, type Actor } from "@/lib/auth";
import { readState } from "@/lib/state";
import { fileSize, photoKey, readVideo, writeFile } from "@/lib/storage";

process.env.PROOF_DATA_DIR = mkdtempSync(path.join(tmpdir(), "proof-test-"));
const owner: Actor = { role: "owner" };
const sam: Actor = { role: "guest", id: "person-sam", name: "Sam" };
const lee: Actor = { role: "guest", id: "person-lee", name: "Lee" };
let db: DB;

beforeAll(async () => {
  const d = drizzle(new PGlite(), { schema });
  await migrate(d, { migrationsFolder: "drizzle" });
  db = d as unknown as DB;
});
beforeEach(async () => {
  for (const t of [schema.suggestions, schema.posts, schema.highlights, schema.photos, schema.people, schema.attempts, schema.profile]) {
    await db.delete(t);
  }
  await db.insert(schema.people).values([
    { id: "person-sam", name: "Sam", tokenHash: "h1" }, { id: "person-lee", name: "Lee", tokenHash: "h2" },
  ]);
});

async function photo(id: string, by: Actor = owner) {
  await writeFile(photoKey(id, "full"), new ArrayBuffer(100));
  await writeFile(photoKey(id, "thumb"), new ArrayBuffer(10));
  await perform(db, by, { type: "registerPhoto", id, width: 1080, height: 1350, stats: null });
}
const post = (id: string, ...photoIds: string[]) =>
  perform(db, owner, { type: "createPost", id, photoIds, caption: "" });
const view = (a: Actor = owner) => readState(db, a);
const order = async () => (await view()).posts.map((p) => p.id);
const slides = async (id: string) => (await view()).posts.find((p) => p.id === id)!.slides.map((s) => s.photoId);

const tune = {
  id: 1640157165, title: "Golden Hour", artist: "Sample Artist", part: "",
  art: "https://is1-ssl.mzstatic.com/image/a.jpg", preview: "https://audio-ssl.itunes.apple.com/a.m4a", link: "https://music.apple.com/us/album/a/1",
};
const find = async (id: string, as: Actor = owner) => (await view(as)).posts.find((p) => p.id === id)!;

describe("saving photos together", () => {
  const files = async (id: string) => { await writeFile(photoKey(id, "full"), new ArrayBuffer(100)); await writeFile(photoKey(id, "thumb"), new ArrayBuffer(10)); };
  const many = (...ids: string[]): Action => ({ type: "registerPhotos", photos: ids.map((id) => ({ id, width: 1080, height: 1350, stats: null })) });

  it("saves a batch in the order it was chosen", async () => {
    for (const id of ["photo-x1", "photo-x2", "photo-x3"]) await files(id);
    await perform(db, owner, many("photo-x1", "photo-x2", "photo-x3"));
    expect((await view()).photos.map((p) => p.id)).toEqual(["photo-x3", "photo-x2", "photo-x1"]);
  });
  it("saves nothing if one file never arrived", async () => {
    await files("photo-y1");
    await expect(perform(db, owner, many("photo-y1", "photo-gone"))).rejects.toThrow(/didn't finish/);
    expect((await view()).photos).toHaveLength(0);
  });
  it("keeps a friend's batch out of sight until it's accepted", async () => {
    await files("photo-z1"); await files("photo-z2");
    await perform(db, sam, many("photo-z1", "photo-z2"));
    expect((await view()).photos.every((p) => !p.approved && p.addedBy === "person-sam")).toBe(true);
    expect((await view(lee)).photos).toHaveLength(0);
  });
});

describe("videos", () => {
  const clip = (id: string): Action => ({ type: "registerPhotos", photos: [{ id, width: 1080, height: 1920, stats: null, seconds: 3.2 }] });
  const stills = async (id: string) => { await writeFile(photoKey(id, "full"), new ArrayBuffer(100)); await writeFile(photoKey(id, "thumb"), new ArrayBuffer(10)); };

  it("needs the clip as well as its still, and counts and deletes all of it", async () => {
    await stills("video-a1");
    await expect(perform(db, owner, clip("video-a1"))).rejects.toThrow(/Try that video again/);
    await writeFile(photoKey("video-a1", "video"), new ArrayBuffer(5000));
    await perform(db, owner, clip("video-a1"));
    const s = await view();
    expect(s.photos[0]).toMatchObject({ id: "video-a1", seconds: 3.2 });
    expect(s.storage!.used).toBe(5110);
    await perform(db, owner, { type: "deletePhotos", photoIds: ["video-a1"] });
    expect(await fileSize(photoKey("video-a1", "video"))).toBeNull();
  });
  it("hands over just the part a browser asks for", async () => {
    await writeFile(photoKey("video-b1", "video"), new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).buffer);
    const ask = async (range: string | null) => {
      const r = (await readVideo("video-b1", range))!;
      return [r.status, r.headers.get("content-range"), [...new Uint8Array(await r.arrayBuffer())].join("")];
    };
    expect(await ask(null)).toEqual([200, null, "0123456789"]);
    expect(await ask("bytes=0-1")).toEqual([206, "bytes 0-1/10", "01"]);
    expect(await ask("bytes=7-")).toEqual([206, "bytes 7-9/10", "789"]);
    expect(await ask("bytes=-2")).toEqual([206, "bytes 8-9/10", "89"]);
    expect(await ask("bytes=50-")).toEqual([416, "bytes */10", ""]);
    expect(await readVideo("video-none", null)).toBeNull();
  });
});

describe("songs and stories", () => {
  it("allows twenty photos in a post and refuses the next one", async () => {
    const ids = Array.from({ length: 21 }, (_, i) => `photo-n${i}`);
    for (const id of ids) await photo(id);
    await post("post-20", ...ids.slice(0, 20));
    expect(await slides("post-20")).toEqual(ids.slice(0, 20));
    await expect(perform(db, owner, { type: "addPhotos", postId: "post-20", photoIds: [ids[20]], role: "slide" })).rejects.toThrow(/20 photos/);
    expect(action.safeParse({ type: "createPost", id: "post-21", photoIds: ids, caption: "" }).success).toBe(false);
  });

  it("keeps a song on a post, and takes it off again", async () => {
    await photo("photo-a"); await post("post-1a", "photo-a");
    await perform(db, owner, { type: "setSong", postId: "post-1a", song: tune });
    expect((await find("post-1a")).song).toEqual(tune);
    await perform(db, owner, { type: "setSong", postId: "post-1a", song: null });
    expect((await find("post-1a")).song).toBeNull();
  });

  it("only takes song links that point at Apple", () => {
    const set = (over: object) => action.safeParse({ type: "setSong", postId: "post-1a", song: { ...tune, ...over } }).success;
    expect(set({})).toBe(true);
    for (const bad of ["https://evil.example/a.m4a", "http://audio-ssl.itunes.apple.com/a", "https://itunes.apple.com.evil.example/a", "https://evilitunes.apple.com.x/a", "javascript:alert(1)"]) {
      expect(set({ preview: bad }), bad).toBe(false); expect(set({ art: bad }), bad).toBe(false); expect(set({ link: bad }), bad).toBe(false);
    }
  });

  it("lets a friend suggest a song, but not set one", async () => {
    await photo("photo-a"); await post("post-1a", "photo-a");
    await expect(perform(db, sam, { type: "setSong", postId: "post-1a", song: tune })).rejects.toMatchObject({ status: 403 });
    await perform(db, sam, { type: "suggest", action: { type: "setSong", postId: "post-1a", song: tune }, note: "" });
    expect((await find("post-1a")).song).toBeNull();
    await perform(db, owner, { type: "decide", suggestionId: (await view()).suggestions[0].id, accept: true });
    expect(await find("post-1a")).toMatchObject({ song: tune, credits: ["person-sam"] });
  });

  it("makes a story screen-shaped and off the grid, showing wider photos whole", async () => {
    await photo("photo-a"); await photo("photo-b"); await photo("photo-c");
    await db.update(schema.photos).set({ width: 1080, height: 1920 }).where(eq(schema.photos.id, "photo-b"));
    const make: Action = { type: "createPost", id: "story-1", photoIds: ["photo-a", "photo-b"], caption: "", kind: "story" };
    const guess = predict(await view(), make);
    await perform(db, owner, make);
    const s = await find("story-1");
    expect(s).toMatchObject({ kind: "story", ratio: "9:16" });
    expect(s.slides.map((f) => !!f.fit)).toEqual([true, false]);
    expect(guess.posts[0].slides).toEqual(s.slides);
    await perform(db, owner, { type: "addPhotos", postId: "story-1", photoIds: ["photo-c"], role: "slide" });
    expect((await find("story-1")).slides[2].fit).toBe(true);
    await perform(db, owner, { type: "framePhoto", postId: "story-1", photoId: "photo-a", focusX: 0.2, focusY: 0.5, zoom: 1, fit: false });
    expect((await find("story-1")).slides[0].fit).toBeUndefined();
    await expect(perform(db, owner, { type: "updatePost", postId: "story-1", ratio: "1:1" })).rejects.toThrow();
    await expect(perform(db, owner, { type: "updatePost", postId: "story-1", pinned: true })).rejects.toThrow();

    expect(storiesOf(await view())).toEqual([]);
    await perform(db, owner, { type: "updatePost", postId: "story-1", status: "draft" });
    expect(storiesOf(await view()).map((p) => p.id)).toEqual(["story-1"]);
    expect(feedOf(await view())).toEqual([]);
    await perform(db, owner, { type: "updatePost", postId: "story-1", status: "posted" });
    expect(storiesOf(await view())).toEqual([]);
  });
});

describe("permissions", () => {
  it("refuses every owner-only action from a friend", async () => {
    await photo("photo-a"); await post("post-1a", "photo-a");
    const tries: Action[] = [
      { type: "setCaption", postId: "post-1a", caption: "hacked" },
      { type: "movePost", postId: "post-1a", index: 0 },
      { type: "deletePost", postId: "post-1a" },
      { type: "updatePost", postId: "post-1a", hidden: true },
      { type: "deletePhotos", photoIds: ["photo-a"] },
      { type: "invite", name: "Mallory" },
      { type: "revoke", personId: "person-lee" },
      { type: "updateProfile", name: "Nope" },
      { type: "addPastPosts", posts: [{ id: "post-9z", photoId: "photo-a" }], ratio: "3:4", before: null },
      { type: "decide", suggestionId: "whatever", accept: true },
    ];
    for (const a of tries) await expect(perform(db, sam, a), a.type).rejects.toMatchObject({ status: 403 });
    expect((await view()).posts[0].caption).toBe("");
  });

  it("hides private notes, other people's suggestions and pending photos from friends", async () => {
    await photo("photo-a"); await post("post-1a", "photo-a");
    await perform(db, owner, { type: "updatePost", postId: "post-1a", notes: "secret plan" });
    await photo("photo-lee", lee);
    await perform(db, lee, { type: "suggest", action: { type: "addPhotos", postId: "post-1a", photoIds: ["photo-lee"], role: "slide" }, note: "" });
    const s = await view(sam);
    expect(JSON.stringify(s)).not.toContain("secret plan");
    expect(s.suggestions).toEqual([]);
    expect(s.photos.map((p) => p.id)).toEqual(["photo-a"]);
    expect(s.people).toEqual([]);
  });

  it("stops a friend from suggesting with someone else's pending photo", async () => {
    await photo("photo-lee", lee);
    await expect(perform(db, sam, {
      type: "suggest", action: { type: "createPost", id: "post-x1", photoIds: ["photo-lee"], caption: "" }, note: "",
    })).rejects.toMatchObject({ status: 404 });
  });

  it("only lets a friend withdraw or delete their own things", async () => {
    await photo("photo-a"); await post("post-1a", "photo-a");
    await perform(db, lee, { type: "suggest", action: { type: "setCaption", postId: "post-1a", caption: "lee's" }, note: "" });
    await perform(db, lee, { type: "comment", id: "comment-1", postId: "post-1a", body: "hi" });
    const id = (await view()).suggestions[0].id;
    await perform(db, sam, { type: "withdraw", suggestionId: id });
    await perform(db, sam, { type: "deleteComment", id: "comment-1" });
    const s = await view();
    expect(s.suggestions).toHaveLength(1);
    expect(s.posts[0].comments).toHaveLength(1);
  });
});

describe("posts", () => {
  it("puts new posts first and reorders them", async () => {
    for (const x of ["a", "b", "c"]) { await photo(`photo-${x}`); await post(`post-${x}1`, `photo-${x}`); }
    expect(await order()).toEqual(["post-c1", "post-b1", "post-a1"]);
    await perform(db, owner, { type: "movePost", postId: "post-c1", index: 2 });
    expect(await order()).toEqual(["post-b1", "post-a1", "post-c1"]);
    await perform(db, owner, { type: "movePost", postId: "post-c1", index: 99 });
    expect(await order()).toEqual(["post-b1", "post-a1", "post-c1"]);
  });

  it("swaps an alternate cover with the current one", async () => {
    for (const x of ["a", "b", "c"]) await photo(`photo-${x}`);
    await post("post-1a", "photo-a", "photo-b");
    await perform(db, owner, { type: "addPhotos", postId: "post-1a", photoIds: ["photo-c"], role: "alternate" });
    await perform(db, owner, { type: "setCover", postId: "post-1a", photoId: "photo-c" });
    expect(await slides("post-1a")).toEqual(["photo-c", "photo-b"]);
    expect((await view()).posts[0].alternates.map((x) => x.photoId)).toEqual(["photo-a"]);
  });

  it("keeps at least one photo in a post and protects photos in use", async () => {
    await photo("photo-a"); await post("post-1a", "photo-a");
    await expect(perform(db, owner, { type: "removeFromPost", postId: "post-1a", photoId: "photo-a" })).rejects.toThrow(/at least one/);
    await expect(perform(db, owner, { type: "deletePhotos", photoIds: ["photo-a"] })).rejects.toMatchObject({ status: 409 });
    expect(await fileSize(photoKey("photo-a", "full"))).toBe(100);
    await perform(db, owner, { type: "deletePost", postId: "post-1a" });
    await perform(db, owner, { type: "deletePhotos", photoIds: ["photo-a"] });
    expect(await fileSize(photoKey("photo-a", "full"))).toBeNull();
  });

  it("allows only three pinned posts", async () => {
    for (const x of ["a", "b", "c", "d"]) { await photo(`photo-${x}`); await post(`post-${x}1`, `photo-${x}`); }
    for (const x of ["a", "b", "c"]) await perform(db, owner, { type: "updatePost", postId: `post-${x}1`, pinned: true });
    await expect(perform(db, owner, { type: "updatePost", postId: "post-d1", pinned: true })).rejects.toThrow(/three/);
  });

  it("won't register a photo whose upload never arrived", async () => {
    await expect(perform(db, owner, { type: "registerPhoto", id: "photo-ghost", width: 1, height: 1, stats: null })).rejects.toThrow(/didn't finish/);
  });
});

describe("suggestions", () => {
  const suggest = (a: Extract<Action, { type: "suggest" }>["action"], who: Actor = sam) =>
    perform(db, who, { type: "suggest", action: a, note: "try this" });
  const accept = async (yes = true) => {
    const s = (await view()).suggestions.find((x) => x.status === "open")!;
    return perform(db, owner, { type: "decide", suggestionId: s.id, accept: yes });
  };
  beforeEach(async () => {
    for (const x of ["a", "b"]) await photo(`photo-${x}`);
    await post("post-1a", "photo-a", "photo-b"); await photo("photo-z"); await post("post-2b", "photo-z");
  });

  it("changes nothing until accepted, then applies and credits", async () => {
    await suggest({ type: "setCaption", postId: "post-1a", caption: "golden hour" });
    expect((await view()).posts.find((p) => p.id === "post-1a")!.caption).toBe("");
    await accept();
    const p = (await view()).posts.find((x) => x.id === "post-1a")!;
    expect(p.caption).toBe("golden hour");
    expect(p.credits).toEqual(["person-sam"]);
  });

  it("passing leaves the post alone", async () => {
    await suggest({ type: "movePost", postId: "post-1a", index: 0 });
    const before = await order();
    await accept(false);
    expect(await order()).toEqual(before);
  });

  it("applies cover, order, position, added photos and whole posts", async () => {
    await suggest({ type: "setCover", postId: "post-1a", photoId: "photo-b" }); await accept();
    expect(await slides("post-1a")).toEqual(["photo-b", "photo-a"]);
    await suggest({ type: "orderSlides", postId: "post-1a", photoIds: ["photo-a", "photo-b"] }); await accept();
    expect(await slides("post-1a")).toEqual(["photo-a", "photo-b"]);
    await suggest({ type: "movePost", postId: "post-1a", index: 0 }); await accept();
    expect((await order())[0]).toBe("post-1a");
    await photo("photo-sam", sam);
    expect((await view()).photos.find((p) => p.id === "photo-sam")!.approved).toBe(false);
    await suggest({ type: "addPhotos", postId: "post-1a", photoIds: ["photo-sam"], role: "slide" }); await accept();
    expect(await slides("post-1a")).toEqual(["photo-a", "photo-b", "photo-sam"]);
    expect((await view()).photos.find((p) => p.id === "photo-sam")!.approved).toBe(true);
    await suggest({ type: "createPost", id: "post-new", photoIds: ["photo-sam"], caption: "from sam" }); await accept();
    expect((await view()).posts.find((p) => p.id === "post-new")!.caption).toBe("from sam");
  });

  it("refuses an outdated order without half-applying it", async () => {
    await suggest({ type: "orderSlides", postId: "post-1a", photoIds: ["photo-b", "photo-a"] });
    await perform(db, owner, { type: "removeFromPost", postId: "post-1a", photoId: "photo-b" });
    await expect(accept()).rejects.toMatchObject({ status: 409 });
    expect((await view()).suggestions[0].status).toBe("open");
    expect(await slides("post-1a")).toEqual(["photo-a"]);
  });

  it("replaces a friend's earlier idea of the same kind, and decides only once", async () => {
    await suggest({ type: "setCaption", postId: "post-1a", caption: "one" });
    await suggest({ type: "setCaption", postId: "post-1a", caption: "two" });
    const s = (await view()).suggestions;
    expect(s).toHaveLength(1);
    await accept();
    await expect(perform(db, owner, { type: "decide", suggestionId: s[0].id, accept: true })).rejects.toMatchObject({ status: 409 });
  });
});

it("limits repeated login attempts, then resets", async () => {
  const t = 1_000_000;
  const tries = await Promise.all(Array.from({ length: 10 }, () => allowAttempt(db, "k", 8, 1000, t)));
  expect(tries.filter(Boolean)).toHaveLength(8);
  expect(await allowAttempt(db, "k", 8, 1000, t + 2000)).toBe(true);
});

describe("past posts", () => {
  const add = (ids: string[], before: string | null) =>
    perform(db, owner, { type: "addPastPosts", posts: ids.map((id) => ({ id: `post-${id}`, photoId: `photo-${id}` })), ratio: "3:4", before });
  const make = async (...ids: string[]) => { for (const id of ids) await photo(`photo-${id}`); };

  it("go at the end in the order given, already marked as posted", async () => {
    await make("p1", "p2", "p3", "d1");
    await post("post-d1", "photo-d1");
    await add(["p1", "p2", "p3"], null);
    expect(await order()).toEqual(["post-d1", "post-p1", "post-p2", "post-p3"]);
    expect((await view()).posts.map((p) => p.status).slice(1)).toEqual(["posted", "posted", "posted"]);
    expect((await view()).posts[1].ratio).toBe("3:4");
  });
  it("slot in above a given post without moving the others", async () => {
    await make("p1", "p2", "p3", "p4", "d1");
    await post("post-d1", "photo-d1");
    await add(["p3", "p4"], null);
    await add(["p1", "p2"], "post-p3");
    expect(await order()).toEqual(["post-d1", "post-p1", "post-p2", "post-p3", "post-p4"]);
  });
  it("can go above the very first post", async () => {
    await make("p1", "p2");
    await add(["p2"], null);
    await add(["p1"], "post-p2");
    expect(await order()).toEqual(["post-p1", "post-p2"]);
  });
  it("still lets a new plan land on top and be moved between them", async () => {
    await make("p1", "p2", "n1");
    await add(["p1", "p2"], null);
    await post("post-n1", "photo-n1");
    expect((await order())[0]).toBe("post-n1");
    await perform(db, owner, { type: "movePost", postId: "post-n1", index: 1 });
    expect(await order()).toEqual(["post-p1", "post-n1", "post-p2"]);
  });
  it("adds nothing at all if one photo is missing", async () => {
    await make("p1");
    await expect(add(["p1", "gone"], null)).rejects.toThrow();
    expect(await order()).toEqual([]);
  });
});
