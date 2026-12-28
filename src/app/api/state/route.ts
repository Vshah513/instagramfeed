import { json, withActor } from "@/lib/http";
import { readState, touch } from "@/lib/state";

export async function GET(req: Request) {
  return withActor(req, async (db, actor) => {
    if (new URL(req.url).searchParams.has("open")) await touch(db, actor);
    return json(await readState(db, actor));
  });
}
