import { eq } from "drizzle-orm";
import { igConnection } from "@/db/schema";
import { Refused } from "@/lib/apply";
import { allowAttempt } from "@/lib/auth";
import { fail, json, withActor } from "@/lib/http";
import { InstagramError, connect } from "@/lib/instagram";

export async function POST(req: Request) {
  return withActor(req, async (db, actor) => {
    if (actor.role !== "owner") return fail("Only the owner can do that.", 403);
    if (!(await allowAttempt(db, "instagram:connect", 10, 15 * 60 * 1000))) return fail("Too many tries. Wait 15 minutes.", 429);
    const body = await req.json().catch(() => null);
    const token = typeof body?.token === "string" ? body.token.trim() : "";
    if (!/^[\w.\-|]{40,1000}$/.test(token)) return fail("That doesn't look like a whole key. Copy it again from Meta.");
    try { return json({ username: await connect(db, token) }); }
    catch (e) {
      if (!(e instanceof InstagramError)) throw e;
      throw new Refused(e.code === 190 ? "Instagram didn't accept that key. Generate a new one and paste it here." : e.message);
    }
  });
}
/** Forgets the key. Posts already brought in stay. */
export async function DELETE(req: Request) {
  return withActor(req, async (db, actor) => {
    if (actor.role !== "owner") return fail("Only the owner can do that.", 403);
    await db.delete(igConnection).where(eq(igConnection.id, 1));
    return json({ ok: true });
  });
}
