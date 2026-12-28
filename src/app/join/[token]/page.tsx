import type { Metadata } from "next";
import { Join } from "./join";

export async function generateMetadata({ params }: PageProps<"/join/[token]">): Promise<Metadata> {
  const { token } = await params;
  // A home-screen app can't always see the browser's sign-in, so its start link carries the invite.
  return { manifest: `/join/${encodeURIComponent(token)}/manifest.webmanifest`, robots: { index: false } };
}
export default async function Page({ params }: PageProps<"/join/[token]">) {
  return <Join token={(await params).token} />;
}
