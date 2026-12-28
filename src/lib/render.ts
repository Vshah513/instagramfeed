"use client";
import type { Ratio } from "./actions";
import type { Frame, Post } from "./optimistic";
import { visible } from "./second-eye";
import { photoUrl } from "./store";

const TALL: Record<Ratio, number> = { "3:4": 1440, "4:5": 1350, "1:1": 1080 };

/** Draws exactly the part of the photo the crop shows. */
export async function cropped(frame: Frame, ratio: Ratio, size: "thumb" | "full", width: number): Promise<HTMLCanvasElement> {
  const img = new Image();
  img.src = photoUrl(frame.photoId, size);
  await img.decode();
  const w = img.naturalWidth, h = img.naturalHeight, height = Math.round((width * TALL[ratio]) / 1080);
  const v = visible({ width: w, height: h, stats: null }, frame, width / height);
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, v.x * w, v.y * h, v.w * w, v.h * h, 0, 0, width, height);
  return c;
}

/** Every photo in the post at the size Instagram keeps, in order. */
export async function renderPost(post: Post, onStep: (done: number) => void): Promise<File[]> {
  const files: File[] = [];
  for (const [i, frame] of post.slides.entries()) {
    const c = await cropped(frame, post.ratio, "full", 1080);
    const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("encode"))), "image/jpeg", 0.93));
    c.width = 0;
    files.push(new File([blob], `post-${String(i + 1).padStart(2, "0")}.jpg`, { type: "image/jpeg" }));
    onStep(i + 1);
  }
  return files;
}
