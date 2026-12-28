"use client";
import { useState } from "react";
import { Button, inputClass } from "@/components/ui";

export default function Enter() {
  const [pass, setPass] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="relative grid min-h-dvh content-center px-6">
      <div className="wash" aria-hidden="true" />
      <form className="relative mx-auto w-full max-w-sm space-y-5" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setError("");
        const res = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passphrase: pass }) }).catch(() => null);
        if (res?.ok) { location.replace("/workshop"); return; }
        setError((await res?.json().catch(() => null))?.error ?? "Can't connect. Try again."); setBusy(false);
      }}>
        <h1 className="title">Proof</h1>
        <p className="quiet">See the post on your profile before anyone else does.</p>
        <div>
          <input className={inputClass} type="password" autoComplete="current-password" aria-label="Passphrase" placeholder="Passphrase" value={pass}
            onChange={(e) => setPass(e.target.value)} aria-invalid={!!error} aria-describedby="err" />
          <p id="err" role="alert" className="mt-2 min-h-6 text-[14px] text-[#a3231b] dark:text-[#ff9b92]">{error}</p>
        </div>
        <Button tone="solid" type="submit" className="w-full" disabled={!pass || busy}>Open</Button>
        <p className="quiet text-[14px]">Were you invited? Open the link you were sent instead.</p>
      </form>
    </main>
  );
}
