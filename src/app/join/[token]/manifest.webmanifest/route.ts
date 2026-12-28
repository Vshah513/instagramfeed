import { manifestFor } from "@/lib/manifest";

export async function GET(_req: Request, ctx: RouteContext<"/join/[token]/manifest.webmanifest">) {
  const { token } = await ctx.params;
  return Response.json(manifestFor(`/join/${encodeURIComponent(token)}`), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "private, no-store" },
  });
}
