import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { makeShot } from "../profile-shot.mjs";
import { makePhoto } from "../photos.mjs";
import { noAxe, order, ownerWithFeed, problems, state, tab } from "./helpers";

test.describe.configure({ mode: "serial" });
let ctx: BrowserContext, me: Page;
test.beforeAll(async ({ browser }) => { ({ ctx, me } = await ownerWithFeed(browser)); });
test.afterAll(async () => { await ctx.close(); expect(problems).toEqual([]); });

type Post = { id: string; status: string; slides: { photoId: string }[] };
const range = (count: number, from = 0) => Array.from({ length: count }, (_, i) => i + from);
const shot = async (name: string, o: { posts: number[]; scroll?: number }) => ({ name: `${name}.png`, mimeType: "image/png", buffer: await makeShot({ nav: 230, ...o }) });
const add = () => me.locator("dialog").getByRole("button", { name: /^Add \d+ posts?$/ });
const posted = async () => ((await state(me)).posts as Post[]).filter((p) => p.status === "posted");

test("two overlapping screenshots become posts, once each and in order", async () => {
  await tab(me, "Feed");
  await me.getByRole("button", { name: "From screenshots" }).click();
  await noAxe(me, "steps");
  await me.screenshot({ path: test.info().outputPath("steps.png") });
  const posts = range(12, 10);
  // Picked in the wrong order on purpose.
  await me.getByTestId("screenshots").setInputFiles([await shot("b", { posts, scroll: 1500 }), await shot("a", { posts })]);
  await expect(add()).toHaveText("Add 12 posts", { timeout: 30_000 });
  await noAxe(me, "preview");
  await me.screenshot({ path: test.info().outputPath("preview.png") });
  await me.getByRole("button", { name: "Post 12", exact: true }).click();
  await expect(add()).toHaveText("Add 11 posts");
  const before = await order(me);
  await add().click();
  await expect(me.getByText("11 posts added")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await posted()).length).toBe(11);
  const now = await order(me);
  expect(now.slice(0, 3)).toEqual(before.slice(0, 3));
  expect(now).toHaveLength(14);
  await me.screenshot({ path: test.info().outputPath("feed.png") });

  // Each stored picture is compared with the photo it should be, so a wrong order can't pass.
  const looks = await me.evaluate(async ({ ids, want }) => {
    const small = async (src: string) => {
      const i = new Image(); i.src = src; await i.decode();
      const c = document.createElement("canvas"); c.width = c.height = 12;
      const x = c.getContext("2d")!; x.drawImage(i, 0, 0, 12, 12);
      return [...x.getImageData(0, 0, 12, 12).data];
    };
    const refs = await Promise.all(want.map(small));
    return Promise.all(ids.map(async (id) => {
      const s = await small(`/api/photos/${id}?size=thumb`);
      const far = refs.map((r) => r.reduce((t, v, i) => t + Math.abs(v - s[i]), 0));
      return far.indexOf(Math.min(...far));
    }));
  }, { ids: (await posted()).map((p) => p.slides[0].photoId), want: await Promise.all(posts.map(async (n) => `data:image/jpeg;base64,${(await makePhoto(n, 600, 800)).toString("base64")}`)) });
  expect(looks).toEqual(range(11));
});

test("a later screenshot adds only what's new, above the rest", async () => {
  const old = (await posted()).map((p) => p.id);
  await me.getByRole("button", { name: "From screenshots" }).click();
  await me.getByTestId("screenshots").setInputFiles([await shot("later", { posts: [30, 31, ...range(10, 10)] })]);
  await expect(add()).toHaveText("Add 2 posts", { timeout: 30_000 });
  await expect(me.getByText("Already here")).toHaveCount(4);
  await add().click();
  await expect(me.getByText("2 posts added")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await posted()).length).toBe(13);
  expect((await posted()).map((p) => p.id).slice(2)).toEqual(old);
});

test("something that isn't a profile screenshot gets a clear answer", async () => {
  await me.getByRole("button", { name: "From screenshots" }).click();
  await me.getByTestId("screenshots").setInputFiles([{ name: "x.jpg", mimeType: "image/jpeg", buffer: await makePhoto(5) }]);
  await expect(me.getByText(/^No complete rows of posts found/)).toBeVisible({ timeout: 30_000 });
});
