import type { Pixels } from "./analyze";
import type { Rect } from "./grid-shot";

/**
 * Finds the highlights in a screenshot of a profile: a line of equal circles, close together on plain
 * page, each with a name centred underneath. Circles cut off by the side of the screen are left out.
 */
export type Mark = {
  /** The square around the picture inside the ring. */
  cover: Rect;
  /** The name's line of text, or null when there is none. */
  label: Rect | null;
  /** A small print of the cover and name together, for spotting the same one in the next screenshot. */
  print: number[];
};
type Circle = { cx: number; cy: number; r: number };
const PAGES = [[255, 255, 255], [0, 0, 0], [12, 16, 20], [18, 18, 18]];
/** How far a pixel is from the page before it counts as something drawn on it. */
const INK = 14;
/** Letters stand out far more than that, and more than the specks that saving as JPEG leaves around them. */
const TEXT = 60;

/** `bottom` is where the grid starts, when it's in view. Highlights are always above it. */
export function findHighlights({ data, width: W, height: H }: Pixels, bottom = H): Mark[] {
  const u = W / 393;
  // The page's exact colour is the commonest one down the left margin, which a profile's header keeps clear.
  const page = pageColour(data, W, bottom, Math.max(1, Math.round(5 * u)));
  if (!page) return [];
  const off = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    return Math.max(Math.abs(data[i] - page[0]), Math.abs(data[i + 1] - page[1]), Math.abs(data[i + 2] - page[2]));
  };
  const drawn = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && off(x, y) > INK;

  const inked = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && off(x, y) > TEXT;

  const circles = shapes(W, bottom, drawn).filter((b) => {
    const d = Math.max(b.w, b.h);
    return d >= 44 * u && d <= 100 * u && Math.abs(b.w - b.h) <= Math.max(3, d * 0.05) && b.x > 0 && b.x + b.w < W;
  }).map((b) => ({ cx: b.x + (b.w - 1) / 2, cy: b.y + (b.h - 1) / 2, r: (b.w + b.h) / 4 }))
    .map((c) => fit(c, u, drawn))
    .filter((c) => ringed(c, u, drawn))
    // A cover sits inside its ring, and only the ring counts.
    .filter((c, _, all) => !all.some((o) => o.r > c.r && Math.hypot(o.cx - c.cx, o.cy - c.cy) < o.r));

  // Circles in one line, the same size, with nothing but page between neighbours.
  const lines: Circle[][] = [];
  for (const c of circles.sort((a, b) => a.cx - b.cx)) {
    const line = lines.find((l) => {
      const p = l[l.length - 1], apart = c.cx - p.cx;
      return Math.abs(p.cy - c.cy) <= 3 * u && Math.abs(p.r - c.r) <= c.r * 0.07 && apart > p.r + c.r && apart < c.r * 3.3
        && bare(p.cx + p.r + 2 * u, c.cx - c.r - 2 * u, c.cy - c.r * 0.8, c.cy + c.r * 0.8, drawn);
    });
    if (line) line.push(c); else lines.push([c]);
  }
  const named = lines.map((line) => line.map((c, i) => {
    const near = Math.min(...[line[i - 1], line[i + 1]].filter((x) => !!x).map((x) => Math.abs(x.cx - c.cx)), c.r * 2.6);
    return { c, label: labelOf(c, near / 2, W, bottom, u, inked) };
  })).filter((line) => {
    if (line.length > 1) return line.some((m) => m.label);
    // One on its own could be the profile picture, which has the follower counts beside it.
    const { c, label } = line[0];
    return !!label && Math.abs(label.x + label.w / 2 - c.cx) <= 5 * u && bare(c.cx + c.r + 3 * u, Math.min(W - 1, c.cx + c.r * 7), c.cy - c.r * 0.8, c.cy + c.r * 0.8, drawn);
  });
  if (!named.length) return [];
  // Highlights are the last thing above the tabs, so with more than one line the lowest is theirs.
  const row = named.reduce((a, b) => (b[0].c.cy > a[0].c.cy ? b : a));
  return row.filter(({ c }) => !isPlus(c, u, drawn)).map(({ c, label }) => {
    const r = inner(c, u, drawn);
    const x = Math.round(c.cx - r), y = Math.round(c.cy - r), d = Math.round(r * 2);
    const cover = { x, y, w: d, h: d };
    // The same place under every circle, so the two prints of one highlight line up.
    const under = { x: Math.round(c.cx - c.r * 1.2), y: Math.round(c.cy + c.r + 4 * u), w: Math.round(c.r * 2.4), h: Math.round(20 * u) };
    return { cover, label, print: printOf({ data, width: W, height: H }, cover, under) };
  });
}

function pageColour(data: Uint8ClampedArray, W: number, H: number, x: number): number[] | null {
  let best: number[] | null = null, most = 0;
  for (const p of PAGES) {
    const seen: number[][] = [[], [], []];
    for (let y = 0; y < H; y += 2) {
      const i = (y * W + x) * 4;
      if ([0, 1, 2].every((c) => Math.abs(data[i + c] - p[c]) <= 5)) for (let c = 0; c < 3; c++) seen[c].push(data[i + c]);
    }
    if (seen[0].length > most) { most = seen[0].length; best = seen.map((v) => v.sort((a, b) => a - b)[v.length >> 1]); }
  }
  return most >= H * 0.05 ? best : null;
}

