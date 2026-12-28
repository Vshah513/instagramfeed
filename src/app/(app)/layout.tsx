import type { Metadata } from "next";
import { Shell } from "@/components/shell";
import { inviteToken } from "@/lib/auth";

/** A friend's installed app must start from their invite: it may not share the browser's sign-in. */
export async function generateMetadata(): Promise<Metadata> {
  const token = await inviteToken();
  return token ? { manifest: `/join/${token}/manifest.webmanifest` } : {};
}

/** The shell draws every tab itself, so a photo can travel between them without a page change. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <><Shell />{children}</>;
}
