"use client";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode, type RefObject } from "react";
import type { Ratio } from "@/lib/actions";
import type { Frame } from "@/lib/optimistic";
import { clock, isVideo } from "@/lib/media";
import { photoUrl, useSnapshot } from "@/lib/store";
import { backdrop } from "@/lib/story";
import { Close, Play } from "./icons";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
export const RATIO: Record<Ratio, number> = { "3:4": 3 / 4, "4:5": 4 / 5, "1:1": 1, "9:16": 9 / 16 };
/** One stiff spring for anything touched, a slower one for anything arriving. */
export const stiff = { type: "spring", stiffness: 420, damping: 42 } as const;
export const arrive = { type: "spring", stiffness: 260, damping: 32 } as const;

type Tone = "solid" | "soft" | "plain" | "danger";
export function Button({ tone = "soft", className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone }) {
  return (
    <button type="button" {...p} className={cx(
      "inline-flex min-h-11 items-center justify-center gap-2 rounded-full text-[15px] font-medium transition-[scale,opacity,background-color] duration-150 active:scale-[0.97] disabled:opacity-40",
      // A caller's own padding must win, and two padding classes would leave that to chance.
      !/(^|\s)px-/.test(className ?? "") && (tone === "plain" || tone === "danger" ? "px-3" : "px-5"),
      tone === "solid" && "bg-accent text-accent-ink",
      tone === "soft" && "bg-sunk text-ink",
      tone === "plain" && "text-ink",
      tone === "danger" && "text-[#b3261e] dark:text-[#ff9b92]",
      className,
    )} />
  );
}
export function IconButton({ label, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} {...p}
      className={cx("grid size-11 shrink-0 place-items-center rounded-full transition-[scale,background-color] duration-150 active:scale-90", className)} />
  );
}

export function Segmented<T extends string>({ value, options, onChange, label, className }: {
  value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; label: string; className?: string;
}) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className={cx("flex rounded-full bg-sunk p-1", className)}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}
          className={cx("relative min-h-9 flex-1 rounded-full px-2 text-[14px] whitespace-nowrap font-medium transition-colors", o.value === value ? "text-ink" : "text-ink2")}>
          {o.value === value && <motion.span layoutId={id} transition={stiff} className="absolute inset-0 rounded-full bg-surface shadow-[0_1px_4px_rgb(0_0_0/0.1)]" />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** How a full-size video behaves. Left out, it loops without sound. */
type Playback = { playing?: boolean; muted?: boolean; once?: boolean; video?: RefObject<HTMLVideoElement | null>; onRefused?: () => void };
type FramedProps = { frame: Frame; size?: "thumb" | "full"; alt?: string; className?: string; eager?: boolean; playback?: Playback };
const useShot = (id: string) => useSnapshot().state?.photos.find((p) => p.id === id);
/** A photo placed in its box exactly as it will be cropped. */
export function Framed(props: FramedProps) {
  const One = props.frame.fit ? Whole : Cropped;
  const clip = isVideo(useShot(props.frame.photoId));
  if (props.size !== "full") return <One {...props} />;
  // The small copy is usually already on the device, so it stands in until the sharp one arrives.
  return <><One {...props} size="thumb" alt="" /><One {...props} />{clip && <Clip {...props} />}</>;
}
const cropStyle = (frame: Frame) => {
  const at = `${frame.focusX * 100}% ${frame.focusY * 100}%`;
  return { objectPosition: at, transformOrigin: at, transform: frame.zoom === 1 ? undefined : `scale(${frame.zoom})` };
};
/** The moving picture, laid exactly over its still so there's never an empty box while it loads. */
function Clip({ frame, className, playback: { playing = true, muted = true, once, video, onRefused } = {} }: FramedProps) {
  const own = useRef<HTMLVideoElement>(null);
  const el = video ?? own;
  useEffect(() => {
    const v = el.current;
    if (!v) return;
    v.muted = muted;
    if (!playing) { v.pause(); return; }
    let live = true;
    v.play().catch((e: Error) => {
      if (!live || muted || e.name !== "NotAllowedError") return;
      // Phones may refuse sound that wasn't tapped for, but never a silent video.
      v.muted = true;
      v.play().catch(() => { /* the still stays up */ });
      onRefused?.();
    });
    return () => { live = false; };
  }, [el, playing, muted, onRefused]);
  return <video ref={el} src={photoUrl(frame.photoId, "video")} muted playsInline loop={!once} preload={playing ? "auto" : "none"} aria-hidden="true" disablePictureInPicture
    className={cx("photo pointer-events-none absolute inset-0 size-full", frame.fit ? "object-contain" : "object-cover", className)} style={frame.fit ? undefined : cropStyle(frame)} />;
}
/** Marks a still as a video, with how long it plays. */
export function VideoMark({ id, className }: { id: string; className?: string }) {
  const seconds = useShot(id)?.seconds;
  if (seconds == null) return null;
  return <span data-video className={cx("num pointer-events-none absolute flex items-center gap-0.5 rounded-full bg-black/65 py-0.5 pr-1.5 pl-1 text-[11px] leading-4 font-medium text-white", className ?? "bottom-1 left-1")}>
    <Play size={11} fill="currentColor" />{clock(seconds)}</span>;
}
/** The whole photo on its own colours, the way a story shows one that doesn't fill the screen. */
function Whole({ frame, size = "thumb", alt = "", className, eager }: FramedProps) {
  const [a, b] = backdrop(useShot(frame.photoId)?.stats);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={photoUrl(frame.photoId, size)} alt={alt} draggable={false} loading={eager ? "eager" : "lazy"} decoding="async"
      className={cx("photo absolute inset-0 size-full object-contain", className)} style={size === "thumb" ? { background: `linear-gradient(${a}, ${b})` } : undefined} />
  );
}
function Cropped({ frame, size = "thumb", alt = "", className, eager }: FramedProps) {
  return (
    // Private photos behind a session check, already sized on import, so next/image has nothing to add.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={photoUrl(frame.photoId, size)} alt={alt} draggable={false} loading={eager ? "eager" : "lazy"} decoding="async"
      className={cx("photo absolute inset-0 size-full object-cover", className)}
      style={cropStyle(frame)} />
  );
}
/** Instagram crops the middle 3:4 out of whatever shape you post. This nests the two crops the same way. */
export function GridCrop({ frame, ratio, alt, eager }: { frame: Frame; ratio: Ratio; alt?: string; eager?: boolean }) {
  return (
    <span className="absolute inset-y-0 left-1/2 block -translate-x-1/2 overflow-hidden" style={{ width: `${(RATIO[ratio] / 0.75) * 100}%` }}>
      <Framed frame={frame} alt={alt} eager={eager} />
    </span>
  );
}

