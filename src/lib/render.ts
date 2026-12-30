"use client";
import type { PhotoStats, Ratio } from "./actions";
import { isVideo } from "./media";
import type { Frame, Photo, Post } from "./optimistic";
import { visible } from "./second-eye";
import { photoUrl } from "./store";
import { backdrop } from "./story";

const TALL: Record<Ratio, number> = { "3:4": 1440, "4:5": 1350, "1:1": 1080, "9:16": 1920 };

/** Draws exactly the part of the photo the crop shows. */
export async function cropped(frame: Frame, ratio: Ratio, size: "thumb" | "full", width: number, stats?: PhotoStats | null): Promise<HTMLCanvasElement> {
  const img = new Image();
  img.src = photoUrl(frame.photoId, size);
  await img.decode();
  const w = img.naturalWidth, h = img.naturalHeight, height = Math.round((width * TALL[ratio]) / 1080);
  const v = visible({ width: w, height: h, stats: null }, frame, width / height);
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  if (frame.fit) {
    const [top, bottom] = backdrop(stats);
    const g = ctx.createLinearGradient(0, 0, 0, height);
    g.addColorStop(0, top); g.addColorStop(1, bottom);
    ctx.fillStyle = g; ctx.fillRect(0, 0, width, height);
    const k = Math.min(width / w, height / h);
    ctx.drawImage(img, (width - w * k) / 2, (height - h * k) / 2, w * k, h * k);
    return c;
  }
  ctx.drawImage(img, v.x * w, v.y * h, v.w * w, v.h * h, 0, 0, width, height);
  return c;
}

/** Everything in the post, in order. Photos are cropped to the size Instagram keeps. Videos go as they are. */
export async function renderPost(post: Post, shotOf: (photoId: string) => Photo | undefined): Promise<File[]> {
  const files: File[] = [];
  for (const [i, frame] of post.slides.entries()) {
    const shot = shotOf(frame.photoId), name = `${post.kind}-${String(i + 1).padStart(2, "0")}`;
    if (isVideo(shot)) {
      const res = await fetch(photoUrl(frame.photoId, "video"));
      if (!res.ok) throw new Error("video");
      files.push(new File([await res.blob()], `${name}.mp4`, { type: "video/mp4" }));
      continue;
    }
    const c = await cropped(frame, post.ratio, "full", 1080, shot?.stats);
    const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("encode"))), "image/jpeg", 0.93));
    c.width = 0;
    files.push(new File([blob], `${name}.jpg`, { type: "image/jpeg" }));
  }
  return files;
}
