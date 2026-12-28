"use client";
import { useSyncExternalStore } from "react";
import type { Ratio } from "./actions";
import type { Frame } from "./optimistic";

export type Flight = { postId: string; frame: Frame; ratio: Ratio; from: { left: number; top: number; width: number; height: number } };
type Ui = {
  editing: string | null; viewing: string | null;
  /** The story being played, or "all" for everything behind the ring. */
  story: string | null;
  flight: Flight | null;
  clean: boolean;
  /** null follows the phone's own light or dark setting. */
  igDark: boolean | null;
};
let ui: Ui = { editing: null, viewing: null, story: null, flight: null, clean: false, igDark: null };
const first = ui;
const listeners = new Set<() => void>();
export const setUi = (p: Partial<Ui>) => { ui = { ...ui, ...p }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useUi = () => useSyncExternalStore(subscribe, () => ui, () => first);

export function useMedia(query: string) {
  return useSyncExternalStore(
    (l) => { const m = matchMedia(query); m.addEventListener("change", l); return () => m.removeEventListener("change", l); },
    () => matchMedia(query).matches, () => false,
  );
}
export const useIgDark = () => { const system = useMedia("(prefers-color-scheme: dark)"); return useUi().igDark ?? system; };
export const useWide = () => useMedia("(min-width: 1024px)");
export const buzz = (ms = 8) => { try { navigator.vibrate?.(ms); } catch { /* not supported */ } };
