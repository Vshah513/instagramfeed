import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { Refused, assertRoom } from "@/lib/apply";
import type { DB } from "@/db";
import { allowAttempt, type Actor } from "@/lib/auth";
import { fail, json, withActor } from "@/lib/http";
import { KEY_PATTERN, MAX_FILE_BYTES, fileSize, usesBlob, writeFile } from "@/lib/storage";

/** Files count towards storage only once registered, so friends also get a limit on starting uploads. */
async function assertPace(db: DB, actor: Actor) {
  if (actor.role === "guest" && !(await allowAttempt(db, `upload:${actor.id}`, 300, 60 * 60 * 1000))) {
    throw new Refused("That's a lot of photos at once. Try again in an hour.", 429);
  }
}

/** Deployed: hands the browser a one-file permit so the photo goes straight to storage. */
export async function POST(req: Request) {
  return withActor(req, async (db, actor) => {
    if (!usesBlob()) return fail("Not available here.", 404);
    const result = await handleUpload({
      body: (await req.json()) as HandleUploadBody,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!KEY_PATTERN.test(pathname)) throw new Refused("Bad file name.");
        await assertPace(db, actor);
        await assertRoom(db, actor, 0);
        return {
          allowedContentTypes: ["image/jpeg"], maximumSizeInBytes: MAX_FILE_BYTES,
          addRandomSuffix: false, allowOverwrite: false, validUntil: Date.now() + 10 * 60 * 1000,
        };
      },
    });
    return json(result);
  });
}

/** Local development: the file is written into .data/ instead. */
export async function PUT(req: Request) {
  return withActor(req, async (db, actor) => {
    if (usesBlob() || process.env.VERCEL) return fail("Not available here.", 404);
    const key = new URL(req.url).searchParams.get("key") ?? "";
    if (!KEY_PATTERN.test(key)) return fail("Bad file name.");
    if ((await fileSize(key)) !== null) return fail("Already uploaded.", 409);
    const body = await req.arrayBuffer();
    if (body.byteLength > MAX_FILE_BYTES) return fail("That photo is too large.", 413);
    const head = new Uint8Array(body, 0, Math.min(3, body.byteLength));
    if (head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) return fail("That isn't a photo.");
    await assertPace(db, actor);
    await assertRoom(db, actor, body.byteLength);
    await writeFile(key, body);
    return json({ ok: true });
  });
}
