"use client";
import { useMemo, useSyncExternalStore } from "react";
import { isSuggestible, type Action } from "./actions";
import { predict } from "./optimistic";
import type { State } from "./state";

type Snapshot = {
  state: State | null; signedOut: boolean; offline: boolean;
  toast: { id: number; text: string; tone: "good" | "bad" } | null;
};
let server: State | null = null;
let serverText = "";
let pending: { key: number; action: Action }[] = [];
let snap: Snapshot = { state: null, signedOut: false, offline: false, toast: null };
let chain: Promise<unknown> = Promise.resolve();
let seq = 0;
const listeners = new Set<() => void>();
const initial = snap;

function emit(over: Partial<Snapshot> = {}) {
  const state = server && pending.reduce((s, p) => predict(s, p.action), server);
  snap = { ...snap, state, ...over };
  listeners.forEach((l) => l());
}
function accept(next: State) {
  const text = JSON.stringify(next);
  if (text === serverText && !pending.length) return;
  serverText = text; server = next;
}

/** Private photos and plans mustn't stay readable on a device that's no longer signed in. */
const wipeSaved = () => { if (typeof caches !== "undefined") void caches.keys().then((ks) => ks.forEach((k) => void caches.delete(k))).catch(() => {}); };
function leave() { wipeSaved(); server = null; serverText = ""; emit({ signedOut: true }); }
export async function signOut() {
  await fetch("/api/session", { method: "DELETE" }).catch(() => null);
  leave();
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, tone: "good" | "bad" = "good", ms = tone === "bad" ? 5000 : 2600) {
  clearTimeout(toastTimer);
  emit({ toast: { id: ++seq, text, tone } });
  toastTimer = setTimeout(() => emit({ toast: null }), ms);
}

export async function refresh(open = false) {
  if (pending.length) return;
  const started = seq;
  try {
    const res = await fetch(`/api/state${open ? "?open" : ""}`, { cache: "no-store" });
    if (res.status === 401) return leave();
    if (!res.ok) throw new Error();
    const next = (await res.json()) as State;
    // If an edit began while this was in flight, its own answer will be newer.
    if (pending.length || seq !== started) return;
    accept(next);
    emit({ signedOut: false, offline: res.headers.has("x-proof-saved") });
  } catch {
    emit({ offline: true });
  }
}

export type Outcome = { ok: boolean; inviteToken?: string };

/** Shows a change at once, then sends it. Changes go one at a time, in the order they were made. */
export function act(wanted: Action, opts: { note?: string; quiet?: boolean; silent?: boolean } = {}): Promise<Outcome> {
  const guest = snap.state?.me.role === "guest";
  const asIdea = guest && isSuggestible(wanted);
  const action: Action = asIdea ? { type: "suggest", action: wanted, note: opts.note ?? "" } : wanted;
  const key = ++seq;
  pending = [...pending, { key, action }];
  emit();
  const job = chain.then(async (): Promise<Outcome> => {
    try {
      const res = await fetch("/api/act", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action),
      });
      const body = await res.json().catch(() => ({}));
      pending = pending.filter((p) => p.key !== key);
      if (res.status === 401) { leave(); return { ok: false }; }
      if (!res.ok) {
        emit();
        if (!opts.silent) toast(body.error ?? "That didn't save. Try again.", "bad");
        return { ok: false };
      }
      accept(body.state);
      emit({ offline: false });
      if (asIdea && !opts.quiet) toast("Suggestion sent");
      return { ok: true, inviteToken: body.inviteToken };
    } catch {
      pending = pending.filter((p) => p.key !== key);
      emit({ offline: true });
      toast("You're offline, so that didn't save.", "bad");
      return { ok: false };
    }
  });
  chain = job;
  return job;
}

export function startPolling() {
  void refresh(true);
  let active = Date.now(), checked = Date.now();
  const wake = () => {
    const away = Date.now() - checked > 20_000;
    active = Date.now();
    if (away) tick();
  };
  const tick = () => {
    if (document.visibilityState !== "visible") return;
    // An app left open on a desk checks less and less, then stops, so the free database can sleep.
    const idle = Date.now() - active, since = Date.now() - checked;
    if (idle > 15 * 60_000 || (idle > 2 * 60_000 && since < 30_000)) return;
    checked = Date.now();
    void refresh();
  };
  const shown = () => { if (document.visibilityState === "visible") wake(); };
  const timer = setInterval(tick, 5000);
  const events = ["pointerdown", "keydown", "online", "focus"] as const;
  events.forEach((e) => addEventListener(e, wake, { passive: true }));
  document.addEventListener("visibilitychange", shown);
  return () => {
    clearInterval(timer); events.forEach((e) => removeEventListener(e, wake));
    document.removeEventListener("visibilitychange", shown);
  };
}

async function post(path: string, method: "POST" | "DELETE", body?: unknown) {
  try {
    const res = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) leave();
    return res.ok ? { ok: true as const, data } : { ok: false as const, error: (data.error as string) ?? "That didn't work. Try again." };
  } catch { return { ok: false as const, error: "Can't connect. Try again." }; }
}
let syncing: Promise<string | null> | null = null;
/** Pulls new posts in small batches until there are none left. Returns a message only if it failed. */
export function syncInstagram(): Promise<string | null> {
  return (syncing ??= (async () => {
    for (let i = 0; i < 8; i++) {
      const r = await post("/api/instagram/sync", "POST");
      await refresh();
      if (!r.ok) return r.error;
      if (!r.data.remaining) return null;
    }
    return null;
  })().finally(() => { syncing = null; }));
}
export async function connectInstagram(token: string): Promise<string | null> {
  const r = await post("/api/instagram", "POST", { token });
  if (!r.ok) return r.error;
  await refresh();
  return null;
}
export async function disconnectInstagram() {
  const r = await post("/api/instagram", "DELETE");
  if (!r.ok) toast(r.error, "bad");
  await refresh();
}
let autoSynced = false;
export function syncIfStale(last: string) {
  if (autoSynced || (last !== "never" && Date.now() - +new Date(last) < 6 * 60 * 60 * 1000)) return;
  autoSynced = true;
  void syncInstagram();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useSnapshot = () => useSyncExternalStore(subscribe, () => snap, () => initial);
export function useProof() {
  const { state } = useSnapshot();
  if (!state) throw new Error("useProof used before the state loaded");
  return useMemo(() => ({
    state, isOwner: state.me.role === "owner",
    photo: new Map(state.photos.map((p) => [p.id, p])),
    who: (id: string) => (id === "owner" ? state.profile.name || state.profile.username : state.names[id] ?? "Someone"),
  }), [state]);
}
export const photoUrl = (id: string, size: "thumb" | "full" | "video" = "thumb") => `/api/photos/${id}?size=${size}`;
export const makeId = () => crypto.randomUUID();