export function Sheet({ open, onClose, title, children, action, tall }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; action?: ReactNode; tall?: boolean;
}) {
  return <AnimatePresence>{open && <SheetBody onClose={onClose} title={title} action={action} tall={tall}>{children}</SheetBody>}</AnimatePresence>;
}
function SheetBody({ onClose, title, children, action, tall }: {
  onClose: () => void; title: string; children: ReactNode; action?: ReactNode; tall?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = was; d.close(); };
  }, []);
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <motion.div className="absolute inset-0 bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.div
        initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={arrive}
        className={cx(
          "absolute inset-x-0 bottom-0 mx-auto flex max-h-[calc(100dvh-var(--safe-t)-12px)] w-full max-w-[560px] flex-col overflow-hidden rounded-t-(--radius-sheet) bg-paper text-ink lg:bottom-6 lg:rounded-(--radius-sheet)",
          tall && "h-[calc(100dvh-var(--safe-t)-12px)] lg:h-[calc(100dvh-48px)]",
        )}>
        <header className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-1">
          <IconButton label="Close" onClick={onClose}><Close /></IconButton>
          <h2 id={id} className="heading min-w-0 flex-1 truncate text-center">{title}</h2>
          <div className="flex min-w-11 justify-end pr-1">{action}</div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-2 pb-[calc(var(--safe-b)+24px)]">{children}</div>
      </motion.div>
    </dialog>
  );
}

export function Toasts() {
  const { toast } = useSnapshot();
  const ref = useRef<HTMLDivElement>(null);
  const id = toast?.id;
  useEffect(() => {
    // A popover opened last sits above any open sheet, which ordinary z-index can't do.
    const el = ref.current;
    if (!el?.showPopover) return;
    if (el.matches(":popover-open")) el.hidePopover();
    if (id) el.showPopover();
  }, [id]);
  return (
    <div ref={ref} popover="manual" role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-auto bottom-[calc(var(--safe-b)+92px)] m-0 h-14 w-full items-end justify-center overflow-visible bg-transparent px-6 open:flex lg:bottom-8">
      <AnimatePresence>
        {toast && (
          <motion.p key={toast.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={stiff}
            className={cx("absolute rounded-full px-5 py-3 text-center text-[14px] font-medium shadow-[0_8px_24px_rgb(0_0_0/0.22)]",
              toast.tone === "bad" ? "bg-[#8c1d18] text-white" : "bg-ink text-paper")}>
            {toast.text}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-baseline justify-between gap-3 text-[14px] font-medium">{label}{hint && <span className="quiet num text-[13px] font-normal">{hint}</span>}</span>
      {children}
    </label>
  );
}
export const inputClass = "w-full rounded-(--radius-tile) bg-surface px-4 py-3 text-ink placeholder:text-ink2 outline-none ring-1 ring-line focus:ring-2 focus:ring-accent transition-shadow";
