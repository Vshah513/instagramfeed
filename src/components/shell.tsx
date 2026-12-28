"use client";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { feedOf } from "@/lib/optimistic";
import { makeTheme, type Theme } from "@/lib/palette";
import { act, photoUrl, startPolling, syncIfStale, useProof, useSnapshot } from "@/lib/store";
import { useMedia, useUi, useWide } from "@/lib/ui";
import { importPhotos } from "@/lib/uploads";
import { EditorPane, EditorSheet } from "./editor/editor";
import { FlightLayer } from "./flight";
import { LiveMatch } from "./live-match";
import { People } from "./people";
import { PostViewer } from "./profile/post-view";
import { Replica } from "./profile/replica";
import { StoryPlayer } from "./profile/story-player";
import { Toasts, cx, stiff } from "./ui";
import { Wash } from "./wash";
import { Workshop } from "./workshop";

export function Shell() {
  const { state, signedOut, offline } = useSnapshot();
  const router = useRouter();
  useEffect(() => startPolling(), []);
  useEffect(() => { if (signedOut) router.replace("/enter"); }, [signedOut, router]);
  useEffect(() => {
    // Only the built app keeps an offline copy; in development it would serve stale code.
    if (process.env.NODE_ENV === "production") void navigator.serviceWorker?.register("/sw.js").catch(() => {});
  }, []);
  if (!state) {
    return <div className="grid min-h-dvh place-items-center px-8 text-center"><Wash0 />{offline && <p className="relative">Can&apos;t connect right now. Trying again.</p>}</div>;
  }
  return (
    <>
      <App /><Toasts />
      {offline && <p role="status" className="fixed inset-x-0 top-[calc(var(--safe-t)+8px)] z-30 mx-auto w-fit rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-paper">Offline. This is your last saved view.</p>}
    </>
  );
}
const Wash0 = () => <div className="wash" aria-hidden="true" />;

function useTheme(): Theme {
  const { state, photo } = useProof();
  const dark = useMedia("(prefers-color-scheme: dark)");
  const top = feedOf(state).slice(0, 9);
  // Before anything is on the feed, take the colour from the workshop instead.
  const from = top.length ? top : state.posts.slice(0, 9);
  const ids = (from.length ? from.map((p) => p.slides[0]?.photoId) : state.photos.slice(0, 6).map((p) => p.id)).filter(Boolean).join();
  // Compared by value, so a poll that changes nothing never disturbs the colours.
  const stats = JSON.stringify(ids ? ids.split(",").map((id) => photo.get(id)?.stats ?? null) : []);
  const theme = useMemo(() => makeTheme(JSON.parse(stats), dark ? "dark" : "light"), [stats, dark]);
  useEffect(() => {
    const s = document.documentElement.style;
    const vars: Record<string, string> = {
      paper: theme.paper, surface: theme.surface, sunk: theme.sunk, ink: theme.ink, ink2: theme.ink2, line: theme.line,
      accent: theme.accent, "accent-ink": theme.accentInk, wash1: theme.wash[0], wash2: theme.wash[1], wash3: theme.wash[2], wash4: theme.wash[3],
    };
    for (const [k, v] of Object.entries(vars)) s.setProperty(`--${k}`, v);
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", theme.paper));
  }, [theme]);
  return theme;
}

