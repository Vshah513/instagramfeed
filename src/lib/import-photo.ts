import { analyze, sharpnessOf, type Pixels } from "./analyze";
import type { PhotoStats } from "./actions";
import { withoutDetails } from "./media";

const FULL = 2160, THUMB = 640, SAMPLE = 200;
export type Prepared = { full: Blob; thumb: Blob; width: number; height: number; stats: PhotoStats; video?: Blob; seconds?: number };

type Drawable = ImageBitmap | HTMLImageElement;
const sizeOf = (s: Drawable) =>
  s instanceof HTMLImageElement ? [s.naturalWidth, s.naturalHeight] : [s.width, s.height];

async function viaImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(url); }
}
async function decode(file: Blob): Promise<Drawable> {
  try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { /* next */ }
  try { return await viaImage(file); } catch { /* next */ }
  // iPhone HEIC on a browser that can't read it: convert on this device, loaded only when needed.
  const { heicTo } = await import("heic-to");
  return createImageBitmap(await heicTo({ blob: file, type: "image/jpeg", quality: 0.95 }));
}

function draw(src: CanvasImageSource, w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: Math.max(w, h) <= 640 })!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
  return c;
}
const encode = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((ok, no) =>
  c.toBlob((b) => (b ? ok(b) : no(new Error("encode"))), "image/jpeg", q));

export function measure(src: CanvasImageSource, w: number, h: number): PhotoStats {
  const pixels = (long: number): Pixels => {
    const k = Math.min(1, long / Math.max(w, h));
    const pw = Math.max(9, Math.round(w * k)), ph = Math.max(9, Math.round(h * k));
    return draw(src, pw, ph).getContext("2d")!.getImageData(0, 0, pw, ph);
  };
  return { ...analyze(pixels(SAMPLE)), sharpness: sharpnessOf(pixels(640)) };
}

/** Resizes and measures on the device. Re-encoding also drops location and camera data. */
export async function prepare(file: Blob): Promise<Prepared> {
  const src = await decode(file);
  const [w, h] = sizeOf(src);
  return shrink(src, w, h);
}
async function shrink(src: CanvasImageSource, w: number, h: number): Promise<Prepared> {
  if (!w || !h) throw new Error("empty");
  const k = Math.min(1, FULL / Math.max(w, h));
  const width = Math.max(1, Math.round(w * k)), height = Math.max(1, Math.round(h * k));
  const full = draw(src, width, height);
  if (src instanceof ImageBitmap) src.close();
  // Thumbnails are sized by their short side so a tall photo still looks sharp in the grid.
  const t = Math.min(1, THUMB / Math.min(width, height));
  const thumb = draw(full, Math.round(width * t), Math.round(height * t));
  const [a, b] = await Promise.all([encode(full, 0.88), encode(thumb, 0.82)]);
  const stats = measure(thumb, thumb.width, thumb.height);
  full.width = thumb.width = 0; // iOS frees canvas memory only when the canvas is emptied
  return { full: a, thumb: b, width, height, stats };
}

/** Takes a still from near the start. The clip itself is kept as it is, apart from where it was filmed. */
export async function prepareVideo(file: Blob): Promise<Prepared> {
  const video = await withoutDetails(file);
  const url = URL.createObjectURL(video);
  const v = document.createElement("video");
  const once = (name: string, ready: () => boolean) => new Promise<void>((ok, no) => {
    if (ready()) return ok();
    v.addEventListener(name, () => ok(), { once: true });
    v.addEventListener("error", () => no(new Error("unreadable video")), { once: true });
    setTimeout(() => no(new Error("video took too long")), 20_000);
  });
  try {
    v.muted = v.playsInline = true;
    v.preload = "auto";
    v.src = url;
    await once("loadedmetadata", () => v.readyState >= 1);
    // iPhones don't read any frames until asked to play.
    v.play().then(() => v.pause(), () => { /* Low Power Mode refuses, and the seek below may still do */ });
    const seeked = once("seeked", () => false);
    v.currentTime = Math.min(0.1, v.duration / 2);
    await seeked;
    await once("loadeddata", () => v.readyState >= 2);
    return { ...(await shrink(v, v.videoWidth, v.videoHeight)), video, seconds: v.duration };
  } finally {
    v.removeAttribute("src"); v.load();
    URL.revokeObjectURL(url);
  }
}

export type CutPost = { blob: Blob; stats: PhotoStats };
export type CutHighlight = { blob: Blob; stats: PhotoStats; print: number[]; name: HTMLCanvasElement | null };

/** Cuts a screenshot of a profile into its posts and highlights, all on this device. */
export async function cutScreenshot(file: Blob): Promise<{ posts: CutPost[]; highlights: CutHighlight[] }> {
  const [{ findTiles }, { findHighlights, inkOf }] = await Promise.all([import("./grid-shot"), import("./highlight-shot")]);
  const src = await decode(file);
  const [w, h] = sizeOf(src);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0);
  if ("close" in src) src.close();
  const pixels = ctx.getImageData(0, 0, w, h);
  const cut = (r: { x: number; y: number; w: number; h: number }) => {
    const t = document.createElement("canvas");
    t.width = r.w; t.height = r.h;
    t.getContext("2d")!.drawImage(c, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    return t;
  };
  const posts: CutPost[] = [], highlights: CutHighlight[] = [];
  const tiles = findTiles(pixels);
  for (const r of tiles) {
    const t = cut(r);
    posts.push({ blob: await encode(t, 0.94), stats: measure(t, r.w, r.h) });
    t.width = 0;
  }
  for (const m of findHighlights(pixels, tiles[0]?.y)) {
    const t = cut(m.cover);
    roundOff(t);
    const stats = measure(t, t.width, t.height);
    let name: HTMLCanvasElement | null = null;
    if (m.label) {
      const ink = inkOf(pixels, m.label);
      const small = document.createElement("canvas");
      small.width = ink.width; small.height = ink.height;
      small.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(ink.data), ink.width, ink.height), 0, 0);
      // Letters about 40 pixels tall read best.
      const k = 48 / m.label.h;
      name = draw(small, Math.round(ink.width * k), Math.round(ink.height * k));
    }
    highlights.push({ blob: await encode(t, 0.94), stats, print: m.print, name });
    t.width = 0;
  }
  c.width = 0;
  return { posts, highlights };
}

/** Covers the corners outside a round picture, where the ring and page show, with the picture's own colour. */
function roundOff(c: HTMLCanvasElement) {
  const ctx = c.getContext("2d")!, r = c.width / 2;
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  const sum = [0, 0, 0];
  let n = 0;
  for (let a = 0; a < 64; a++) {
    const x = Math.round(r + Math.cos((a * Math.PI) / 32) * r * 0.92), y = Math.round(r + Math.sin((a * Math.PI) / 32) * r * 0.92), i = (y * c.width + x) * 4;
    for (let k = 0; k < 3; k++) sum[k] += data[i + k];
    n++;
  }
  ctx.fillStyle = `rgb(${sum.map((v) => Math.round(v / n)).join(" ")})`;
  ctx.beginPath();
  ctx.rect(0, 0, c.width, c.height);
  ctx.arc(r, r, r - 0.5, 0, Math.PI * 2, true);
  ctx.fill("evenodd");
}

export async function measureUrl(url: string): Promise<PhotoStats> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return measure(img, img.naturalWidth, img.naturalHeight);
}
