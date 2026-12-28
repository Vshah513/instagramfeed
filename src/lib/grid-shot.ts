import type { Pixels } from "./analyze";
import type { PhotoStats } from "./actions";
import { distance, type Lab } from "./color";

/**
 * Finds the posts in a screenshot of an Instagram profile. Posts run edge to edge in three columns with
 * thin gaps in the page colour, and every row is the same height. Nothing in the header does all of that:
 * its panels keep a margin, so touching both sides of the screen is what tells a post from a panel.
 */
export type Rect = { x: number; y: number; w: number; h: number };
const PAGES = [[255, 255, 255], [0, 0, 0], [12, 16, 20], [18, 18, 18]];
const SHAPES = [4 / 3, 5 / 4, 1];
const NEAR = 26;
/** Plain page, as opposed to a dark or pale photo that merely comes close to it. */
const FLAT = 7;

type Row = { y: number; end: number; cells: Rect[]; sure: boolean };

export function findTiles({ data, width: W, height: H }: Pixels): Rect[] {
  let best: Rect[] = [];
  for (const page of PAGES) {
    const isPage = (x: number, y: number) => {
      const i = (y * W + x) * 4;
      return Math.abs(data[i] - page[0]) < NEAR && Math.abs(data[i + 1] - page[1]) < NEAR && Math.abs(data[i + 2] - page[2]) < NEAR;
    };
    /** How much of each line across the screen is page colour, 0 to 1. */
    const step = Math.max(1, Math.floor(W / 150));
    const clear = new Float32Array(H);
    for (let y = 0; y < H; y++) {
      let hit = 0, n = 0;
      for (let x = step; x < W - step; x += step) { n++; if (isPage(x, y)) hit++; }
      clear[y] = hit / n;
    }
    // Lines that are page colour all the way across: between rows of posts, and blank areas.
    const blank = clear.map((v) => (v >= 0.98 ? 1 : 0));
    // Lines where something touches a side of the screen, which only posts do for long.
    const inset = Math.max(1, Math.round(W * 0.003));
    const wide = new Uint8Array(H);
    for (let y = 0; y < H; y++) wide[y] = !blank[y] && (!isPage(inset, y) || !isPage(W - 1 - inset, y)) ? 1 : 0;
    const gaps = [W / 3, (2 * W) / 3].map((at) => findGap(at, W, H, wide, isPage));
    if (gaps.some((g) => !g)) continue;
    const [a, b] = gaps as [number, number][];
    const split = new Uint8Array(H);
    const through = ([l, r]: [number, number], y: number) => { for (let x = l; x <= r; x++) if (isPage(x, y)) return true; return false; };
    for (let y = 0; y < H; y++) split[y] = through(a, y) && through(b, y) ? 1 : 0;
    // The page's exact colour in this screenshot, read from the gaps themselves.
    const mid = Math.round((a[0] + a[1]) / 2);
    const seen: number[][] = [[], [], []];
    for (let y = 0; y < H; y++) if (split[y]) for (let c = 0; c < 3; c++) seen[c].push(data[(y * W + mid) * 4 + c]);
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
    /** How much of a side of a post is picture rather than page. */
    const side = (x: number, y0: number, y1: number) => {
      let n = 0, hit = 0;
      for (let y = y0; y < y1; y += 2) { n++; if (!isPage(x, y)) hit++; }
      return n ? hit / n : 0;
    };
    const tile = (a[0] + (W - b[1] - 1)) / 2;
    const columns = [[0, a[0]], [a[1] + 1, b[0]], [b[1] + 1, W]];

    /** The row of posts filling these lines, if that's what they are. */
    const rowAt = (y: number, end: number): Row | null => {
      // Instagram's own bar floats over the grid. Where it does, the gaps stop, and that row isn't clean.
      const most = Math.max(2, (end - y) * 0.015);
      let run = 0, off = 0, full = 0;
      for (let r = y; r < end; r++) {
        if (split[r]) run = 0; else { off++; if (++run > most) return null; }
        if (!blank[r]) full++;
      }
      if (off > (end - y) * 0.05 || full < (end - y) * 0.5) return null;
      const cells = columns.map(([x0, x1]) => ({ x: x0 + 1, y: y + 1, w: x1 - x0 - 2, h: end - y - 2 }));
      const bare = cells.map((c) => plain(c.x, c.x + c.w, c.y, c.y + c.h));
      // The last row of a profile fills from the left, so empty places only ever come at the end.
      const first = bare.findIndex((v) => v > 0.985), keep = first < 0 ? cells : cells.slice(0, first);
      if (!keep.length || bare.slice(keep.length).some((v) => v <= 0.985)) return null;
      const sides = keep.flatMap((c) => [side(c.x + inset, y, end), side(c.x + c.w - 1 - inset, y, end)]);
      const outer = keep.length === 3 ? [sides[0], sides[5]] : [sides[0]];
      const met = sides.filter((v) => v > 0.5).length;
      // A certain row is picture from top to bottom. Anything with clear lines inside may have caught the tabs above.
      return { y, end, cells: keep, sure: full >= (end - y) * 0.97 && outer.some((v) => v > 0.5) && met >= sides.length * 0.6 };
    };

    for (const shape of SHAPES) {
      const tall = tile * shape, slack = Math.max(3, Math.round(tall * 0.015));
      const rows: Row[] = [];
      for (let y = 1; y < H; y++) {
        if (blank[y] || !blank[y - 1]) continue;
        // A whole row of posts starts here only if it also ends where it should.
        let end = -1;
        for (let d = 0; d <= slack && end < 0; d++) for (const e of [Math.round(y + tall) + d, Math.round(y + tall) - d]) {
          if (e < H && blank[e] && !blank[e - 1]) { end = e; break; }
        }
        const row = end < 0 ? null : rowAt(y, end);
        if (row) { rows.push(row); y = end - 1; }
      }
      // A grid is one unbroken run of rows. Start from each certain one and follow the even spacing both ways,
      // which also picks up rows whose edges are too pale, dark or smudged to find alone.
      const between = a[1] - a[0] + 1, touching = Math.max(8, between * 3);
      for (const start of rows) {
        if (!start.sure || best.some((c) => c.y === start.y + 1 && c.h === start.end - start.y - 2)) continue;
        const run = [start], size = start.end - start.y;
        const next = (from: Row, way: 1 | -1): Row | null => {
          const near = rows.find((r) => (way > 0 ? r.y - from.end : from.y - r.end) >= 0 && (way > 0 ? r.y - from.end : from.y - r.end) <= touching);
          if (near) return near;
          for (const d of [0, 1, -1, 2, -2]) {
            const y = way > 0 ? from.end + between + d : from.y - between - size - d, end = y + size;
            if (y < 1 || end >= H) continue;
            const edge = (at: number) => Math.max(clear[at], clear[at - 1] ?? 0, clear[at + 1] ?? 0) >= 0.6;
            // Cut off by a solid bar: the page colour carries on past where the gap would be.
            if (!edge(y - 1) || !edge(end) || blank[y + 3 + between] || blank[end - 4 - between]) continue;
            const row = rowAt(y, end);
            if (row) return row;
          }
          return null;
        };
        for (let r = next(start, 1); r; r = next(r, 1)) { run.push(r); if (r.cells.length < 3) break; }
        for (let r = next(start, -1); r && r.cells.length === 3; r = next(r, -1)) run.unshift(r);
        const found = run.flatMap((r) => r.cells);
        if (found.length > best.length) best = found;
      }
    }
  }
  return best;
}

/** The page-coloured column nearest a third of the way across, as [first, last]. */
function findGap(at: number, W: number, H: number, wide: Uint8Array, isPage: (x: number, y: number) => boolean): [number, number] | null {
  const reach = Math.max(4, Math.round(W * 0.015)), from = Math.round(at) - reach, counts: number[] = [];
  for (let x = from; x <= Math.round(at) + reach; x++) {
    let n = 0;
    for (let y = 0; y < H; y += 2) if (wide[y] && isPage(x, y)) n++;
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
export function stitch<T>(shots: T[][], same: (a: T, b: T) => boolean): T[] {
  const left = shots.filter((s) => s.length);
  let out: T[] = left.shift() ?? [];
  while (left.length) {
    const places = (s: T[]) => s.map((t) => out.findIndex((o) => same(o, t)));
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
