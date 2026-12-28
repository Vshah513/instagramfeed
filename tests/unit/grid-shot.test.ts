import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { analyze } from "@/lib/analyze";
import { findTiles, sameTile, stitch, type Rect } from "@/lib/grid-shot";
import { makePhoto } from "../photos.mjs";
import { makeShot } from "../profile-shot.mjs";

const range = (count: number, from = 0) => Array.from({ length: count }, (_, i) => i + from);
const read = async (file: Buffer) => {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return findTiles({ data: new Uint8ClampedArray(data), width: info.width, height: info.height });
};
const measure = async (file: Buffer, r?: Rect) => {
  const cut = r ? sharp(file).extract({ left: r.x, top: r.y, width: r.w, height: r.h }) : sharp(file);
  const { data, info } = await cut.resize(64, 85, { fit: "fill" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return analyze({ data: new Uint8ClampedArray(data), width: info.width, height: info.height });
};
/** Which photo each cut-out really is, by matching it against every photo that was drawn. */
const names = async (file: Buffer, of: number[]) => {
  const all = await Promise.all(of.map(async (n) => ({ n, stats: await measure(await makePhoto(n, 600, 800)) })));
  return Promise.all((await read(file)).map(async (r) => {
    const s = await measure(file, r);
    return all.filter((a) => sameTile(a.stats, s)).map((a) => a.n);
  }));
};

describe.each([["light", false], ["dark", true]])("a %s profile", (_, dark) => {
  it.each([["png", 0], ["jpeg", 75]])("cuts whole rows in order and skips the header and cut-off rows (%s)", async (_, jpeg) => {
    const shot = await makeShot({ posts: range(12), dark, jpeg, nav: 230 });
    expect(await names(shot, range(12))).toEqual(range(6).map((n) => [n]));
  });
  it("reads a scrolled grid under fixed bars", async () => {
    expect(await names(await makeShot({ posts: range(18), dark, scroll: 1400, nav: 230 }), range(18))).toEqual(range(9, 3).map((n) => [n]));
  });
  it("keeps a last row that isn't full, without the empty places", async () => {
    expect(await read(await makeShot({ posts: range(7), dark, scroll: 900, nav: 230 }))).toHaveLength(7);
    expect(await read(await makeShot({ posts: range(8), dark, scroll: 900, nav: 230 }))).toHaveLength(8);
  });
  it("reads square grids on a smaller phone", async () => {
    const got = await read(await makeShot({ posts: range(15), dark, shape: 1, width: 828, height: 1792, gap: 2, scroll: 1000 }));
    expect(got).toHaveLength(12);
    for (const r of got) expect(Math.abs(r.w - r.h)).toBeLessThan(6);
  });
  it("finds nothing on a profile with no posts", async () => {
    expect(await read(await makeShot({ posts: [], dark }))).toEqual([]);
  });
});

it("finds nothing in an ordinary photo", async () => {
  expect(await read(await makePhoto(3))).toEqual([]);
});

describe("stitch", () => {
  const all = Promise.all(range(12).map(async (n) => ({ n, stats: await measure(await makePhoto(n, 600, 800)) })));
  const join = async (...shots: number[][]) => { const p = await all; return stitch(shots.map((s) => s.map((n) => p[n]))).map((t) => t.n); };
  it("tells every test photo apart", async () => {
    const p = await all;
    for (const a of p) for (const b of p) expect(sameTile(a.stats, b.stats)).toBe(a.n === b.n);
  });
  it("joins overlapping screenshots once each, in any order", async () => {
    expect(await join(range(6), range(6, 3), range(6, 6))).toEqual(range(12));
    expect(await join(range(6, 6), range(6), range(6, 3))).toEqual(range(12));
    expect(await join(range(6, 3), range(6, 6), range(6))).toEqual(range(12));
  });
  it("keeps the picked order when nothing overlaps", async () => {
    expect(await join(range(3), range(3, 6))).toEqual([0, 1, 2, 6, 7, 8]);
  });
  it("copes with the same screenshot twice, and with none", async () => {
    expect(await join(range(6), range(6))).toEqual(range(6));
    expect(await join([], [])).toEqual([]);
  });
});
