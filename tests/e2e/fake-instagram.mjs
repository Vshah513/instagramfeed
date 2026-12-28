// Loaded into the test server only. Answers for Instagram so no real account or network is involved.
import sharp from "sharp";
import { makePhoto } from "../photos.mjs";
const real = globalThis.fetch;
const day = 86_400_000;
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const img = (n) => `https://scontent.cdninstagram.com/p/${n}.jpg`;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (url.hostname === "graph.instagram.com") {
    if (url.searchParams.get("access_token") !== "good".padEnd(60, "x")) return json({ error: { code: 190, message: "bad token" } }, 400);
    if (url.pathname.endsWith("/me")) return json({ user_id: "17841400000000001", username: "sample.live", name: "Sample Live", followers_count: 1520, follows_count: 210, media_count: 5, profile_picture_url: img(7) });
    if (url.pathname.endsWith("/me/media")) {
      return json({ data: [0, 5, 6, 7, 4].map((n, i) => ({
        id: `900${n}`, media_type: n === 0 ? "CAROUSEL_ALBUM" : "IMAGE", media_url: img(n), permalink: `https://www.instagram.com/p/x${n}/`,
        timestamp: new Date(Date.now() - (i + 0.1) * day).toISOString(), caption: `Live ${n}`,
        ...(n === 0 ? { children: { data: [{ id: "1" }, { id: "2" }, { id: "3" }] } } : {}),
      })) });
    }
  }
  if (url.hostname === "scontent.cdninstagram.com") return new Response(await sharp(await makePhoto(Number(url.pathname.match(/(\d+)\.jpg/)[1]))).resize(1080).jpeg({ quality: 72 }).toBuffer(), { headers: { "content-type": "image/jpeg" } });
  return real(input, init);
};
