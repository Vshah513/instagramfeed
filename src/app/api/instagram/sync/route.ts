import { fail, json, withActor } from "@/lib/http";
import { sync } from "@/lib/instagram";

export const maxDuration = 120;

export async function POST(req: Request) {
  return withActor(req, async (db, actor) => {
    if (actor.role !== "owner") return fail("Only the owner can do that.", 403);
    return json(await sync(db));
  });
}
