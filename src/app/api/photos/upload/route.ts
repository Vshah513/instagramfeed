import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { Refused, assertRoom } from "@/lib/apply";
import type { DB } from "@/db";
import { allowAttempt, type Actor } from "@/lib/auth";
import { fail, json, withActor } from "@/lib/http";
import { MAX_VIDEO_BYTES } from "@/lib/media";
import { KEY_PATTERN, MAX_FILE_BYTES, fileSize, isVideoKey, usesBlob, writeFile } from "@/lib/storage";

/** Files count towards storage only once registered, so friends also get a limit on starting uploads. */
async function assertPace(db: DB, actor: Actor, video: boolean) {
  if (video && actor.role === "guest" && !(await allowAttempt(db, `video:${actor.id}`, 20, 60 * 60 * 1000))) {
    throw new Refused("That's a lot of videos at once. Try again in an hour.", 429);
  }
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
        const video = isVideoKey(pathname);
        await assertPace(db, actor, video);
        await assertRoom(db, actor, 0);
        return {
          allowedContentTypes: [video ? "video/mp4" : "image/jpeg"], maximumSizeInBytes: video ? MAX_VIDEO_BYTES : MAX_FILE_BYTES,
          // A long video on a slow connection needs a while.
          addRandomSuffix: false, allowOverwrite: false, validUntil: Date.now() + (video ? 60 : 10) * 60 * 1000,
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
    const video = isVideoKey(key);
    if (body.byteLength > (video ? MAX_VIDEO_BYTES : MAX_FILE_BYTES)) return fail(`That ${video ? "video" : "photo"} is too large.`, 413);
    const head = Buffer.from(body, 0, Math.min(8, body.byteLength)).toString("latin1");
    if (video ? head.slice(4) !== "ftyp" : !head.startsWith("\xff\xd8\xff")) return fail(`That isn't a ${video ? "video" : "photo"}.`);
    await assertPace(db, actor, video);
    await assertRoom(db, actor, body.byteLength);
    await writeFile(key, body);
    return json({ ok: true });
  });
}
