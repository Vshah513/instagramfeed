import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { Refused } from "@/lib/apply";
import { fail, json } from "@/lib/http";
import { renew } from "@/lib/instagram";
import { sha256 } from "@/lib/secrets";

/** Called weekly by Vercel, which sends CRON_SECRET along. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const same = (a: string, b: string) => timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
  if (!secret || secret.length < 16 || !same(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) return fail("Not allowed.", 401);
  try { return json({ result: await renew(await getDb()) }); }
  catch (e) { return fail(e instanceof Refused ? e.message : "Failed.", 502); }
}
