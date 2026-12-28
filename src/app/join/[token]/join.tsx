"use client";
import { useEffect, useState } from "react";
import { Button, Field, inputClass } from "@/components/ui";

type View = { kind: "loading" } | { kind: "ask"; from: string | null } | { kind: "bad"; error: string };
const call = async (body: object) => {
  const res = await fetch("/api/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { ok: res.ok, body: await res.json().catch(() => ({})) };
};

export function Join({ token }: { token: string }) {
  const [view, setView] = useState<View>({ kind: "loading" });
  const [name, setName] = useState("");
  useEffect(() => {
    let live = true;
    call({ token }).then(({ ok, body }) => {
      if (!live) return;
      if (!ok) return setView({ kind: "bad", error: body.error ?? "This link didn't open." });
      if (body.joined) return location.replace("/feed");
      setName(body.suggestedName ?? ""); setView({ kind: "ask", from: body.from });
    }).catch(() => live && setView({ kind: "bad", error: "Can't connect. Check your internet and reopen the link." }));
    return () => { live = false; };
  }, [token]);
  return (
    <main className="relative grid min-h-dvh content-center px-6">
      <div className="wash" aria-hidden="true" />
      <div className="relative mx-auto w-full max-w-sm">
        {view.kind === "bad" && <><h1 className="title mb-4">Hm.</h1><p>{view.error}</p></>}
        {view.kind === "ask" && (
          <form className="space-y-6" onSubmit={async (e) => {
            e.preventDefault();
            const r = await call({ token, name }).catch(() => null);
            if (r?.ok && r.body.joined) location.replace("/feed");
            else setView({ kind: "bad", error: r?.body.error ?? "Can't connect. Reopen the link to try again." });
          }}>
            <h1 className="title">{view.from ? `${view.from} wants your eye` : "Your eye is wanted"}</h1>
            <p>Look through the posts being planned and suggest anything: a photo, a caption, a better order. Nothing changes until they accept it.</p>
            <Field label="Your name"><input className={inputClass} value={name} maxLength={40} autoComplete="given-name" onChange={(e) => setName(e.target.value)} /></Field>
            <Button tone="solid" type="submit" className="w-full" disabled={!name.trim()}>Take a look</Button>
          </form>
        )}
      </div>
    </main>
  );
}
