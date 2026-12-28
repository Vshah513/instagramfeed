import { describe, expect, it } from "vitest";
import type { PhotoStats } from "@/lib/actions";
import { hexToLab, chromaOf } from "@/lib/color";
import { dropIndex } from "@/lib/optimistic";
import { bestSpot, carouselOrder, checkCaption, checkPhoto, fitAt, neighbours, twinBeside, visible } from "@/lib/second-eye";

let n = 0;
const s = (hex: string, over: Partial<PhotoStats> = {}): PhotoStats => {
  const lab = hexToLab(hex);
  // Spread hashes apart so unrelated photos never look like twins.
  const half = (k: number) => (Math.imul(n * 2 + k, 0x9e3779b1) >>> 0).toString(16).padStart(8, "0");
  n++;
  const hash = half(0) + half(1);
  return { palette: [{ hex, weight: 1 }], lab, contrast: 0.18, chroma: chromaOf(lab), sharpness: 10, hash, interest: [0.5, 0.5], ...over };
};
const warm = () => s("#c98a62"), blue = () => s("#2a62b8");
const frame = { focusX: 0.5, focusY: 0.5, zoom: 1 };

describe("grid", () => {
  it("knows which tiles touch", () => {
    expect(neighbours(4, 9).map((x) => x.index).sort()).toEqual([0, 1, 2, 3, 5, 6, 7, 8]);
    expect(neighbours(2, 9).map((x) => x.index).sort()).toEqual([1, 4, 5]); // never wraps to the next row
    expect(neighbours(0, 2).map((x) => x.index)).toEqual([1]);
  });
  it("scores a matching photo above an odd one, and explains the odd one", () => {
    const at = (x: PhotoStats) => fitAt([x, ...Array.from({ length: 8 }, warm)], 0)!;
    expect(at(warm()).score).toBeGreaterThan(95);
    expect(at(blue()).score).toBeLessThan(60);
    expect(at(blue()).reason).toMatch(/because/);
  });
  it("stays quiet with nothing to compare", () => {
    expect(fitAt([warm()], 0)).toBeNull();
    expect(fitAt([null, warm()], 0)).toBeNull();
  });
  it("moves a lone blue next to the other blues, only when it helps", () => {
    const grid = [blue(), warm(), warm(), warm(), warm(), warm(), blue(), blue(), blue()];
    const spot = bestSpot(grid, 0, [0, 1, 2, 3, 4, 5, 6, 7, 8])!;
    expect(spot.index).toBeGreaterThanOrEqual(6);
    expect(spot.gain).toBeGreaterThanOrEqual(8);
    expect(bestSpot(Array.from({ length: 9 }, warm), 0, [0, 1, 2])).toBeNull();
  });
  it("spots near-identical neighbours but not distant ones", () => {
    const a = warm();
    const twin = { ...a, hash: a.hash.slice(0, 15) + (a.hash[15] === "0" ? "1" : "0") };
    expect(twinBeside([a, twin, blue()], 0)).toBe(1);
    expect(twinBeside([a, blue(), blue(), blue(), blue(), blue(), twin], 0)).toBeNull();
  });
});

describe("carousel", () => {
  it("eases colours and leaves a good order alone", () => {
    const xs = ["#f0d9b8", "#20304f", "#e2b98a", "#3a5583"].map((h) => ({ id: h, stats: s(h, { contrast: 0.2, chroma: 0.05 }) }));
    const r = carouselOrder(xs)!;
    expect(r.order.map((x) => x.id)).toEqual(["#f0d9b8", "#e2b98a", "#3a5583", "#20304f"]);
    expect(carouselOrder(r.order)).toBeNull();
  });
  it("puts a clearly stronger photo first", () => {
    const dull = () => ({ stats: s("#8a8a88", { contrast: 0.05 }) });
    const bold = { stats: s("#d0341f", { contrast: 0.3 }) };
    expect(carouselOrder([dull(), dull(), bold])!.order[0]).toBe(bold);
  });
});

describe("photo checks", () => {
  const shot = (over: Partial<PhotoStats> = {}, width = 2160, height = 2700) => ({ width, height, stats: s("#888888", over) });
  it("passes a good photo", () => expect(checkPhoto(shot(), frame, "4:5", true)).toEqual([]));
  it("flags soft and small photos", () => {
    expect(checkPhoto(shot({ sharpness: 0.5 }), frame, "4:5", false).map((i) => i.kind)).toEqual(["soft"]);
    expect(checkPhoto(shot({}, 900, 1125), frame, "4:5", false).map((i) => i.kind)).toEqual(["small"]);
    expect(checkPhoto(shot(), { ...frame, zoom: 3 }, "4:5", false).map((i) => i.kind)).toEqual(["small"]);
  });
  it("offers a crop that actually brings the subject in", () => {
    const wide = shot({ interest: [0.85, 0.5] }, 4000, 2000);
    const [issue] = checkPhoto(wide, frame, "4:5", true);
    expect(issue.kind).toBe("cropped");
    const v = visible(wide, { ...frame, ...issue.fix }, 0.8);
    expect(v.x).toBeLessThan(0.85); expect(v.x + v.w).toBeGreaterThan(0.85);
    expect(checkPhoto(wide, { ...frame, ...issue.fix }, "4:5", true)).toEqual([]);
  });
});

it("checks captions", () => {
  expect(checkCaption("Slow mornings.\nMore below.")).toEqual([]);
  expect(checkCaption("#a #b #c #d #e #f")).toHaveLength(2);
  expect(checkCaption("x".repeat(140))[0]).toMatch(/cut off/);
});

it("turns a drop among visible tiles into a place among all planned posts", () => {
  const all = ["idea1", "a", "hid", "b", "c"];
  expect(dropIndex(all, ["b", "a", "c"], "b")).toBe(1);
  expect(dropIndex(all, ["a", "c", "b"], "b")).toBe(4);
  expect(dropIndex(all, ["c", "a", "b"], "c")).toBe(1);
  expect(dropIndex(["a"], ["a"], "a")).toBe(0);
});
