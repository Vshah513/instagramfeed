import { analyze } from "./analyze";
import type { PhotoStats } from "./actions";

const FULL = 2160, THUMB = 640, SAMPLE = 200;
export type Prepared = { full: Blob; thumb: Blob; width: number; height: number; stats: PhotoStats };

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
  const ctx = c.getContext("2d", { willReadFrequently: w <= SAMPLE })!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
  return c;
}
const encode = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((ok, no) =>
  c.toBlob((b) => (b ? ok(b) : no(new Error("encode"))), "image/jpeg", q));

export function measure(src: CanvasImageSource, w: number, h: number): PhotoStats {
  const k = Math.min(1, SAMPLE / Math.max(w, h));
  const sw = Math.max(9, Math.round(w * k)), sh = Math.max(9, Math.round(h * k));
  const c = draw(src, sw, sh);
  return analyze(c.getContext("2d")!.getImageData(0, 0, sw, sh));
}

/** Resizes and measures on the device. Re-encoding also drops location and camera data. */
export async function prepare(file: Blob): Promise<Prepared> {
  const src = await decode(file);
  const [w, h] = sizeOf(src);
  if (!w || !h) throw new Error("empty");
  const k = Math.min(1, FULL / Math.max(w, h));
  const width = Math.max(1, Math.round(w * k)), height = Math.max(1, Math.round(h * k));
  const full = draw(src, width, height);
  if ("close" in src) src.close();
  // Thumbnails are sized by their short side so a tall photo still looks sharp in the grid.
  const t = Math.min(1, THUMB / Math.min(width, height));
  const thumb = draw(full, Math.round(width * t), Math.round(height * t));
  const [a, b] = await Promise.all([encode(full, 0.88), encode(thumb, 0.82)]);
  const stats = measure(thumb, thumb.width, thumb.height);
  full.width = thumb.width = 0; // iOS frees canvas memory only when the canvas is emptied
  return { full: a, thumb: b, width, height, stats };
}

export async function measureUrl(url: string): Promise<PhotoStats> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return measure(img, img.naturalWidth, img.naturalHeight);
}
