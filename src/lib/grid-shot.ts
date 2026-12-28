import type { Pixels } from "./analyze";
import type { PhotoStats } from "./actions";
import { distance, type Lab } from "./color";

/**
 * Finds the posts in a screenshot of an Instagram profile. The grid always runs edge to edge in three
 * columns with thin gaps in the page colour, so the gaps are what we look for, not the pictures.
 */
export type Rect = { x: number; y: number; w: number; h: number };
const PAGES = [[255, 255, 255], [0, 0, 0], [12, 16, 20], [18, 18, 18]];
const SHAPES = [4 / 3, 5 / 4, 1];
const NEAR = 26;
/** Plain page, as opposed to a dark or pale photo that merely comes close to it. */
const FLAT = 7;

export function findTiles({ data, width: W, height: H }: Pixels): Rect[] {
  let best: Rect[] = [];
  for (const page of PAGES) {
    const isPage = (x: number, y: number) => {
      const i = (y * W + x) * 4;
      return Math.abs(data[i] - page[0]) < NEAR && Math.abs(data[i + 1] - page[1]) < NEAR && Math.abs(data[i + 2] - page[2]) < NEAR;
    };
    // Rows that are page colour all the way across: the lines between rows of posts, and blank areas.
    const step = Math.max(1, Math.floor(W / 150));
    const blank = new Uint8Array(H);
    for (let y = 0; y < H; y++) {
      let miss = 0, n = 0;
      for (let x = step; x < W - step; x += step) { n++; if (!isPage(x, y)) miss++; }
      blank[y] = miss <= n * 0.02 ? 1 : 0;
    }
    const gaps = [W / 3, (2 * W) / 3].map((at) => findGap(at, W, H, blank, isPage));
    if (gaps.some((g) => !g)) continue;
    const [a, b] = gaps as [number, number][];
    const mid = [Math.round((a[0] + a[1]) / 2), Math.round((b[0] + b[1]) / 2)];
    const split = (y: number) => isPage(mid[0], y) && isPage(mid[1], y);
    // The page's exact colour in this screenshot, read from the gaps themselves.
    const seen: number[][] = [[], [], []];
    for (let y = 0; y < H; y++) if (split(y)) for (let c = 0; c < 3; c++) seen[c].push(data[(y * W + mid[0]) * 4 + c]);
    if (!seen[0].length) continue;
    const own = seen.map((v) => v.sort((p, q) => p - q)[v.length >> 1]);
    /** How much of an area is plain page, 0 to 1. */
    const plain = (x0: number, x1: number, y0: number, y1: number) => {
      const hop = Math.max(1, Math.floor(W / 200));
      let n = 0, hit = 0;
      for (let y = y0; y < y1; y += hop) for (let x = x0; x < x1; x += hop) {
        const i = (y * W + x) * 4;
        n++;
        if (Math.abs(data[i] - own[0]) <= FLAT && Math.abs(data[i + 1] - own[1]) <= FLAT && Math.abs(data[i + 2] - own[2]) <= FLAT) hit++;
      }
      return n ? hit / n : 1;
    };
    const tile = (a[0] + (W - b[1] - 1)) / 2;

    for (const shape of SHAPES) {
      const tall = tile * shape, slack = Math.max(3, Math.round(tall * 0.015));
      const rows: { y: number; end: number; cells: Rect[]; sure: boolean }[] = [];
      for (let y = 1; y < H; y++) {
        if (blank[y] || !blank[y - 1]) continue;
        // A whole row of posts starts here only if it also ends where it should.
        let end = -1;
        for (let d = 0; d <= slack && end < 0; d++) for (const e of [Math.round(y + tall) + d, Math.round(y + tall) - d]) {
          if (e < H && blank[e] && !blank[e - 1]) { end = e; break; }
        }
        if (end < 0) continue;
        let ok = 0, full = 0;
        for (let r = y; r < end; r++) { if (split(r)) ok++; if (!blank[r]) full++; }
        if (ok < (end - y) * 0.95 || full < (end - y) * 0.5) continue;
        const cells = [[0, a[0]], [a[1] + 1, b[0]], [b[1] + 1, W]].map(([x0, x1]) => ({ x: x0 + 1, y: y + 1, w: x1 - x0 - 2, h: end - y - 2 }));
        const bare = cells.map((c) => plain(c.x, c.x + c.w, c.y, c.y + c.h));
        // The last row of a profile fills from the left, so empty places only ever come at the end.
        const filled = bare.findIndex((v) => v > 0.985), keep = filled < 0 ? cells : cells.slice(0, filled);
        if (!keep.length || bare.slice(keep.length).some((v) => v <= 0.985)) continue;
        // The header above the grid can line up by chance, but it is mostly plain page.
        rows.push({ y, end, cells: keep, sure: bare.slice(0, keep.length).reduce((t, v) => t + v, 0) / keep.length < 0.55 });
        y = end - 1;
      }
      // A pale or dark row still counts when it sits right against one that is certainly posts.
      const touching = Math.max(12, W * 0.02);
      for (let pass = 0, more = true; more && pass < rows.length; pass++) {
        more = false;
        for (let i = 0; i < rows.length; i++) if (!rows[i].sure) {
          const above = rows[i - 1], below = rows[i + 1];
          if ((above?.sure && rows[i].y - above.end <= touching) || (below?.sure && below.y - rows[i].end <= touching)) rows[i].sure = more = true;
        }
      }
      const found = rows.filter((r) => r.sure).flatMap((r) => r.cells);
      if (found.length > best.length) best = found;
    }
  }
  return best;
}

