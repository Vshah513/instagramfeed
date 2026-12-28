import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import sharp from "sharp";
import { phone, watch, file, tab, tiles, state, noAxe, shut, problems } from "./helpers";

test.describe.configure({ mode: "serial" });
let ctx: BrowserContext, me: Page;
const asked: string[] = [];

/** One silent second, so the player has something real to play. */
const wav = (() => {
  const n = 8000, b = Buffer.alloc(44 + n, 128);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
})();
const hit = (id: number, trackName: string, artistName: string) => ({
  kind: "song", trackId: id, trackName, artistName, artworkUrl100: `https://is1-ssl.mzstatic.com/${id}/100x100bb.jpg`,
  previewUrl: `https://audio-ssl.itunes.apple.com/${id}.m4a`, trackViewUrl: `https://music.apple.com/us/album/${id}`,
});

test.beforeAll(async ({ browser }) => {
  // The offline worker would carry requests past the stand-ins below.
  ctx = await browser.newContext({ ...test.info().project.use, serviceWorkers: "block" });
  const open = { "access-control-allow-origin": "*" };
  await ctx.route(/itunes\.apple\.com\/search/, (r) => {
    asked.push(r.request().url());
    const q = new URL(r.request().url()).searchParams.get("term")!;
    if (q === "broken") return r.fulfill({ status: 403, headers: open, body: "" });
    return r.fulfill({ headers: open, contentType: "text/javascript", body: JSON.stringify({ results: q === "zzzz" ? [] : [hit(11, "Low Sun", "Sample Artist"), hit(12, "Long Way Round", "Another Artist")] }) });
  });
  await ctx.route(/audio-ssl\.itunes\.apple\.com/, (r) => r.fulfill({ headers: open, contentType: "audio/wav", body: wav }));
  const art = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#c2703d" } }).jpeg().toBuffer();
  await ctx.route(/mzstatic\.com/, (r) => r.fulfill({ contentType: "image/jpeg", body: art }));
  me = await ctx.newPage(); watch(me);
  await me.goto("/enter");
  await me.getByLabel("Passphrase").fill("proof");
  await me.getByRole("button", { name: "Open", exact: true }).click();
  await me.getByTestId("import").first().setInputFiles(await Promise.all(Array.from({ length: 9 }, (_, i) => file(i))));
  await expect(me.getByRole("button", { name: "Loose photo" })).toHaveCount(9, { timeout: 50_000 });
});
test.afterAll(async () => { await ctx.close(); expect(problems).toEqual([]); });
const loose = () => me.getByRole("button", { name: "Loose photo" });

test("add a song to a carousel", async () => {
  for (const i of [0, 1, 2, 3, 4, 5]) await loose().nth(i).click();
  await me.getByRole("button", { name: "One carousel" }).click();
  await expect(me.getByText("6 of 20 photos.")).toBeVisible();
  await me.getByRole("button", { name: "Add a song" }).click();
  const box = me.getByRole("searchbox", { name: "Search songs" });
  await box.fill("zzzz"); await expect(me.getByText("Nothing found for “zzzz”.")).toBeVisible();
  await box.fill("broken"); await expect(me.getByText("Song search isn't answering.")).toBeVisible();
  await box.fill("low sun");
  await expect(me.getByText("Long Way Round")).toBeVisible();
  // With media=music, iPhones get sent to the Music app and the search fails.
  expect(asked.every((u) => !u.includes("media="))).toBe(true);
  await noAxe(me, "song search");
  await me.getByRole("button", { name: "Use Low Sun by Sample Artist" }).click();
  await expect(box).toHaveCount(0);
  await me.getByLabel("Part to use").fill("The chorus");
  await me.getByLabel("Part to use").blur();
  await expect.poll(async () => (await state(me)).posts[0].song).toMatchObject({ title: "Low Sun", part: "The chorus", art: expect.stringContaining("200x200") });
});