/** The box around each separate thing drawn on the page. */
function shapes(W: number, H: number, drawn: (x: number, y: number) => boolean): Rect[] {
  const todo = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (drawn(x, y)) todo[y * W + x] = 1;
  const out: Rect[] = [], stack: number[] = [];
  for (let s = 0; s < todo.length; s++) {
    if (!todo[s]) continue;
    let x0 = W, x1 = 0, y0 = H, y1 = 0;
    todo[s] = 0; stack.push(s);
    while (stack.length) {
      const i = stack.pop()!, x = i % W, y = (i - x) / W;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(H - 1, y + 1); ny++) for (let nx = Math.max(0, x - 1); nx <= Math.min(W - 1, x + 1); nx++) {
        const j = ny * W + nx;
        if (todo[j]) { todo[j] = 0; stack.push(j); }
      }
    }
    out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  return out;
}

const AROUND = Array.from({ length: 72 }, (_, i) => [Math.cos((i * Math.PI) / 36), Math.sin((i * Math.PI) / 36)]);
/** How much of a circle of this size is drawn on, 0 to 1. */
const drawnAt = (c: Circle, r: number, drawn: (x: number, y: number) => boolean) =>
  AROUND.filter(([dx, dy]) => drawn(Math.round(c.cx + dx * r), Math.round(c.cy + dy * r))).length / AROUND.length;

/** Settles a circle on its whole edge, so a speck on one side can't pull it off centre. */
function fit(c: Circle, u: number, drawn: (x: number, y: number) => boolean): Circle {
  const edge = AROUND.map(([dx, dy]) => {
    for (let r = c.r + 2 * u; r > c.r - 5 * u; r -= 0.5) if (drawn(Math.round(c.cx + dx * r), Math.round(c.cy + dy * r))) return r;
    return c.r;
  });
  const typical = [...edge].sort((a, b) => a - b)[edge.length >> 1];
  const near = edge.map((r) => Math.max(typical - 2 * u, Math.min(typical + 2 * u, r)) - typical);
  const mean = (f: (r: number, i: number) => number) => near.reduce((t, r, i) => t + f(r, i), 0) / near.length;
  return { cx: c.cx + 2 * mean((r, i) => r * AROUND[i][0]), cy: c.cy + 2 * mean((r, i) => r * AROUND[i][1]), r: typical };
}

/** Something round: drawn on all the way along its edge, and clear just outside it. */
function ringed(c: Circle, u: number, drawn: (x: number, y: number) => boolean) {
  const edge = AROUND.filter(([dx, dy]) => {
    for (let d = -1.5 * u; d <= 0.5; d += 0.5) if (drawn(Math.round(c.cx + dx * (c.r + d)), Math.round(c.cy + dy * (c.r + d)))) return true;
    return false;
  }).length / AROUND.length;
  return edge >= 0.92 && drawnAt(c, c.r + 1.5 * u, drawn) <= 0.08;
}

/** The size of the picture itself, inside the thin ring and the gap that follows it. */
function inner(c: Circle, u: number, drawn: (x: number, y: number) => boolean) {
  let r = c.r - 1, clear = false;
  for (; r > c.r * 0.78; r -= 0.5) {
    const v = drawnAt(c, r, drawn);
    if (v < 0.3) clear = true;
    else if (clear && v > 0.45) return r - 0.5;
  }
  // No gap: the picture goes right to the edge. A gap and nothing after it: a cover in the page's own colour.
  return clear ? c.r * 0.88 : c.r - Math.max(1, u);
}

function bare(x0: number, x1: number, y0: number, y1: number, drawn: (x: number, y: number) => boolean) {
  let n = 0, hit = 0;
  for (let y = Math.round(y0); y <= y1; y += 2) for (let x = Math.round(x0); x <= x1; x += 2) { n++; if (drawn(x, y)) hit++; }
  return !n || hit / n < 0.01;
}

/** The New button: a plus and nothing else. */
function isPlus(c: Circle, u: number, drawn: (x: number, y: number) => boolean) {
  const r = c.r * 0.75, arm = Math.max(2, 2.5 * u);
  let on = 0, stray = 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (dx * dx + dy * dy > r * r || !drawn(Math.round(c.cx + dx), Math.round(c.cy + dy))) continue;
    on++;
    if (Math.abs(dx) > arm && Math.abs(dy) > arm) stray++;
  }
  return on > 0 && on < Math.PI * r * r * 0.25 && stray <= on * 0.04 && drawn(Math.round(c.cx), Math.round(c.cy));
}

