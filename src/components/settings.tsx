"use client";
import { useEffect, useState } from "react";
import { ago } from "@/lib/ago";
import { connectInstagram, disconnectInstagram, signOut, syncInstagram, toast, useProof } from "@/lib/store";
import { useMedia } from "@/lib/ui";
import { GridImport } from "./profile/grid-import";
import { Button, Field, Sheet, inputClass } from "./ui";

export function Settings() {
  const { state } = useProof();
  const s = state.storage;
  return (
    <section aria-label="Settings" className="mt-12 space-y-8 border-t border-line pt-8">
      <Instagram />
      <InstallHint />
      {s && (
        <div>
          <h2 className="heading">Photo storage</h2>
          <p className="quiet num mt-1">{size(s.used)} of {size(s.limit)} used. New photos stop at the limit, to keep storage costs small.</p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-sunk" aria-hidden="true"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(1, Math.min(100, (s.used / s.limit) * 100))}%` }} /></div>
        </div>
      )}
      <SignOut />
    </section>
  );
}
const size = (b: number) => (b >= 1024 ** 3 ? `${+(b / 1024 ** 3).toFixed(1)} GB` : `${Math.round(b / 1024 ** 2)} MB`);

export function SignOut() {
  return <Button tone="plain" className="-ml-3" onClick={() => void signOut()}>Sign out on this device</Button>;
}

type InstallEvent = Event & { prompt: () => Promise<unknown> };
let ready: InstallEvent | null = null;
if (typeof window !== "undefined") addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); ready = e as InstallEvent; });

export function InstallHint() {
  const installed = useMedia("(display-mode: standalone)");
  const [can, setCan] = useState(false);
  const [apple, setApple] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCan(!!ready); setApple(/iPhone|iPad/.test(navigator.userAgent));
    const on = () => setCan(true);
    addEventListener("beforeinstallprompt", on);
    return () => removeEventListener("beforeinstallprompt", on);
  }, []);
  if (installed) return null;
  return (
    <div>
      <h2 className="heading">Put it on your phone</h2>
      <p className="quiet mt-1">{apple ? "Tap Safari's Share button, then Add to Home Screen. It opens full screen, like any other app."
        : can ? "It opens full screen, like any other app." : "Open this page on your phone. In the browser's menu, choose Add to Home Screen."}</p>
      {can && <Button className="mt-3" onClick={() => { void ready?.prompt(); ready = null; setCan(false); }}>Install</Button>}
    </div>
  );
}

function Instagram() {
  const { state } = useProof();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ig = state.instagram;
  if (!ig) return null;
  const sync = async () => {
    setBusy(true);
    const problem = await syncInstagram();
    setBusy(false);
    if (problem) toast(problem, "bad"); else toast("Up to date");
  };
  return (
    <div>
      <h2 className="heading">Instagram</h2>
      <p className="quiet mt-1">{!ig.connected ? "Bring in the posts you've already shared, from screenshots of your profile. Your account can stay private."
        : busy ? "Bringing in your posts…" : ig.lastSyncAt ? `Last updated ${ago(ig.lastSyncAt)}` : "Connected"}</p>
      {ig.error && !busy && <p role="alert" className="mt-2 text-[#a3231b] dark:text-[#ff9b92]">{ig.error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {ig.connected && <Button className="bg-surface!" disabled={busy} onClick={sync}>Update now</Button>}
        {!ig.connected && <GridImport className="bg-surface!">Use screenshots</GridImport>}
        <Button tone="plain" onClick={() => setOpen(true)}>{ig.connected ? "New key" : "Connect a public account"}</Button>
        {ig.connected && <Button tone="danger" onClick={() => { if (confirm("Disconnect Instagram? The posts already here will stay.")) void disconnectInstagram(); }}>Disconnect</Button>}
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Connect Instagram">{open && <Connect onDone={() => { setOpen(false); void sync(); }} />}</Sheet>
    </div>
  );
}

function Connect({ onDone }: { onDone: () => void }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form className="space-y-6" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError("");
      const problem = await connectInstagram(token.trim());
      setBusy(false);
      if (problem) setError(problem); else { setToken(""); onDone(); }
    }}>
      <p>This is only for public Creator or Business accounts. To stay private, use screenshots instead.</p>
      <p>You only do this once, and it&apos;s easier on a laptop. Meta sometimes renames these buttons, so go with the closest match.</p>
      <ol className="list-decimal space-y-3 pl-5 marker:font-medium">
        <li>In the Instagram app, open Settings, then Account type and tools, and switch to a professional account. Choose Creator. <b className="font-semibold">This makes your account public.</b></li>
        <li>Go to <a className="font-medium text-accent underline underline-offset-4" href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer">developers.facebook.com/apps</a>, sign in, and create an app. Pick the use case Other, then the type Business.</li>
        <li>On the app&apos;s page, find Instagram and choose Set up.</li>
        <li>Under Generate access tokens, add your Instagram account and sign in to it. Then choose Generate token and copy it.</li>
        <li>Paste it here. It&apos;s stored encrypted and renews itself every week.</li>
      </ol>
      <div>
        <Field label="Access token"><input className={inputClass} type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} aria-invalid={!!error} aria-describedby="ig-err" /></Field>
        <p id="ig-err" role="alert" className="mt-2 text-[14px] text-[#a3231b] dark:text-[#ff9b92]">{error}</p>
      </div>
      <Button tone="solid" type="submit" className="w-full" disabled={busy || !token.trim()}>{busy ? "Checking…" : "Connect"}</Button>
    </form>
  );
}
