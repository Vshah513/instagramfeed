"use client";
import { useSyncExternalStore } from "react";
import { toast } from "./store";

/** One song at a time for the whole app. The clip is streamed from Apple and never saved. */
type Now = { url: string | null; on: boolean };
const quiet: Now = { url: null, on: false };
let now = quiet;
let audio: HTMLAudioElement | null = null;
const listeners = new Set<() => void>();
const set = (n: Now) => { now = n; listeners.forEach((l) => l()); };
export const usePlayer = () => useSyncExternalStore(
  (l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => now, () => quiet);

export function play(url: string) {
  if (!audio) {
    audio = new Audio();
    audio.loop = true;
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") mute(); });
  }
  if (now.url !== url) { audio.src = url; }
  set({ url, on: true });
  audio.play().catch((e: Error) => {
    // Another song, or stop, took over before this one began.
    if (e.name === "AbortError" || now.url !== url) return;
    set({ url, on: false });
    // Phones may refuse sound that wasn't tapped for. The sound button is right there, so say nothing.
    if (e.name !== "NotAllowedError") toast("That preview won't play right now.", "bad");
  });
}
/** Silent, but keeps its place. */
export function mute() { audio?.pause(); if (now.on) set({ ...now, on: false }); }
export function stop() { audio?.pause(); set(quiet); }
