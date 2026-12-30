import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { camera } from "../camera.mjs";
import { file, noAxe, ownerWithFeed, phone, problems, send, state, tab } from "./helpers";

test.describe.configure({ mode: "serial" });
let ctx: BrowserContext, me: Page, id: string;
test.beforeAll(async ({ browser }) => { ({ ctx, me } = await ownerWithFeed(browser)); });
test.afterAll(async () => { await ctx.close(); expect(problems).toEqual([]); });

// Playwright's Chromium has no H.264, which is what phones record.
const clip = () => ({ name: "beach.mov", mimeType: "video/quicktime", buffer: readFileSync(`tests/clips/${phone() ? "h264" : "vp9"}.mp4`) });
const at = (v: Locator) => v.evaluate((e: HTMLVideoElement) => e.currentTime);
const muted = (v: Locator) => v.evaluate((e: HTMLVideoElement) => e.muted);

test("a video comes in beside a photo", async () => {
  await tab(me, "Workshop");
  await me.getByTestId("import").first().setInputFiles([clip(), await file(5)]);
  await expect(me.getByRole("button", { name: "Loose video" })).toHaveCount(1, { timeout: 30_000 });
  await expect(me.getByRole("button", { name: "Loose photo" })).toHaveCount(1);
  await expect(me.getByRole("button", { name: "Loose video" })).toContainText("0:03");
  const v = (await state(me)).photos.find((p: { seconds: number | null }) => p.seconds);
  id = v.id;
  expect(v).toMatchObject({ width: 360, height: 640 });
  expect(v.stats.palette.length).toBeGreaterThan(0);
  const got = await me.evaluate(async (url) => {
    const part = await fetch(url, { headers: { Range: "bytes=0-1" } });
    const all = await fetch(url);
    return { status: part.status, range: part.headers.get("content-range"), type: all.headers.get("content-type"), text: new TextDecoder("latin1").decode(await all.arrayBuffer()) };
  }, `/api/photos/${id}?size=video`);
  expect(got).toMatchObject({ status: 206, type: "video/mp4" });
  expect(got.range).toMatch(/^bytes 0-1\/\d+$/);
  expect(got.text).not.toContain("+42.3601");
});

test("something that only claims to be a video is turned away", async () => {
  await me.getByTestId("import").first().setInputFiles([{ name: "x.mp4", mimeType: "video/mp4", buffer: Buffer.from("not a video") }]);
  await expect(me.getByText(/That video couldn't be read/)).toBeVisible({ timeout: 15_000 });
});

test("a digital camera's AVI is converted into something that plays", async () => {
  await me.getByTestId("import").first().setInputFiles([{ name: "MVI_0042.AVI", mimeType: "", buffer: await camera("avi") }]);
  await expect(me.getByText(/Converting your video/)).toBeVisible();
  await expect(me.getByRole("button", { name: "Loose video" })).toHaveCount(2, { timeout: 40_000 });
  const v = (await state(me)).photos[0];
  expect(v).toMatchObject({ width: 320, height: 240 });
  // Its colours are measured afterwards, like a synced photo's.
  await expect.poll(async () => (await state(me)).photos[0].stats?.palette.length ?? 0, { timeout: 15_000 }).toBeGreaterThan(0);
  if (phone()) { // Playwright's Chromium has no H.264, which is what it's converted to.
    expect(await me.evaluate(async (src) => {
      const e = Object.assign(document.createElement("video"), { muted: true, playsInline: true, src });
      await e.play();
      return e.videoWidth;
    }, `/api/photos/${v.id}?size=video`)).toBe(320);
  }
  await send(me, { type: "deletePhotos", photoIds: [v.id] });
  await me.reload();
  await expect(me.getByRole("button", { name: "Loose video" })).toHaveCount(1);
});

test("it plays in the editor and the preview, with sound when asked", async () => {
  await me.getByRole("button", { name: "Loose video" }).click();
  await me.getByRole("button", { name: "Loose photo" }).click();
  await expect(me.getByText("2 items")).toBeVisible();
  await me.getByRole("button", { name: "One carousel" }).click();
  await expect.poll(() => at(me.locator("[data-stage] video")), { timeout: 15_000 }).toBeGreaterThan(0);
  await expect(me.getByRole("button", { name: "Video 1 of 2" })).toBeVisible();
  await noAxe(me, "video editor");
  await me.getByRole("button", { name: "Preview", exact: true }).click();
  const view = me.getByRole("dialog", { name: "Preview" }), v = view.locator("video");
  await expect.poll(() => at(v), { timeout: 15_000 }).toBeGreaterThan(0);
  expect(await muted(v)).toBe(true);
  await view.getByRole("button", { name: "Turn sound on" }).click();
  await expect.poll(() => muted(v)).toBe(false);
  await view.getByRole("group", { name: "Photos" }).evaluate((e) => { e.scrollLeft = e.clientWidth; });
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.paused)).toBe(true);
  await expect(view.getByRole("button", { name: /Turn sound/ })).toHaveCount(0);
  await view.getByRole("button", { name: "Close" }).click();
  await expect(view).toHaveCount(0);
});

test("posting hands over the clip itself", async () => {
  test.skip(phone(), "phones open the share sheet");
  await me.getByRole("button", { name: "Post it" }).click();
  await expect(me.getByText(/set their crop in Instagram/)).toBeVisible();
  const names: string[] = [];
  me.on("download", (d) => names.push(d.suggestedFilename()));
  await me.getByRole("button", { name: "Download 2 items" }).click();
  await expect.poll(() => names).toEqual(["post-01.mp4", "post-02.jpg"]);
});

test("a video story plays to its end, then closes", async () => {
  await send(me, { type: "createPost", id: "story-clip", photoIds: [id], caption: "", kind: "story" });
  await me.goto("/workshop");
  await me.getByRole("button", { name: /Open story/ }).click();
  await me.getByRole("button", { name: "Play", exact: true }).click();
  const story = me.getByRole("dialog", { name: "Story preview" });
  await expect.poll(() => at(story.locator("video")), { timeout: 15_000 }).toBeGreaterThan(0.2);
  await story.getByRole("button", { name: "Pause" }).click();
  const held = await at(story.locator("video"));
  await me.waitForTimeout(3500);
  expect(await at(story.locator("video"))).toBeCloseTo(held, 0);
  await story.getByRole("button", { name: "Resume" }).click();
  await expect(story).toHaveCount(0, { timeout: 10_000 });
});
