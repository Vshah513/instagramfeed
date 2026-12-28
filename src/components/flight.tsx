"use client";
import { animate } from "motion/react";
import { useEffect, useRef } from "react";
import { buzz, setUi, useUi, type Flight } from "@/lib/ui";
import { GridCrop } from "./ui";

/** The moment the app is built around: a photo leaves the workshop and lands in its place on the grid. */
export function FlightLayer() {
  const { flight } = useUi();
  return flight ? <Flying key={flight.postId} flight={flight} /> : null;
}
function Flying({ flight }: { flight: Flight }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let stop = false, raf = 0;
    let ride: { stop: () => void } | undefined;
    const done = () => { if (!stop) setUi({ flight: null }); };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { done(); return; }
    const began = performance.now();
    const seek = () => {
      const tile = document.querySelector<HTMLElement>(`[data-tile="${CSS.escape(flight.postId)}"]`);
      if (!tile) { if (performance.now() - began > 1500) done(); else raf = requestAnimationFrame(seek); return; }
      tile.scrollIntoView({ block: "center", behavior: "instant" });
      const r = tile.getBoundingClientRect();
      ride = animate(ref.current!, {
        left: [flight.from.left, r.left], top: [flight.from.top, r.top], width: [flight.from.width, r.width], height: [flight.from.height, r.height],
        borderRadius: [20, 0], rotate: [0, -2.5, 0], boxShadow: ["0 0px 0px rgb(0 0 0 / 0)", "0 26px 60px rgb(0 0 0 / 0.4)", "0 0px 0px rgb(0 0 0 / 0)"],
      }, { type: "spring", duration: 0.85, bounce: 0.12, rotate: { duration: 0.7, ease: "easeInOut" }, boxShadow: { duration: 0.7 }, onComplete: () => { buzz(16); done(); } });
    };
    raf = requestAnimationFrame(seek);
    return () => { stop = true; cancelAnimationFrame(raf); ride?.stop(); };
  }, [flight]);
  const { from } = flight;
  return (
    <div ref={ref} data-flight aria-hidden="true" className="pointer-events-none fixed z-50 overflow-hidden rounded-(--radius-card)"
      style={{ left: from.left, top: from.top, width: from.width, height: from.height }}>
      <GridCrop frame={flight.frame} ratio={flight.ratio} eager />
    </div>
  );
}
