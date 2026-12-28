import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import sharp from "sharp";
import { phone, watch, file, tab, tiles, order, state, send, noAxe, shut, problems } from "./helpers";

test.describe.configure({ mode: "serial" });
let ctx: BrowserContext, me: Page;
test.beforeAll(async ({ browser }) => { ctx = await browser.newContext(test.info().project.use); me = await ctx.newPage(); watch(me); });
test.afterAll(async () => { await ctx.close(); expect(problems).toEqual([]); });

test("nothing is reachable without signing in", async ({ request }) => {
  expect((await request.get("/api/state")).status()).toBe(401);
  expect((await request.get("/api/photos/anything-at-all")).status()).toBe(401);
  expect((await request.post("/api/act", { data: { type: "deletePost", postId: "x-post-1" } })).status()).toBe(401);
  expect((await request.post("/api/instagram/sync")).status()).toBe(401);
  expect((await request.get("/api/cron/refresh-token")).status()).toBe(401);
});

test("sign in", async () => {
  await me.goto("/workshop");
  await expect(me).toHaveURL(/enter/);
  await me.getByLabel("Passphrase").fill("wrong");
  await me.getByRole("button", { name: "Open", exact: true }).click();
  // The first request also sets up this run's database.
  await expect(me.getByText("That's not it.")).toBeVisible({ timeout: 25_000 });
  await noAxe(me, "enter");
  await me.getByLabel("Passphrase").fill("proof");
  await me.getByRole("button", { name: "Open", exact: true }).click();
  await expect(me.getByRole("button", { name: "Choose photos" })).toBeVisible();
});

