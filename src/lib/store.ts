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

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, tone: "good" | "bad" = "good") {
  clearTimeout(toastTimer);
  emit({ toast: { id: ++seq, text, tone } });
  toastTimer = setTimeout(() => emit({ toast: null }), tone === "bad" ? 5000 : 2600);
}

export async function refresh(open = false) {
  if (pending.length) return;
  const started = seq;
  try {
    const res = await fetch(`/api/state${open ? "?open" : ""}`, { cache: "no-store" });
    if (res.status === 401) return emit({ signedOut: true });
    if (!res.ok) throw new Error();
    const next = (await res.json()) as State;
    // If an edit began while this was in flight, its own answer will be newer.
    if (pending.length || seq !== started) return;
    accept(next);
    emit({ signedOut: false, offline: false });
  } catch {
    emit({ offline: true });
  }
}

export type Outcome = { ok: boolean; inviteToken?: string };

/** Shows a change at once, then sends it. Changes go one at a time, in the order they were made. */
export function act(wanted: Action, opts: { note?: string; quiet?: boolean } = {}): Promise<Outcome> {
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
      if (res.status === 401) { emit({ signedOut: true }); return { ok: false }; }
      if (!res.ok) {
        emit();
        toast(body.error ?? "That didn't save. Try again.", "bad");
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
  const tick = () => { if (document.visibilityState === "visible") void refresh(); };
  const timer = setInterval(tick, 5000);
  document.addEventListener("visibilitychange", tick);
  return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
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
export const photoUrl = (id: string, size: "thumb" | "full" = "thumb") => `/api/photos/${id}?size=${size}`;
export const makeId = () => crypto.randomUUID();
