import { Shell } from "@/components/shell";

/** The shell draws every tab itself, so a photo can travel between them without a page change. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <><Shell />{children}</>;
}