test("a photo that can't be read doesn't hold up the others", async () => {
  const broken = { name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") };
  await me.getByTestId("import").first().setInputFiles([broken, await file(9)]);
  await expect(me.getByText("One photo couldn't be added.")).toBeVisible({ timeout: 15_000 });
  await expect(me.getByRole("button", { name: "Loose photo" })).toHaveCount(1);
  await send(me, { type: "deletePhotos", photoIds: (await state(me)).photos.map((p: { id: string }) => p.id) });
  await me.reload();
  await expect(me.getByRole("button", { name: "Choose photos" })).toBeVisible();
});

test("many photos show at once, and a failed group save is retried", async () => {
  // Inside the page, because the service worker carries WebKit's requests past Playwright's routes.
  await me.evaluate(() => {
    const real = window.fetch;
    window.fetch = async (url, init) => {
      if (url !== "/api/act") return real(url, init);
      const a = JSON.parse(String(init?.body));
      if (a.type === "registerPhotos" && a.photos.length > 1) {
        document.body.dataset.refused = "yes";
        return Response.json({ error: "No." }, { status: 400 });
      }
      await new Promise((go) => setTimeout(go, 1500)); // long enough for the rest to pile up into a group
      return real(url, init);
    };
  });
  await me.getByTestId("import").first().setInputFiles(await Promise.all([1, 2, 3, 4].map((n) => file(n))));
  await expect(me.getByText("Adding 4…")).toBeVisible();
  await expect(me.getByRole("button", { name: "Loose photo" })).toHaveCount(4, { timeout: 20_000 });
  await expect(me.getByText("No.", { exact: true })).toHaveCount(0);
  await expect(me.locator("body")).toHaveAttribute("data-refused", "yes");
  await send(me, { type: "deletePhotos", photoIds: (await state(me)).photos.map((p: { id: string }) => p.id) });
  await me.reload();
  await expect(me.getByRole("button", { name: "Choose photos" })).toBeVisible();
});

test("giving up on a stuck picker explains why", async () => {
  const input = me.getByTestId("import").first();
  const cancel = () => input.evaluate((e) => e.dispatchEvent(new Event("cancel", { bubbles: true })));
  await cancel(); // not opened from the button, so it counts as open since forever
  await expect(me.getByText(/Photos stuck\?/)).toBeVisible();
});

test("import, build a carousel, try it on the feed", async () => {
  await me.getByTestId("import").first().setInputFiles(await Promise.all([0, 1, 2, 3, 4].map(file)));
  const loose = me.getByRole("button", { name: "Loose photo" });
  await expect(loose).toHaveCount(5, { timeout: 30_000 });
  for (const i of [0, 1, 2]) await loose.nth(i).click();
  await me.getByRole("button", { name: "One carousel" }).click();
  await expect(me.getByText("Second Eye")).toBeVisible();
  await me.getByPlaceholder("What does it say?").fill("Low tide.\nMore inside.");
  await noAxe(me, "editor");
  await me.getByRole("button", { name: "Try it on" }).click();
  await expect(tiles(me)).toHaveCount(1);
  await expect.poll(async () => (await state(me)).posts[0]).toMatchObject({ status: "draft", caption: "Low tide.\nMore inside." });
});

test("reorder the grid from the keyboard, and it sticks", async () => {
  if (!phone()) await shut(me);
  await tab(me, "Workshop");
  const loose = me.getByRole("button", { name: "Loose photo" });
  await expect(loose).toHaveCount(2);
  await loose.nth(0).click(); await loose.nth(1).click();
  await me.getByRole("button", { name: "2 posts" }).click();
  await expect(loose).toHaveCount(0);
  await expect.poll(async () => (await state(me)).posts.length).toBe(3);
  for (const p of (await state(me)).posts) if (p.status === "idea") await send(me, { type: "updatePost", postId: p.id, status: "draft" });
  await me.reload(); await tab(me, "Feed");
  await expect(tiles(me)).toHaveCount(3);
  const before = await order(me);
  const stored = async () => JSON.stringify((await state(me)).posts);
  const unsaved = await stored();
  await tiles(me).first().getByRole("button").first().focus();
  await me.keyboard.press("Space"); await me.waitForTimeout(250);
  await me.keyboard.press("ArrowRight"); await me.waitForTimeout(350);
  await me.keyboard.press("Space");
  const wanted = [before[1], before[0], before[2]];
  await expect.poll(() => order(me)).toEqual(wanted);
  await expect.poll(stored).not.toBe(unsaved); // the screen changes before the save lands
  await me.reload();
  await expect.poll(() => order(me), { timeout: 15_000 }).toEqual(wanted);
});

test("drag a tile with the pointer", async () => {
  test.skip(phone(), "touch dragging is checked by hand on a real phone");
  const before = await order(me);
  const a = (await tiles(me).nth(2).boundingBox())!, b = (await tiles(me).nth(0).boundingBox())!;
  await me.mouse.move(a.x + 40, a.y + 40); await me.mouse.down();
  await me.mouse.move(a.x + 20, a.y + 40, { steps: 4 }); await me.mouse.move(b.x + 40, b.y + 40, { steps: 12 });
  await me.waitForTimeout(250); await me.mouse.up();
  await expect.poll(() => order(me)).toEqual([before[2], before[0], before[1]]);
});

test("profile and highlights", async () => {
  await me.getByRole("button", { name: "Edit profile", exact: true }).click();
  await me.getByLabel("Username").fill("@sample.profile");
  await me.getByLabel("Followers").fill("12,840");
  await me.getByRole("button", { name: "Save" }).click();
  await expect(me.getByText("12.8K")).toBeVisible();
  await expect(me.getByText("sample.profile", { exact: true }).first()).toBeVisible();
  await me.getByRole("button", { name: "New", exact: true }).click();
  await me.getByRole("textbox", { name: "Name" }).fill("Travel");
  await me.getByRole("radio", { name: "plane" }).click();
  await me.getByRole("button", { name: "Save" }).click();
  await expect(me.getByRole("list", { name: "Highlights" }).getByText("Travel")).toBeVisible();
  await expect(me.locator("dialog")).toHaveCount(0);
  await noAxe(me, "feed");
});

test("post it hands over full-size photos in order", async () => {
  test.skip(phone(), "the share sheet is checked by hand on a real phone");
  await tab(me, "Workshop");
  await me.locator("[data-post]").first().click();
  await me.getByRole("button", { name: "Post it" }).click();
  const [d] = await Promise.all([me.waitForEvent("download"), me.getByRole("button", { name: /^Download/ }).click()]);
  expect(await sharp((await d.path())!).metadata()).toMatchObject({ width: 1080, height: 1350, format: "jpeg" });
  await me.getByRole("button", { name: "It's posted" }).click();
  await expect(me.getByText("Marked as posted.")).toBeVisible();
  await shut(me);
});

test("the last feed stays readable offline, and signing out wipes it", async () => {
  test.skip(phone(), "Playwright's WebKit has no service workers");
  await me.goto("/feed");
  await me.evaluate(() => navigator.serviceWorker.ready);
  await me.reload(); await expect(tiles(me).first()).toBeVisible(); await me.waitForTimeout(800);
  await ctx.setOffline(true);
  await me.reload();
  await expect(tiles(me).first()).toBeVisible();
  await expect(me.getByText("Offline. This is your last saved view.")).toBeVisible();
  expect(await tiles(me).first().locator("img").first().evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBeGreaterThan(100);
  await ctx.setOffline(false);
  await me.goto("/people");
  await me.getByRole("button", { name: "Sign out on this device" }).click();
  await expect(me).toHaveURL(/enter/);
  // Only the app's own code may stay. Plans, photos and pages must be gone.
  await expect.poll(() => me.evaluate(async () => (await caches.keys()).filter((k) => !k.startsWith("proof-code")))).toEqual([]);
});
