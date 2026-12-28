import { describe, expect, it } from "vitest";
import { photoStats, type PhotoStats } from "@/lib/actions";
import { analyze } from "@/lib/analyze";
import { contrast, hexToLab, hueOf, labToHex, lch } from "@/lib/color";
import { makeTheme } from "@/lib/palette";

const image = (f: (x: number, y: number) => [number, number, number], w = 60, h = 80) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...f(x / w, y / h), 255], (y * w + x) * 4);
  return { data, width: w, height: h };
};
const flat = (hex: string): PhotoStats => {
  const n = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  return analyze(image(() => n));
};

it("converts colours both ways without drift", () => {
  for (const h of ["#000000", "#ffffff", "#c2512e", "#0b6b5c", "#7b4bd6"]) expect(labToHex(hexToLab(h))).toBe(h);
});

describe("theme", () => {
  const feeds: Record<string, PhotoStats[]> = {
    empty: [],
    "black and white": [flat("#111111"), flat("#eeeeee"), flat("#777777")],
    white: [flat("#ffffff")], black: [flat("#000000")],
  };
  for (let h = 0; h < 12; h++) {
    const a = (h / 12) * Math.PI * 2;
    feeds[`hue ${h * 30}`] = [flat(lch(0.6, 0.2, a)), flat(lch(0.85, 0.1, a + 0.7)), flat(lch(0.3, 0.1, a - 0.7))];
  }
  for (const [name, stats] of Object.entries(feeds)) for (const mode of ["light", "dark"] as const) {
    it(`stays readable: ${name}, ${mode}`, () => {
      const t = makeTheme(stats, mode);
      for (const bg of [t.paper, t.surface, t.sunk, ...t.wash]) {
        expect(contrast(t.ink, bg)).toBeGreaterThanOrEqual(7);
        expect(contrast(t.ink2, bg)).toBeGreaterThanOrEqual(4.5);
      }
      for (const bg of [t.paper, t.surface, t.sunk]) expect(contrast(t.accent, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.accent, t.accentInk)).toBeGreaterThanOrEqual(4.5);
    });
  }
  it("takes its accent hue from the photos", () => {
    const want = hueOf(hexToLab("#c2512e"));
    const got = hueOf(hexToLab(makeTheme([flat("#c2512e"), flat("#f3ede4")], "light").accent));
    expect(Math.abs(got - want)).toBeLessThan(0.15);
  });
});

describe("photo analysis", () => {
  const checks = analyze(image((x, y) => ((Math.floor(x * 20) + Math.floor(y * 20)) % 2 ? [255, 255, 255] : [0, 0, 0])));
  const smooth = analyze(image((x) => [x * 255, x * 255, x * 255]));
  it("tells crisp from soft, and produces valid stats", () => {
    expect(checks.sharpness).toBeGreaterThan(smooth.sharpness * 10);
    for (const s of [checks, smooth, flat("#336699")]) expect(photoStats.safeParse(s).success).toBe(true);
  });
  it("finds where the subject is", () => {
    const s = analyze(image((x, y) => (Math.hypot(x - 0.8, y - 0.2) < 0.1 ? [250, 40, 40] : [30, 30, 30])));
    expect(s.interest[0]).toBeGreaterThan(0.7);
    expect(s.interest[1]).toBeLessThan(0.3);
  });
  it("separates two halves into two palette colours", () => {
    const s = analyze(image((x) => (x < 0.5 ? [200, 60, 40] : [30, 90, 200])));
    expect(s.palette.slice(0, 2).map((p) => Math.round(p.weight * 10))).toEqual([5, 5]);
  });
});
