import type { PhotoStats, Ratio } from "../actions";
import { distance, hexToLab, type Lab } from "../color";

/**
 * "Second Eye": fixed rules, no model, nothing leaves the device.
 * Every rule returns its reason so the advice can be weighed, not just followed.
 */

const COLS = 3;
const RATIO: Record<Ratio, number> = { "3:4": 3 / 4, "4:5": 4 / 5, "1:1": 1, "9:16": 9 / 16 };
const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Tiles touching this one, with diagonals counting half. */
export function neighbours(index: number, length: number): { index: number; weight: number }[] {
  const x = index % COLS, y = Math.floor(index / COLS);
  const out: { index: number; weight: number }[] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const nx = x + dx, i = (y + dy) * COLS + nx;
    if (nx < 0 || nx >= COLS || y + dy < 0 || i >= length) continue;
    out.push({ index: i, weight: dx && dy ? 0.5 : 1 });
  }
  return out;
}

/** How far one photo's colours are from the closest colours in another. 0 means shared. */
function paletteGap(a: PhotoStats, b: PhotoStats): number {
  const theirs = b.palette.map((c) => hexToLab(c.hex));
  if (!a.palette.length || !theirs.length) return distance(a.lab as Lab, b.lab as Lab);
  let sum = 0, w = 0;
  for (const c of a.palette) {
    const lab = hexToLab(c.hex);
    sum += Math.min(...theirs.map((t) => distance(lab, t))) * c.weight; w += c.weight;
  }
  return sum / w;
}
const hamming = (a: string, b: string) => {
  let n = 0;
  for (let i = 0; i < 16; i++) { let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { n += x & 1; x >>= 1; } }
  return n;
};
export const nearTwin = (a: PhotoStats, b: PhotoStats) => hamming(a.hash, b.hash) <= 8 && distance(a.lab as Lab, b.lab as Lab) < 0.07;
/** The same picture after a crop or Instagram's recompression, so slightly looser than nearTwin. */
export const samePicture = (a: PhotoStats, b: PhotoStats) => hamming(a.hash, b.hash) <= 12 && distance(a.lab as Lab, b.lab as Lab) < 0.06;

export type Fit = { score: number; reason: string };

/** 0..100: how well a photo sits among the tiles around it. Null when there's nothing to compare. */
export function fitAt(grid: (PhotoStats | null)[], index: number): Fit | null {
  const me = grid[index];
  const near = neighbours(index, grid.length).flatMap((n) => (grid[n.index] ? [{ s: grid[n.index]!, w: n.weight }] : []));
  if (!me || !near.length) return null;
  const total = near.reduce((a, n) => a + n.w, 0);
  const avg = (f: (s: PhotoStats) => number) => near.reduce((a, n) => a + f(n.s) * n.w, 0) / total;

  const colour = (avg((s) => paletteGap(me, s)) + avg((s) => paletteGap(s, me))) / 2;
  const light = me.lab[0] - avg((s) => s.lab[0]);
  const vivid = me.chroma - avg((s) => s.chroma);
  const punch = me.contrast - avg((s) => s.contrast);
  // Even photos that sit well together keep some colour distance, so that baseline is taken off first.
  const parts = [
    { off: clamp((colour - 0.045) / 0.16), weight: 0.45, say: "its colors aren't found in the photos around it" },
    { off: clamp(Math.abs(light) / 0.34), weight: 0.25, say: light > 0 ? "it's brighter than its neighbors" : "it's darker than its neighbors" },
    { off: clamp(Math.abs(vivid) / 0.13), weight: 0.2, say: vivid > 0 ? "it's more colorful than its neighbors" : "it's more muted than its neighbors" },
    { off: clamp(Math.abs(punch) / 0.18), weight: 0.1, say: punch > 0 ? "it has harder contrast than its neighbors" : "it's flatter than its neighbors" },
  ];
  const score = Math.round((1 - parts.reduce((a, p) => a + p.off * p.weight, 0)) * 100);
  const worst = parts.reduce((a, b) => (b.off > a.off ? b : a));
  return {
    score,
    reason: score >= 78 ? "It shares color and light with the photos around it."
      : `Mostly because ${worst.say}.`,
  };
}

/** Where a movable tile would sit best. Only speaks up for a clear improvement. */
export function bestSpot(grid: (PhotoStats | null)[], from: number, movable: number[]): { index: number; gain: number } | null {
  const now = fitAt(grid, from);
  if (!now) return null;
  let best = { index: from, score: now.score };
  for (const to of movable) {
    if (to === from) continue;
    const next = [...grid];
    next.splice(to, 0, ...next.splice(from, 1));
    const f = fitAt(next, to);
    if (f && f.score > best.score) best = { index: to, score: f.score };
  }
  return best.score - now.score >= 8 ? { index: best.index, gain: best.score - now.score } : null;
}

