import { eq, sql } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getDb, type DB } from "@/db";
import { attempts, people } from "@/db/schema";
import { authSecret, passphraseHash, sha256 } from "./secrets";

export type Actor = { role: "owner" } | { role: "guest"; id: string; name: string };
export const actorId = (a: Actor) => (a.role === "owner" ? "owner" : a.id);

const COOKIE = "proof_session";
/** A friend's own invite, kept only so their home-screen app can start from it. */
const INVITE = "proof_invite";
const YEAR = 60 * 60 * 24 * 365;

/** Changing the passphrase signs every owner device out. */
const ownerVersion = () => sha256(passphraseHash()).slice(0, 16);

async function setSession(claims: Record<string, string>) {
  const jwt = await new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("365d").sign(authSecret());
  (await cookies()).set(COOKIE, jwt, cookie());
}
const cookie = () => ({
  httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production" && !!process.env.VERCEL,
  path: "/", maxAge: YEAR,
});
export async function signInOwner() {
  await setSession({ role: "owner", v: ownerVersion() });
  (await cookies()).delete(INVITE);
}
export async function signInGuest(personId: string, token: string) {
  await setSession({ role: "guest", pid: personId, v: sha256(token).slice(0, 16) });
  (await cookies()).set(INVITE, token, cookie());
}
export async function signOut() {
  const jar = await cookies();
  jar.delete(COOKIE); jar.delete(INVITE);
}
export async function inviteToken(): Promise<string | null> {
  const t = (await cookies()).get(INVITE)?.value;
  return t && /^[\w-]{16,64}$/.test(t) ? t : null;
}

/** Reads the session and, for friends, confirms their link still works right now. */
export async function getActor(): Promise<Actor | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return null;
  let claims: Record<string, unknown>;
  try {
    claims = (await jwtVerify(raw, authSecret(), { algorithms: ["HS256"] })).payload;
  } catch {
    return null;
  }
  if (claims.role === "owner") return claims.v === ownerVersion() ? { role: "owner" } : null;
  if (claims.role !== "guest" || typeof claims.pid !== "string") return null;
  const db = await getDb();
  const [p] = await db.select().from(people).where(eq(people.id, claims.pid));
  if (!p || p.revokedAt || claims.v !== p.tokenHash.slice(0, 16)) return null;
  return { role: "guest", id: p.id, name: p.name };
}

/** Cookies are SameSite=Lax; this also rejects any cross-site write outright. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") !== "cross-site";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try { return new URL(origin).host === host; } catch { return false; }
}

/** Fixed-window limiter in one atomic statement, so parallel guesses can't slip past it. */
export async function allowAttempt(db: DB, key: string, max: number, windowMs: number, now = Date.now()) {
  const fresh = sql`${attempts.windowStart} < ${now - windowMs}`;
  const [row] = await db.insert(attempts).values({ key, count: 1, windowStart: now })
    .onConflictDoUpdate({
      target: attempts.key,
      set: {
        count: sql`case when ${fresh} then 1 else ${attempts.count} + 1 end`,
        windowStart: sql`case when ${fresh} then ${now} else ${attempts.windowStart} end`,
      },
    }).returning();
  return row.count <= max;
}
export const clearAttempts = (db: DB, key: string) => db.delete(attempts).where(eq(attempts.key, key));
