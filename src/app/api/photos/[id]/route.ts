import { eq } from "drizzle-orm";
import { photos } from "@/db/schema";
import { fail, withActor } from "@/lib/http";
import { photoKey, readFile, readVideo } from "@/lib/storage";

export async function GET(req: Request, ctx: RouteContext<"/api/photos/[id]">) {
  const { id } = await ctx.params;
  return withActor(req, async (db, actor) => {
    const [p] = await db.select().from(photos).where(eq(photos.id, id));
    const visible = p && (actor.role === "owner" || p.approved || p.addedBy === actor.id);
    if (!visible) return fail("Not found.", 404);
    // Photos never change once stored, so the person's own browser may keep them. Shared caches may not.
    const keep = { "Cache-Control": "private, max-age=31536000, immutable", Vary: "Cookie" };
    const want = new URL(req.url).searchParams.get("size");
    if (want === "video") {
      const res = p.seconds === null ? null : await readVideo(id, req.headers.get("range"));
      if (!res) return fail("Not found.", 404);
      for (const [k, v] of Object.entries({ "Content-Type": "video/mp4", ...keep })) res.headers.set(k, v);
      return res;
    }
    const size = want === "full" ? "full" : "thumb";
    const stream = await readFile(photoKey(id, size));
    if (!stream) return fail("Not found.", 404);
    return new Response(stream, {
      headers: { "Content-Type": "image/jpeg", ...keep },
    });
  });
}
