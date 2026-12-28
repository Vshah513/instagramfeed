"use client";
import { useMemo, useState } from "react";
import { SYMBOLS, type SymbolName } from "@/lib/actions";
import { feedOf, type Highlight } from "@/lib/optimistic";
import { act, useProof } from "@/lib/store";
import { Check, Glyph, Trash } from "../icons";
import { PhotoPicker } from "../photo-picker";
import { Button, Field, IconButton, Segmented, Sheet, cx, inputClass } from "../ui";
import { GridImport } from "./grid-import";
import { HighlightIcon } from "./replica";

const BASICS = ["#f4f1ea", "#d9d5cf", "#1d1b17"];

export function HighlightEditor({ target, onClose, newId }: { target: Highlight | "new" | null; onClose: () => void; newId: () => string }) {
  return (
    <Sheet open={target !== null} onClose={onClose} title={target === "new" ? "New highlight" : "Highlight"}>
      {target && <Body key={target === "new" ? "new" : target.id} h={target === "new" ? null : target} onClose={onClose} newId={newId} />}
    </Sheet>
  );
}
function Body({ h, onClose, newId }: { h: Highlight | null; onClose: () => void; newId: () => string }) {
  const { state, photo } = useProof();
  const colors = useMemo(() => {
    // Offer colours already in the grid, so covers sit with the posts.
    const seen = feedOf(state).slice(0, 9).flatMap((p) => photo.get(p.slides[0]?.photoId)?.stats?.palette.slice(0, 2).map((c) => c.hex) ?? []);
    return [...new Set([...seen, ...BASICS])].slice(0, 12);
  }, [state, photo]);
  const [draft, setDraft] = useState({
    title: h?.title ?? "", kind: h?.kind ?? ("symbol" as const), photoId: h?.photoId ?? null,
    symbol: (h?.symbol ?? "sun") as SymbolName, color: h?.color ?? colors[0],
  });
  const [picking, setPicking] = useState(false);
  const set = (p: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...p }));
  const index = h ? state.highlights.findIndex((x) => x.id === h.id) : -1;
  const shift = (by: number) => {
    const ids = state.highlights.map((x) => x.id);
    ids.splice(index + by, 0, ...ids.splice(index, 1));
    void act({ type: "orderHighlights", ids });
  };
  return (
    <div className="space-y-6">
      {!h && <GridImport className="w-full" onDone={onClose}>Add from a screenshot</GridImport>}
      <div className="flex items-center gap-5"><HighlightIcon h={draft} /><div className="flex-1">
        <Field label="Name"><input className={inputClass} maxLength={16} value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="Travel" /></Field>
      </div></div>
      <Segmented label="Cover" value={draft.kind} options={[{ value: "symbol", label: "Symbol" }, { value: "color", label: "Color" }, { value: "photo", label: "Photo" }]}
        onChange={(kind) => { set({ kind }); if (kind === "photo" && !draft.photoId) setPicking(true); }} />
      {draft.kind === "symbol" && (
        <div role="radiogroup" aria-label="Symbol" className="grid grid-cols-6 gap-2">
          {SYMBOLS.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={draft.symbol === s} aria-label={s} onClick={() => set({ symbol: s })}
              className={cx("grid aspect-square place-items-center rounded-(--radius-tile) transition-[scale] active:scale-90", draft.symbol === s ? "bg-accent text-accent-ink" : "bg-sunk")}><Glyph name={s} size={24} /></button>
          ))}
        </div>
      )}
      {draft.kind === "photo" ? <Button onClick={() => setPicking(true)}>{draft.photoId ? "Choose another photo" : "Choose a photo"}</Button> : (
        <div role="radiogroup" aria-label="Color" className="flex flex-wrap gap-2.5">
          {colors.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={draft.color === c} aria-label={c} onClick={() => set({ color: c })}
              className={cx("size-11 rounded-full ring-1 ring-line transition-[scale] active:scale-90", draft.color === c && "ring-3 ring-accent ring-offset-2 ring-offset-paper")} style={{ background: c }} />
          ))}
        </div>
      )}
      <div className="flex items-center gap-2 pt-1">
        <Button tone="solid" className="flex-1" disabled={draft.kind === "photo" && !draft.photoId}
          onClick={() => { void act({ type: "saveHighlight", id: h?.id ?? newId(), ...draft }); onClose(); }}><Check size={19} />Save</Button>
        {h && index > 0 && <Button onClick={() => shift(-1)}>Move left</Button>}
        {h && index < state.highlights.length - 1 && <Button onClick={() => shift(1)}>Move right</Button>}
        {h && <IconButton label="Delete highlight" className="text-[#b3261e] dark:text-[#ff9b92]" onClick={() => { void act({ type: "deleteHighlight", id: h.id }); onClose(); }}><Trash /></IconButton>}
      </div>
      <PhotoPicker open={picking} onClose={() => setPicking(false)} title="Cover photo" max={1} confirm={() => "Use this photo"} onPick={([photoId]) => set({ photoId })} />
    </div>
  );
}