function App() {
  const { state, isOwner } = useProof();
  const theme = useTheme();
  const path = usePathname();
  const wide = useWide();
  const { editing, viewing } = useUi();
  const [over, setOver] = useState(false);
  const wash = useMemo(() => [theme.paper, ...theme.wash] as [string, string, string, string, string], [theme]);
  const post = state.posts.find((p) => p.id === editing && p.source === "planned");
  const tab = path.startsWith("/people") ? "people" : path.startsWith("/feed") ? "feed" : "workshop";
  const open = isOwner ? state.suggestions.filter((s) => s.status === "open").length : 0;

  // Synced Instagram photos arrive unmeasured, so this device measures them in the background.
  const unmeasured = isOwner ? state.photos.find((p) => !p.stats)?.id : undefined;
  useEffect(() => {
    if (!unmeasured) return;
    let live = true;
    void import("@/lib/import-photo").then(async (m) => {
      const stats = await m.measureUrl(photoUrl(unmeasured));
      if (live) void act({ type: "setPhotoStats", photoId: unmeasured, stats }, { quiet: true });
    }).catch(() => {});
    return () => { live = false; };
  }, [unmeasured]);

  const stale = isOwner && state.instagram?.connected ? state.instagram.lastSyncAt ?? "never" : null;
  useEffect(() => { if (stale) syncIfStale(stale); }, [stale]);

  const drop = {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); },
    onDrop: (e: React.DragEvent) => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault(); setOver(false);
      void importPhotos([...e.dataTransfer.files], state.uploads);
    },
  };
  const left = tab === "people" && !(wide && post) ? <People /> : wide && post ? <EditorPane post={post} /> : <Workshop />;
  const viewed = state.posts.find((p) => p.id === viewing);

  return (
    <div {...drop} className="min-h-dvh lg:h-dvh lg:overflow-hidden">
      <Wash colors={wash} />
      {wide ? (
        <div className="relative z-1 mx-auto grid h-dvh max-w-[1360px] grid-cols-[minmax(0,1fr)_430px] gap-10 px-10">
          <main className="relative h-dvh min-w-0">
            <div className="-mx-8 h-full overflow-y-auto px-8 [scrollbar-width:none]">
              <Nav tab={tab === "feed" ? "workshop" : tab} open={open} wide />
              <div className="pb-28">{left}</div>
            </div>
          </main>
          <aside aria-label="Your profile" className="my-6 overflow-y-auto rounded-(--radius-sheet) shadow-[0_16px_48px_rgb(0_0_0/0.18)] [scrollbar-width:none]"><Replica /></aside>
        </div>
      ) : (
        <>
          <main className={cx("relative z-1", tab !== "feed" && "px-5 pt-[calc(var(--safe-t)+12px)] pb-[calc(var(--safe-b)+130px)]")}>
            {tab === "feed" ? <Replica /> : left}
          </main>
          <Nav tab={tab} open={open} />
          <EditorSheet post={post} />
        </>
      )}
      <PostViewer post={viewed} />
      <StoryPlayer />
      <FlightLayer />
      {isOwner && <LiveMatch />}
      {over && <div className="pointer-events-none fixed inset-4 z-40 grid place-items-center rounded-(--radius-sheet) border-2 border-dashed border-accent bg-paper/80 text-[1.6rem] font-medium tracking-[-0.03em]">Drop to add</div>}
    </div>
  );
}

function Nav({ tab, open, wide }: { tab: string; open: number; wide?: boolean }) {
  const { isOwner } = useProof();
  const tabs = [
    { id: "workshop", label: "Workshop" }, ...(wide ? [] : [{ id: "feed", label: "Feed" }]),
    { id: "people", label: isOwner ? "People" : "Ideas" },
  ];
  return (
    <nav aria-label="Main" className={wide ? "sticky top-0 z-10 flex pt-6 pb-4" : "fixed inset-x-0 bottom-0 z-10 flex justify-center px-5 pb-[calc(var(--safe-b)+14px)]"}>
      <div className="flex rounded-full bg-surface/85 p-1.5 shadow-[0_6px_28px_rgb(0_0_0/0.16)] backdrop-blur-xl">
        {tabs.map((t) => (
          <Link key={t.id} href={`/${t.id}`} aria-current={tab === t.id ? "page" : undefined}
            className={cx("relative flex min-h-11 items-center rounded-full px-5 text-[15px] font-medium transition-colors", tab === t.id ? "text-accent-ink" : "text-ink2")}>
            {tab === t.id && <motion.span layoutId={wide ? "tab-wide" : "tab"} transition={stiff} className="absolute inset-0 rounded-full bg-accent" />}
            <span className="relative">{t.label}</span>
            {t.id === "people" && open > 0 && <span className={cx("num relative ml-2 grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[12px] font-semibold", tab === t.id ? "bg-accent-ink text-accent" : "bg-accent text-accent-ink")}>{open}</span>}
          </Link>
        ))}
      </div>
    </nav>
  );
}
