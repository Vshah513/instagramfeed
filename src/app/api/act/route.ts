import { action } from "@/lib/actions";
import { perform } from "@/lib/apply";
import { fail, json, withActor } from "@/lib/http";
import { readState } from "@/lib/state";

export async function POST(req: Request) {
  return withActor(req, async (db, actor) => {
    const parsed = action.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return fail("That change wasn't understood.");
    const result = await perform(db, actor, parsed.data);
    return json({ ...result, state: await readState(db, actor) });
  });
}
