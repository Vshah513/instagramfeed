import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { watch, file, tab, tiles, state, send, noAxe, shut, problems, ownerWithFeed } from "./helpers";

test.describe.configure({ mode: "serial" });
let ctx: BrowserContext, me: Page, friend: Page, link = "";
test.beforeAll(async ({ browser }) => { ({ ctx, me } = await ownerWithFeed(browser)); });
test.afterAll(async () => { await ctx.close(); expect(problems).toEqual([]); });

test("invite a friend, who joins with a name", async ({ browser }) => {
  await tab(me, "People");
  await me.getByRole("button", { name: "Invite" }).click();
  await me.getByLabel("Their name").fill("Sam");
  await me.getByRole("button", { name: "Make their link" }).click();
  link = await me.getByTestId("invite-link").inputValue();
  expect(link).toMatch(/\/join\/[\w-]{32}$/);
  await shut(me);
  const other = await browser.newContext(test.info().project.use);
  friend = await other.newPage(); watch(friend);
  await friend.goto(link);
  await friend.getByLabel("Your name").fill("Sammy");
  await friend.getByRole("button", { name: "Take a look" }).click();
  await friend.waitForURL(/feed/);
  await expect(tiles(friend)).toHaveCount(3);
  // Installing from here must still open as them, not at the passphrase screen.
  const manifest = await friend.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifest).toContain(new URL(link).pathname);
  await expect(friend.locator('link[rel="manifest"]')).toHaveCount(1);
  expect((await (await friend.request.get(manifest!)).json()).start_url).toBe(new URL(link).pathname);
});

test("a friend can suggest but not change", async () => {
  const s = await state(friend);
  expect(s.me.role).toBe("guest");
  expect(await send(friend, { type: "setCaption", postId: s.posts[0].id, caption: "mine now" })).toBe(403);
  expect(await send(friend, { type: "invite", name: "Mallory" })).toBe(403);
  await tab(friend, "Workshop");
  await friend.getByRole("button", { name: /Open post: Low tide/ }).click();
  await friend.getByPlaceholder("What does it say?").fill("High tide.");
  await friend.getByRole("button", { name: "Suggest this caption" }).click();
  await expect(friend.getByText("Suggestion sent")).toBeVisible();
  await friend.getByLabel("Comment").fill("Love the light here");
  await friend.getByRole("button", { name: "Send" }).click();
  await expect(friend.getByText("Love the light here")).toBeVisible();
  await shut(friend);
  await friend.getByTestId("import").first().setInputFiles(await file(3 + 8));
  await friend.getByRole("button", { name: "Loose photo" }).click();
  await friend.getByRole("button", { name: "Suggest as a post" }).click();
  await expect.poll(async () => (await state(friend)).suggestions.length).toBe(2);
  await expect(friend.getByRole("button", { name: "Loose photo" })).toHaveCount(0);
  await tab(friend, "Ideas");
  await expect(friend.getByText("Waiting")).toHaveCount(2);
});

test("accepting changes the feed and credits them", async () => {
  await expect(me.getByText("2 suggestions to look at")).toBeVisible({ timeout: 15_000 });
  await noAxe(me, "people");
  await me.getByRole("button", { name: "Accept" }).first().click();
  await expect(me.getByText("One suggestion to look at")).toBeVisible();
  await me.getByRole("button", { name: "Accept" }).first().click();
  await expect(me.getByText("to look at")).toHaveCount(0);
  // The screen changes first, so wait for the server to agree before reading it.
  await expect.poll(async () => (await state(me)).posts.map((p: { caption: string }) => p.caption)).toContain("High tide.");
  const s = await state(me);
  expect(s.posts).toHaveLength(4);
  const p = s.posts.find((x: { caption: string }) => x.caption === "High tide.");
  expect(p.credits.map((c: string) => s.names[c])).toEqual(["Sammy"]);
  await expect(friend.getByText("Accepted")).toHaveCount(2, { timeout: 15_000 });
});

test("turning off a link signs them out at once", async () => {
  me.once("dialog", (d) => d.accept());
  await me.getByRole("button", { name: "Turn off" }).click();
  await expect(me.getByText("Link turned off")).toBeVisible();
  expect(await friend.evaluate(async () => (await fetch("/api/state")).status)).toBe(401);
  await expect(friend).toHaveURL(/enter/, { timeout: 15_000 });
  await friend.goto(link);
  await expect(friend.getByText("This link no longer works.")).toBeVisible();
  await friend.context().close();
});
