"use client";
import { useRef, useState } from "react";
import type { Ratio } from "@/lib/actions";
import type { Frame, Photo } from "@/lib/optimistic";
import { act } from "@/lib/store";
import { Framed, RATIO, cx } from "../ui";

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** The crop. Drag the photo to choose what shows; slide to zoom. */
export function Stage({ postId, frame, photo, ratio, editable, }: {
  postId: string; frame: Frame; photo?: Photo; ratio: Ratio; editable: boolean;
}) {
  const [draft, setDraft] = useState<Frame | null>(null);
  const start = useRef<{ x: number; y: number; f: Frame } | null>(null);
  const shown = draft ?? frame;
  const box = RATIO[ratio];
  const shape = photo ? photo.width / photo.height : box;
  const commit = async (f: Frame) => {
    await act({ type: "framePhoto", postId, photoId: f.photoId, focusX: f.focusX, focusY: f.focusY, zoom: f.zoom });
    setDraft(null);
  };
  const moveBy = (f: Frame, dx: number, dy: number, w: number, h: number): Frame => {
    const spareX = Math.max(w, h * shape) * f.zoom - w, spareY = Math.max(h, w / shape) * f.zoom - h;
    return {
      ...f,
      focusX: spareX > 1 ? clamp(f.focusX - dx / spareX) : f.focusX,
      focusY: spareY > 1 ? clamp(f.focusY - dy / spareY) : f.focusY,
    };
  };
  return (
    <div>
      <div data-stage
        className={cx("relative mx-auto max-h-[48dvh] w-full touch-none overflow-hidden rounded-(--radius-card) bg-sunk", editable && "cursor-grab active:cursor-grabbing")}
        style={{ aspectRatio: box, maxWidth: `calc(48dvh * ${box})` }}
        tabIndex={editable ? 0 : undefined} role={editable ? "application" : undefined}
        aria-label={editable ? "Crop. Drag, or use the arrow keys, to move the photo." : undefined}
        onKeyDown={(e) => {
          const d = { ArrowLeft: [12, 0], ArrowRight: [-12, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] }[e.key];
          if (!editable || !d) return;
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          const next = moveBy(shown, d[0], d[1], r.width, r.height);
          setDraft(next); void commit(next);
        }}
        onPointerDown={(e) => {
          if (!editable) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = { x: e.clientX, y: e.clientY, f: shown };
        }}
        onPointerMove={(e) => {
          if (!start.current) return;
          const r = e.currentTarget.getBoundingClientRect();
          setDraft(moveBy(start.current.f, e.clientX - start.current.x, e.clientY - start.current.y, r.width, r.height));
        }}
        onPointerUp={() => { start.current = null; if (draft) void commit(draft); }}
        onPointerCancel={() => { start.current = null; setDraft(null); }}>
        <Framed key={shown.photoId} frame={shown} size="full" eager alt="Selected photo" className="settle" />
      </div>
      {editable && (
        <input type="range" className="slim mx-auto mt-3 block max-w-64" min={1} max={3} step={0.01} value={shown.zoom} aria-label="Zoom"
          onChange={(e) => setDraft({ ...shown, zoom: Number(e.target.value) })}
          onPointerUp={() => draft && void commit(draft)} onKeyUp={() => draft && void commit(draft)} />
      )}
    </div>
  );
}
