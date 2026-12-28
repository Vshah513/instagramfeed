import { getDb } from "@/db";
import { allowAttempt, clearAttempts, sameOrigin, signInOwner, signOut } from "@/lib/auth";
import { clientIp, fail, json } from "@/lib/http";
import { checkPassphrase } from "@/lib/secrets";

const WINDOW = 15 * 60 * 1000;

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Blocked.", 403);
  const body = await req.json().catch(() => null);
  const pass = typeof body?.passphrase === "string" ? body.passphrase.slice(0, 200) : "";
  const db = await getDb();
  const key = `login:${clientIp(req)}`;
  // Per address, plus a wide ceiling overall so many addresses can't share the guessing.
  const ok = (await allowAttempt(db, key, 8, WINDOW)) && (await allowAttempt(db, "login:all", 200, WINDOW));
  if (!ok) return fail("Too many tries. Wait 15 minutes.", 429);
  if (!checkPassphrase(pass)) return fail("That's not it.", 401);
  await clearAttempts(db, key);
  await signInOwner();
  return json({ ok: true });
}

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return fail("Blocked.", 403);
  await signOut();
  return json({ ok: true });
}
