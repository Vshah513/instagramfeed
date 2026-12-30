import { eq } from "drizzle-orm";
import { z } from "zod";
import { photos } from "@/db/schema";
import { convert } from "@/lib/convert";
import { fail, withActor } from "@/lib/http";
import { deleteSource, fileSize, photoKey } from "@/lib/storage";

export const maxDuration = 300;
const body = z.object({ id: z.string().regex(/^[\w-]{6,64}$/) });

/** Makes a video any device can play out of one that this person's device couldn't use. */
export async function POST(req: Request) {
  return withActor(req, async (db) => {
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return fail("That wasn't understood.");
    const { id } = parsed.data;
    const [taken] = await db.select({ id: photos.id }).from(photos).where(eq(photos.id, id));
    if (taken) return fail("Already added.", 409);
    if ((await fileSize(photoKey(id, "source"))) === null) return fail("The upload didn't finish. Try that video again.");

    // iPhones hang up after a minute of silence, so blank lines go out until the answer is ready.
    const text = new TextEncoder();
    let beat: ReturnType<typeof setInterval>;
    const stream = new ReadableStream({
      async start(out) {
        const say = (s: string) => { try { out.enqueue(text.encode(s)); } catch { /* they left */ } };
        say("\n");
        beat = setInterval(() => say("\n"), 5000);
        const answer = await convert(id).catch((e) => {
          console.error("convert", id, e);
          return { error: "That video couldn't be converted." };
        });
        await deleteSource(id).catch((e) => console.error("source", id, e));
        clearInterval(beat);
        say(JSON.stringify(answer));
        try { out.close(); } catch { /* they left */ }
      },
    });
    return new Response(stream, { headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store", "X-Accel-Buffering": "no" } });
  });
}
