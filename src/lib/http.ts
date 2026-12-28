import { getDb, type DB } from "@/db";
import { Refused } from "./apply";
import { getActor, sameOrigin, type Actor } from "./auth";

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
export const fail = (message: string, status = 400) => json({ error: message }, status);

export const clientIp = (req: Request) =>
  req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-real-ip") ?? "local";

/** Runs a handler with a signed-in person, and turns refusals into readable messages. */
export async function withActor(
  req: Request, fn: (db: DB, actor: Actor) => Promise<Response>,
): Promise<Response> {
  if (req.method !== "GET" && !sameOrigin(req)) return fail("Blocked.", 403);
  try {
    const actor = await getActor();
    if (!actor) return fail("Please sign in again.", 401);
    return await fn(await getDb(), actor);
  } catch (e) {
    if (e instanceof Refused) return fail(e.message, e.status);
    console.error(e);
    return fail("Something went wrong on our side. Try again.", 500);
  }
}