/** The first line of text under a circle. */
function labelOf(c: Circle, half: number, W: number, H: number, u: number, drawn: (x: number, y: number) => boolean): Rect | null {
  const x0 = Math.max(0, Math.round(c.cx - half)), x1 = Math.min(W - 1, Math.round(c.cx + half));
  const from = Math.ceil(c.cy + c.r + 2 * u), to = Math.min(H - 1, Math.round(c.cy + c.r + 30 * u));
  const row = (y: number) => { let n = 0; for (let x = x0; x <= x1; x++) if (drawn(x, y)) n++; return n; };
  for (let top = from; top <= to; top++) {
    if (!row(top)) continue;
    // Dots and accents sit a little apart from their letters.
    let end = top, quiet = 0;
    for (let y = top; y <= Math.min(H - 1, top + Math.round(22 * u)) && quiet <= 2 * u; y++) if (row(y)) { end = y; quiet = 0; } else quiet++;
    if (end - top > 20 * u) return null;
    // Specks left by saving as JPEG are too short to be a name.
    if (end - top < 4 * u) { top = end; continue; }
    let l = x1, r = x0;
    for (let y = top; y <= end; y++) for (let x = x0; x <= x1; x++) if (drawn(x, y)) { if (x < l) l = x; if (x > r) r = x; }
    return { x: l, y: top, w: r - l + 1, h: end - top + 1 };
  }
  return null;
}

/** Cells across the cover, and across and down the space for the name: about two to each point on screen. */
const COVER = 10, WIDE = 168, TALL = 40, REACH = 3;
function printOf({ data, width: W, height: H }: Pixels, cover: Rect, under: Rect) {
  const cells = (b: Rect, nx: number, ny: number, c: number) => Array.from({ length: nx * ny }, (_, k) => {
    const x0 = b.x + ((k % nx) * b.w) / nx, y0 = b.y + (Math.floor(k / nx) * b.h) / ny;
    let t = 0, n = 0;
    for (let y = Math.floor(y0); y < y0 + b.h / ny; y++) for (let x = Math.floor(x0); x < x0 + b.w / nx; x++) {
      t += data[(Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4 + c]; n++;
    }
    return Math.round(t / n);
  });
  // The corners outside the circle are page and ring, the same for every highlight, so they do no harm.
  return [...[0, 1, 2].flatMap((c) => cells(cover, COVER, COVER, c)), ...cells(under, WIDE, TALL, 1)];
}

/**
 * How far apart two highlights look: their covers on the whole, and the largest mark in one name that the
 * other lacks. Names are lined up first. A slight shift adds on one side of a letter what it takes from the
 * other, so it cancels out, while "2025" and "2026" still differ by a whole stroke.
 */
export function apart(a: Pick<Mark, "print">, b: Pick<Mark, "print">) {
  const pics = COVER * COVER * 3, p = a.print, q = b.print;
  let cover = 0;
  for (let i = 0; i < pics; i++) cover += Math.abs(p[i] - q[i]) / pics;
  let name = Infinity;
  for (let dy = -REACH; dy <= REACH; dy++) for (let dx = -REACH; dx <= REACH; dx++) {
    let worst = 0;
    for (let y = REACH + 1; y < TALL - REACH - 1 && worst < name; y++) for (let x = REACH + 1; x < WIDE - REACH - 1; x++) {
      let t = 0;
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) t += p[pics + (y + v) * WIDE + x + u] - q[pics + (y + v + dy) * WIDE + x + u + dx];
      if (Math.abs(t) > worst) worst = Math.abs(t);
    }
    name = Math.min(name, worst);
  }
  return { cover, name: name / 9 };
}
/** The same highlight in two screenshots. Plain covers often match, so the names have to as well. */
export function sameMark(a: Pick<Mark, "print">, b: Pick<Mark, "print">) {
  const { cover, name } = apart(a, b);
  return cover < 9 && name < 95;
}

/** A name as black on white with room around it, whatever the page's colours, ready to be read. */
export function inkOf({ data, width: W, height: H }: Pixels, label: Rect): Pixels {
  const pad = Math.max(4, Math.round(label.h * 0.35)), w = label.w + pad * 2, h = label.h + pad * 2;
  const at = (x: number, y: number) => (Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))) * 4;
  const page = at(label.x - 2, label.y - 2);
  const far = new Float32Array(w * h);
  let most = 1;
  for (let y = 0; y < label.h; y++) for (let x = 0; x < label.w; x++) {
    const i = at(label.x + x, label.y + y);
    const v = (Math.abs(data[i] - data[page]) + Math.abs(data[i + 1] - data[page + 1]) + Math.abs(data[i + 2] - data[page + 2])) / 3;
    far[(y + pad) * w + x + pad] = v;
    if (v > most) most = v;
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < far.length; i++) { out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 255 - (far[i] / most) * 255; out[i * 4 + 3] = 255; }
  return { data: out, width: w, height: h };
}

/** What was read, tidied into a name. Anything the reader wasn't sure of is left for a person to type. */
export function tidyName(text: string, confidence: number) {
  if (confidence < 45) return "";
  const name = text.replace(/\s+/g, " ").replace(/(\.{2,}|…)\s*$/, "").trim();
  return /[\p{L}\p{N}]/u.test(name) ? name.slice(0, 16).trim() : "";
}
