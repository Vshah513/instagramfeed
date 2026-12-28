import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { makePhoto } from "../photos.mjs";

export const phone = () => test.info().project.name.startsWith("phone");
export const problems: string[] = [];
export const watch = (p: Page) => p.on("pageerror", (e) => problems.push(e.message));
export const file = async (i: number) => ({ name: `p${i}.jpg`, mimeType: "image/jpeg", buffer: await makePhoto(i) });
export const tab = async (p: Page, name: string) => {
  if (name === "Feed" && !phone()) return;
  await p.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();
};
export const tiles = (p: Page) => p.locator("[data-tile]");
export const order = (p: Page) => tiles(p).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.tile));
export const state = (p: Page) => p.evaluate(async () => (await fetch("/api/state")).json());
export const send = (p: Page, a: object) => p.evaluate(async (body) => (await fetch("/api/act", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).status, a);
export const noAxe = async (p: Page, where: string) => {
  // Colors measured halfway through a fade aren't the real ones. Endless pulses never finish, so they don't count.
  await p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().endTime === Infinity));
  const r = await new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(r.violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target).join(" | ").slice(0, 300)}`)).toEqual([]);
};
export const shut = async (p: Page) => {
  await p.getByRole("button", { name: /^(Close|Back to workshop)$/ }).last().click();
};

/** A signed-in owner whose photos 0, 1, 2 are already three posts on the feed. */
export async function ownerWithFeed(browser: Browser) {
  const ctx = await browser.newContext(test.info().project.use);
  const me = await ctx.newPage(); watch(me);
  await me.goto("/enter");
  await me.getByLabel("Passphrase").fill("proof");
  await me.getByRole("button", { name: "Open", exact: true }).click();
  await me.getByTestId("import").first().setInputFiles(await Promise.all([0, 1, 2].map(file)));
  const loose = me.getByRole("button", { name: "Loose photo" });
  await expect(loose).toHaveCount(3, { timeout: 30_000 });
  for (const i of [0, 1, 2]) await loose.nth(i).click();
  await me.getByRole("button", { name: "3 posts" }).click();
  await expect.poll(async () => (await state(me)).posts.length).toBe(3);
  for (const [i, p] of (await state(me)).posts.entries()) {
    await send(me, { type: "updatePost", postId: p.id, status: "draft" });
    if (i === 0) await send(me, { type: "setCaption", postId: p.id, caption: "Low tide.\nMore inside." });
  }
  await me.reload();
  return { ctx, me };
}
