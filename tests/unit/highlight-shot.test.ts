import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { Pixels } from "@/lib/analyze";
import { findTiles, stitch } from "@/lib/grid-shot";
import { findHighlights, inkOf, sameMark, tidyName } from "@/lib/highlight-shot";
import { makePhoto } from "../photos.mjs";
import { makeShot } from "../profile-shot.mjs";

const open = async (file: Buffer): Promise<Pixels> => {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data), width: info.width, height: info.height };
};
const find = async (o: Parameters<typeof makeShot>[0]) => { const p = await open(await makeShot(o)); return findHighlights(p, findTiles(p)[0]?.y); };
const covers = (...titles: string[]) => titles.map((title, i) => ({ title, photo: 60 + i }));
/** The commonest kind of cover: the same plain colour on every one. */
const alike = (...titles: string[]) => titles.map((title) => ({ title, color: "#e8dfd0" }));

describe.each([["light", false], ["dark", true]])("a %s profile", (_, dark) => {
  it.each([[1179, 2556, 0], [828, 1792, 75]])("finds each highlight, not the New button, profile picture or suggested people (%i wide)", async (width, height, jpeg) => {
    const got = await find({ posts: [0, 1, 2], dark, width, height, jpeg, extras: true, own: true, highlights: covers("Travel", "Boston", "Film") });
    expect(got).toHaveLength(3);
    const u = width / 393;
    for (const [i, m] of got.entries()) {
      expect(Math.abs(m.cover.x + m.cover.w / 2 - (50 + (i + 1) * 84) * u)).toBeLessThan(2 * u);
      expect(Math.abs(m.cover.w - 60 * u)).toBeLessThan(3 * u);
      expect(m.label).not.toBeNull();
    }
  });
  it("leaves out one cut off by the side of the screen", async () => {
    expect(await find({ posts: [], dark, highlights: covers("One", "Two", "Three", "Four", "Five", "Six") })).toHaveLength(4);
  });
  it("finds a single highlight", async () => {
    expect(await find({ posts: [0, 1, 2], dark, highlights: covers("Travel") })).toHaveLength(1);
  });
  it("finds covers the colour of the page", async () => {
    expect(await find({ posts: [], dark, highlights: ["One", "Two"].map((title) => ({ title, color: dark ? "#0c1014" : "#ffffff" })) })).toHaveLength(2);
  });
  it("finds none when there are none", async () => {
    expect(await find({ posts: [0, 1, 2], dark, extras: true })).toEqual([]);
    expect(await find({ posts: [0, 1, 2], dark, own: true, highlights: [] })).toEqual([]);
    expect(await find({ posts: Array.from({ length: 18 }, (_, i) => i), dark, scroll: 1400 })).toEqual([]);
  });
  it.each([["photos", covers], ["matching plain covers", alike]])("joins two screenshots of a long line of them (%s)", async (_, make) => {
    const highlights = make("Travel", "Boston", "2024", "2025", "2026", "Home", "Work");
    const a = await find({ posts: [], dark, highlights }), b = await find({ posts: [], dark, highlights, slide: 640, jpeg: 80 });
    expect(a).toHaveLength(4);
    expect(b).toHaveLength(4);
    expect(stitch([a, b], sameMark)).toHaveLength(7);
    expect(stitch([b, a], sameMark)).toHaveLength(7);
  });
  it("hands names over as black on white", async () => {
    const p = await open(await makeShot({ posts: [], dark, highlights: covers("Travel", "Film") }));
    const ink = inkOf(p, findHighlights(p)[0].label!);
    expect([...ink.data.slice(0, 4)]).toEqual([255, 255, 255, 255]);
    expect(Math.min(...ink.data.filter((_, i) => i % 4 === 0))).toBeLessThan(10);
  });
});

it("finds nothing in an ordinary photo", async () => {
  expect(findHighlights(await open(await makePhoto(3)))).toEqual([]);
});

it("tidies names, and leaves doubtful ones blank", () => {
  expect(tidyName(" Boston  '24\n", 90)).toBe("Boston '24");
  expect(tidyName("Summer in Ma...", 90)).toBe("Summer in Ma");
  expect(tidyName("a name that is far too long", 90)).toBe("a name that is f");
  expect(tidyName("Travel", 20)).toBe("");
  expect(tidyName("~ |", 90)).toBe("");
});
