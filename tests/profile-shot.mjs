import sharp from "sharp";
import { makePhoto } from "./photos.mjs";

/**
 * Draws what a phone screenshot of a profile looks like: status bar, header, then three columns of posts.
 * @param {{ posts: number[], dark?: boolean, width?: number, height?: number, shape?: number, gap?: number, header?: number, scroll?: number, nav?: number, jpeg?: number }} options
 * `posts` are photo numbers in order. `scroll` is how far down the page the screenshot starts.
 */
export async function makeShot({ posts, dark = false, width = 1179, height = 2556, shape = 4 / 3, gap = 3, header = 1250, scroll = 0, nav = 0, jpeg = 0 }) {
  const page = dark ? "#0c1014" : "#ffffff", ink = dark ? "#f5f5f5" : "#0c1014";
  const w = Math.floor((width - gap * 2) / 3), h = Math.round(w * shape);
  const xs = [0, w + gap, width - w];
  const long = header + Math.ceil(posts.length / 3) * (h + gap) + height;
  const text = (x, y, tw, th = 34) => `<rect x="${x}" y="${y}" width="${tw}" height="${th}" fill="${ink}"/>`;
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${header}"><circle cx="177" cy="297" r="129" fill="#c98a5f"/>
    ${text(390, 215, 150)}${text(390, 290, 60)}${text(640, 290, 140)}${text(885, 290, 90)}${text(48, 475, 545)}${text(48, 530, 220)}
    <rect x="48" y="660" width="534" height="96" rx="20" fill="${dark ? "#25282d" : "#efefef"}"/><rect x="600" y="660" width="531" height="96" rx="20" fill="${dark ? "#25282d" : "#efefef"}"/>
    <circle cx="147" cy="915" r="90" fill="#c98a5f"/><circle cx="393" cy="915" r="90" fill="#41644a"/>${text(172, 1168, 52, 52)}${text(566, 1168, 52, 52)}${text(960, 1168, 52, 52)}</svg>`;
  const tiles = await Promise.all(posts.map(async (n, i) => ({
    input: await sharp(await makePhoto(n, 600, Math.round(600 * shape))).resize(w, h, { fit: "fill" }).toBuffer(),
    left: xs[i % 3], top: header + Math.floor(i / 3) * (h + gap),
  })));
  const full = await sharp({ create: { width, height: long, channels: 3, background: page } })
    .composite([{ input: Buffer.from(head), left: 0, top: 0 }, ...tiles]).png().toBuffer();
  const bars = [];
  // Instagram's own bars stay put while the page scrolls under them.
  if (scroll) bars.push({ input: { create: { width, height: 280, channels: 3, background: page } }, left: 0, top: 0 });
  if (nav) bars.push({ input: { create: { width, height: nav, channels: 3, background: page } }, left: 0, top: height - nav });
  const out = sharp(await sharp(full).extract({ left: 0, top: scroll, width, height }).composite(bars).png().toBuffer());
  return jpeg ? out.jpeg({ quality: jpeg }).toBuffer() : out.png().toBuffer();
}