export function twinBeside(grid: (PhotoStats | null)[], index: number): number | null {
  const me = grid[index];
  if (!me) return null;
  return neighbours(index, grid.length).find((n) => grid[n.index] && nearTwin(me, grid[n.index]!))?.index ?? null;
}

const pull = (s: PhotoStats) => clamp(s.contrast / 0.3) * 0.45 + clamp(s.chroma / 0.14) * 0.35 + clamp(Math.log10(1 + s.sharpness) / 1.5) * 0.2;
const journey = (xs: PhotoStats[]) => xs.slice(1).reduce((a, s, i) => a + distance(s.lab as Lab, xs[i].lab as Lab), 0);

/** Strongest photo first, then each next photo close in colour to the last. Null when it's already good. */
export function carouselOrder<T extends { stats: PhotoStats | null }>(slides: T[]): { order: T[]; reason: string } | null {
  if (slides.length < 3 || slides.some((s) => !s.stats)) return null;
  const rest = [...slides];
  const strongest = rest.reduce((a, b) => (pull(b.stats!) > pull(a.stats!) ? b : a));
  // Your own opener stays unless another photo is clearly stronger.
  const opener = pull(strongest.stats!) - pull(slides[0].stats!) > 0.12 ? strongest : slides[0];
  const order = [rest.splice(rest.indexOf(opener), 1)[0]];
  while (rest.length) {
    const last = order[order.length - 1].stats!.lab as Lab;
    const next = rest.reduce((a, b) => (distance(b.stats!.lab as Lab, last) < distance(a.stats!.lab as Lab, last) ? b : a));
    order.push(rest.splice(rest.indexOf(next), 1)[0]);
  }
  const before = journey(slides.map((s) => s.stats!)), after = journey(order.map((s) => s.stats!));
  if (opener !== slides[0]) return { order, reason: "A bolder photo opens, then the colors ease from one to the next." };
  if (before > 0.05 && after < before * 0.8) return { order, reason: "Same opener, but the colors ease from one photo to the next." };
  return null;
}

export type FrameIn = { focusX: number; focusY: number; zoom: number };
type Shot = { width: number; height: number; stats: PhotoStats | null };

/** The part of the photo that survives the post's crop, in 0..1 of the photo. */
export function visible(shot: Shot, f: FrameIn, box: number) {
  const shape = shot.width / shot.height;
  const w = Math.min(1, box / shape) / f.zoom, h = Math.min(1, shape / box) / f.zoom;
  return { x: f.focusX * (1 - w), y: f.focusY * (1 - h), w, h };
}

export const SOFT = 0.8;
export type PhotoIssue = { kind: "soft" | "small" | "cropped"; text: string; fix?: { focusX: number; focusY: number } };

export function checkPhoto(shot: Shot, f: FrameIn, ratio: Ratio, cover: boolean): PhotoIssue[] {
  const out: PhotoIssue[] = [];
  const v = visible(shot, f, RATIO[ratio]);
  const px = Math.round(v.w * shot.width);
  if (px < 1000) out.push({ kind: "small", text: `Only ${px} pixels wide after cropping. Instagram shows 1080, so it may look rough.` });
  if (shot.stats && shot.stats.sharpness < SOFT) out.push({ kind: "soft", text: "This one looks soft. Check it's in focus at full size." });
  if (cover && shot.stats) {
    // The grid takes the middle 3:4 of the post, so test against what's left after both crops.
    const keep = Math.min(1, 0.75 / RATIO[ratio]);
    const gx = v.x + (v.w * (1 - keep)) / 2, gw = v.w * keep;
    const [ix, iy] = shot.stats.interest;
    const mx = gw * 0.12, my = v.h * 0.1;
    if (ix < gx + mx || ix > gx + gw - mx || iy < v.y + my || iy > v.y + v.h - my) {
      const centre = (i: number, size: number) => (size >= 0.999 ? 0.5 : clamp((i - size / 2) / (1 - size)));
      const fix = { focusX: centre(ix, v.w), focusY: centre(iy, v.h) };
      const moves = Math.abs(fix.focusX - f.focusX) > 0.05 || Math.abs(fix.focusY - f.focusY) > 0.05;
      if (moves) out.push({ kind: "cropped", text: "The busiest part of this photo sits near the edge of its grid tile.", fix });
    }
  }
  return out;
}

export function checkCaption(text: string): string[] {
  const out: string[] = [];
  const tags = text.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
  const first = text.split("\n")[0].trim();
  if (tags > 5) out.push(`${tags} hashtags. Five or fewer usually reads better.`);
  if (/^[#@]/.test(first)) out.push("It opens with a tag. The first words are all people see before “more”.");
  else if (first.length > 125) out.push("The first line gets cut off before it ends. A shorter opening shows in full.");
  return out;
}
export const averageFit = (grid: (PhotoStats | null)[]) => {
  const xs = grid.map((_, i) => fitAt(grid, i)?.score).filter((x) => x !== undefined);
  return xs.length ? Math.round(mean(xs)) : null;
};