/** The page-coloured column nearest a third of the way across, as [first, last]. */
function findGap(at: number, W: number, H: number, blank: Uint8Array, isPage: (x: number, y: number) => boolean): [number, number] | null {
  const reach = Math.max(4, Math.round(W * 0.015)), from = Math.round(at) - reach, counts: number[] = [];
  for (let x = from; x <= Math.round(at) + reach; x++) {
    let n = 0;
    for (let y = 0; y < H; y += 2) if (!blank[y] && isPage(x, y)) n++;
    counts.push(n);
  }
  const top = Math.max(...counts);
  if (top < H * 0.05) return null;
  let l = counts.indexOf(top), r = l;
  while (l > 0 && counts[l - 1] >= top * 0.94) l--;
  while (r < counts.length - 1 && counts[r + 1] >= top * 0.94) r++;
  // A wide strip is blank page, not a gap between posts.
  return r - l > W * 0.015 ? null : [from + l, from + r];
}

/** The very same tile seen in two screenshots, allowing only for re-saving. Stricter than "looks alike". */
export function sameTile(a: PhotoStats, b: PhotoStats): boolean {
  let bits = 0;
  for (let i = 0; i < 16; i++) { let x = parseInt(a.hash[i], 16) ^ parseInt(b.hash[i], 16); while (x) { bits += x & 1; x >>= 1; } }
  return bits <= 4 && distance(a.lab as Lab, b.lab as Lab) < 0.02;
}

/** Joins overlapping screenshots into one list, newest first, whatever order they were picked in. */
export function stitch<T extends { stats: PhotoStats }>(shots: T[][]): T[] {
  const left = shots.filter((s) => s.length);
  let out: T[] = left.shift() ?? [];
  while (left.length) {
    const places = (s: T[]) => s.map((t) => out.findIndex((o) => sameTile(o.stats, t.stats)));
    const next = Math.max(0, left.findIndex((s) => places(s).some((p) => p >= 0)));
    const [shot] = left.splice(next, 1);
    const at = places(shot), first = at.findIndex((p) => p >= 0);
    if (first < 0) { out = [...out, ...shot]; continue; }
    const before = shot.slice(0, first), after = shot.slice(first).filter((_, i) => at[first + i] < 0);
    const start = at[first], stop = Math.max(...at) + 1;
    out = [...out.slice(0, start), ...before, ...out.slice(start, stop), ...after, ...out.slice(stop)];
  }
  return out;
}