test("the preview shows every photo, the song and the sound button", async () => {
  await me.getByRole("button", { name: "Preview", exact: true }).click();
  const view = me.getByRole("dialog", { name: "Preview" });
  await expect(view.getByText("1/6")).toBeVisible();
  await expect(view.getByText("Sample Artist · Low Sun")).toBeVisible();
  await expect(view.getByRole("button", { name: /Turn sound/ })).toBeVisible();
  if (phone()) await view.getByRole("group", { name: "Photos" }).evaluate((e) => { e.scrollLeft = e.clientWidth * 5; });
  else for (let i = 2; i <= 6; i++) { await view.getByRole("button", { name: "Next photo" }).click(); await expect(view.getByText(`${i}/6`)).toBeVisible(); }
  await expect(view.getByText("6/6")).toBeVisible();
  await noAxe(me, "post preview");
  await view.getByRole("button", { name: "Close" }).click();
  await expect(view).toHaveCount(0);
  await shut(me);
});

test("build a story and play it from the profile", async () => {
  await tab(me, "Workshop");
  await expect(loose()).toHaveCount(3);
  await loose().nth(0).click(); await loose().nth(1).click();
  await me.getByRole("button", { name: "Story", exact: true }).click();
  await expect.poll(async () => (await state(me)).posts.find((p: { kind: string }) => p.kind === "story")?.slides.length).toBe(2);
  await expect(me.getByText("Second Eye")).toHaveCount(0);
  await expect(me.getByRole("radio", { name: "Whole", exact: true })).toBeChecked();
  await me.getByRole("radio", { name: "Fill", exact: true }).click();
  await expect(me.getByRole("slider", { name: "Zoom" })).toBeVisible();
  await noAxe(me, "story editor");
  await me.getByRole("button", { name: "Try it on" }).click();
  await expect(tiles(me)).toHaveCount(0);
  await me.getByRole("button", { name: "Play your planned story" }).click();
  const story = me.getByRole("dialog", { name: "Story preview" });
  const shown = () => story.locator("[data-photo]").getAttribute("data-photo");
  const want = (await state(me)).posts.find((p: { kind: string }) => p.kind === "story").slides.map((s: { photoId: string }) => s.photoId);
  await expect.poll(shown).toBe(want[0]);
  await noAxe(me, "story player");
  await story.getByRole("button", { name: "Next photo" }).click();
  await expect.poll(shown).toBe(want[1]);
  await story.getByRole("button", { name: "Previous photo" }).click();
  await expect.poll(shown).toBe(want[0]);
  await story.getByRole("button", { name: "Pause" }).click();
  await me.waitForTimeout(6000);
  expect(await shown()).toBe(want[0]);
  // Left alone, it moves on by itself and closes at the end.
  await story.getByRole("button", { name: "Resume" }).click();
  await expect.poll(shown, { timeout: 9000 }).toBe(want[1]);
  await expect(story).toHaveCount(0, { timeout: 9000 });
});

test("a story takes a song, and posting hands over full screens", async () => {
  await tab(me, "Workshop");
  // On a laptop the story is still open beside the profile.
  if (phone()) await me.getByRole("button", { name: /Open story: 2 photos/ }).click();
  await me.getByRole("button", { name: "Add a song" }).click();
  await me.getByRole("searchbox", { name: "Search songs" }).fill("round");
  await me.getByRole("button", { name: "Use Long Way Round by Another Artist" }).click();
  await me.getByRole("button", { name: "Play", exact: true }).click();
  const story = me.getByRole("dialog", { name: "Story preview" });
  await expect(story.getByText("Another Artist · Long Way Round")).toBeVisible();
  await expect(story.getByRole("button", { name: /Turn sound/ })).toBeVisible();
  await me.keyboard.press("Escape");
  await expect(story).toHaveCount(0);
  if (phone()) return;
  await me.getByRole("button", { name: "Post it" }).click();
  await expect(me.getByText(/search for it under Music/)).toBeVisible();
  const [d] = await Promise.all([me.waitForEvent("download"), me.getByRole("button", { name: /^Download/ }).click()]);
  expect(d.suggestedFilename()).toMatch(/^story-/);
  expect(await sharp((await d.path())!).metadata()).toMatchObject({ width: 1080, height: 1920, format: "jpeg" });
  await me.getByRole("button", { name: "It's posted" }).click();
  await expect(me.getByText("Marked as posted.")).toBeVisible();
  await expect(me.getByRole("button", { name: "Edit profile photo" })).toBeVisible();
});
