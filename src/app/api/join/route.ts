import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { people, profile } from "@/db/schema";
import { allowAttempt, sameOrigin, signInGuest } from "@/lib/auth";
import { clientIp, fail, json } from "@/lib/http";
import { sha256 } from "@/lib/secrets";

/** Opening an invite. Without a name it only reports who invited you; with one it signs you in. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Blocked.", 403);
  const body = await req.json().catch(() => null);
  if (typeof body?.token !== "string") return fail("This link is incomplete.");
  const db = await getDb();
  if (!(await allowAttempt(db, `join:${clientIp(req)}`, 60, 15 * 60 * 1000))) return fail("Too many tries. Wait a bit.", 429);
  const tokenHash = sha256(body.token);
  const [p] = await db.select().from(people).where(and(eq(people.tokenHash, tokenHash), isNull(people.revokedAt)));
  if (!p) return fail("This link no longer works. Ask for a new one.", 404);

  const name = typeof body.name === "string" ? body.name.trim().slice(0, 40) : "";
  if (!p.joinedAt && !name) {
    const [owner] = await db.select().from(profile).where(eq(profile.id, 1));
    return json({ joined: false, suggestedName: p.name, from: owner?.name || owner?.username || null });
  }
  if (!p.joinedAt) {
    await db.update(people).set({ name, joinedAt: new Date() }).where(eq(people.id, p.id));
  }
  await signInGuest(p.id, body.token);
  return json({ joined: true });
}
