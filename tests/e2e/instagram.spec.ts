import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { tab, state, problems, ownerWithFeed } from "./helpers";

test.describe.configure({ mode: "serial" });
let ctx: BrowserContext, me: Page;
test.beforeAll(async ({ browser }) => { ({ ctx, me } = await ownerWithFeed(browser)); });
test.afterAll(async () => { await ctx.close(); expect(problems).toEqual([]); });

test("connect Instagram, sync, and match the planned post", async () => {
  await tab(me, "People");
  await me.getByRole("button", { name: "Connect a public account" }).click();
  await me.getByLabel("Access token").fill("bad".padEnd(60, "x"));
  const go = me.locator("dialog").getByRole("button", { name: "Connect" });
  await go.click();
  await expect(me.getByText("Instagram didn't accept that key.")).toBeVisible();
  await me.getByLabel("Access token").fill("good".padEnd(60, "x"));
  await go.click();
  await expect(me.getByText("Up to date")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await state(me)).posts.filter((p: { source: string }) => p.source === "instagram").length).toBe(5);
  expect((await state(me)).profile).toMatchObject({ username: "sample.live", followers: 1520, postCount: 5 });
  expect(JSON.stringify(await state(me))).not.toContain("goodxx");
  const ask = me.getByRole("region", { name: "Matching post" });
  await expect(ask).toBeVisible({ timeout: 30_000 });
  await me.screenshot({ path: test.info().outputPath("match.png") });
  await ask.getByRole("button", { name: "Yes" }).click();
  await expect.poll(async () => (await state(me)).posts.filter((p: { source: string }) => p.source === "instagram").length).toBe(5);
  const linked = (await state(me)).posts.find((p: { permalink: string }) => p.permalink?.endsWith("/x0/"));
  expect(linked.slides.length).toBeGreaterThanOrEqual(1);
  expect(linked.id).not.toMatch(/^ig-/);
});
