"use client";
import { useState } from "react";
import { REACTIONS, type ReactionKind } from "@/lib/actions";
import type { Post } from "@/lib/optimistic";
import { act, makeId, useProof } from "@/lib/store";
import { Send, Trash } from "./icons";
import { IconButton, cx, inputClass } from "./ui";

const LABEL: Record<ReactionKind, string> = { love: "Love it", fire: "This is the one", unsure: "Not sure" };

export function Discussion({ post }: { post: Post }) {
  const { state, who, isOwner } = useProof();
  const [text, setText] = useState("");
  const mine = post.reactions.find((r) => r.author === state.me.id)?.kind;
  if (isOwner && !state.people.length && !post.comments.length) return null;
  return (
    <section aria-labelledby={`talk-${post.id}`}>
      <h3 id={`talk-${post.id}`} className="heading mb-3">What people think</h3>
      <div className="flex flex-wrap gap-2">
        {REACTIONS.map((k) => {
          const by = post.reactions.filter((r) => r.kind === k);
          return (
            <button key={k} type="button" aria-pressed={mine === k} title={by.map((r) => who(r.author)).join(", ") || undefined}
              onClick={() => void act({ type: "react", postId: post.id, kind: mine === k ? null : k })}
              className={cx("min-h-10 rounded-full px-4 text-[14px] font-medium transition-[scale,background-color] active:scale-95", mine === k ? "bg-accent text-accent-ink" : "bg-sunk")}>
              {LABEL[k]}{by.length > 0 && <span className="num ml-1.5 opacity-75">{by.length}</span>}
            </button>
          );
        })}
      </div>
      {post.comments.length > 0 && (
        <ul className="mt-4 space-y-3">
          {post.comments.map((c) => (
            <li key={c.id} className="flex items-start gap-2">
              <p className="min-w-0 flex-1 break-words whitespace-pre-wrap"><b className="font-semibold">{who(c.author)}</b> {c.body}</p>
              {(isOwner || c.author === state.me.id) && <IconButton label="Delete comment" className="-my-2.5 text-ink2" onClick={() => void act({ type: "deleteComment", id: c.id })}><Trash size={16} /></IconButton>}
            </li>
          ))}
        </ul>
      )}
      <form className="mt-4 flex items-center gap-2" onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        void act({ type: "comment", id: makeId(), postId: post.id, body: text.trim() });
        setText("");
      }}>
        <input className={inputClass + " rounded-full!"} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="Say something" aria-label="Comment" />
        <IconButton label="Send" type="submit" disabled={!text.trim()} className="bg-accent text-accent-ink disabled:opacity-40"><Send size={19} /></IconButton>
      </form>
    </section>
  );
}
