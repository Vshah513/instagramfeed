import sharp from "sharp";
import { makePhoto } from "./photos.mjs";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/**
 * Draws what a phone screenshot of a profile looks like: status bar, header, then three columns of posts.
 * @param {{ posts: number[], dark?: boolean, width?: number, height?: number, shape?: number, gap?: number, header?: number, scroll?: number, nav?: number, jpeg?: number,
 *   highlights?: { title: string, photo?: number, color?: string }[], slide?: number, extras?: boolean, floating?: boolean, own?: boolean, pins?: boolean }} options
 * `posts` are photo numbers in order. `scroll` is how far down the page the screenshot starts.
 * `highlights` are drawn as in the app, `slide` pixels along. `extras` adds the panels that crowd a real header.
 * `floating` lays a see-through bar over the grid instead of a solid one. `own` starts highlights with the New button.
 */
export async function makeShot({ posts, dark = false, width = 1179, height = 2556, shape = 4 / 3, gap = 3, header = 1250, scroll = 0, nav = 0, jpeg = 0,
  highlights, slide = 0, extras = false, floating = false, own = false, pins = false }) {
  const page = dark ? "#0c1014" : "#ffffff", ink = dark ? "#f5f5f5" : "#0c1014", fill = dark ? "#25282d" : "#efefef", dim = dark ? "#363b40" : "#dbdbdb";
  const w = Math.floor((width - gap * 2) / 3), h = Math.round(w * shape);
  const xs = [0, w + gap, width - w];
  const u = width / 393; // one point
  const text = (x, y, tw, th = 34) => `<rect x="${x}" y="${y}" width="${tw}" height="${th}" fill="${ink}"/>`;
  const layers = [];
  let head;
  if (!highlights && !extras) {
    head = `<circle cx="177" cy="297" r="129" fill="#c98a5f"/>
    ${text(390, 215, 150)}${text(390, 290, 60)}${text(640, 290, 140)}${text(885, 290, 90)}${text(48, 475, 545)}${text(48, 530, 220)}
    <rect x="48" y="660" width="534" height="96" rx="20" fill="${fill}"/><rect x="600" y="660" width="531" height="96" rx="20" fill="${fill}"/>
    <circle cx="147" cy="915" r="90" fill="#c98a5f"/><circle cx="393" cy="915" r="90" fill="#41644a"/>${text(172, 1168, 52, 52)}${text(566, 1168, 52, 52)}${text(960, 1168, 52, 52)}`;
  } else {
    const say = (s, x, y, size, o = "") => `<text x="${x * u}" y="${y * u}" font-family="Helvetica, Arial, sans-serif" font-size="${size * u}" fill="${ink}" ${o}>${esc(s)}</text>`;
    const box = (x, y, bw, bh, r, f = fill) => `<rect x="${x * u}" y="${y * u}" width="${bw * u}" height="${bh * u}" rx="${r * u}" fill="${f}"/>`;
    const round = async (n, d) => sharp(await makePhoto(n, 300, 300)).resize(d, d)
      .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}"/></svg>`), blend: "dest-in" }]).png().toBuffer();
    head = say("9:41", 32, 34, 17, 'font-weight="600"') + say("viraj.film", 150, 82, 20, 'font-weight="700"');
    layers.push({ input: await round(90, Math.round(86 * u)), left: Math.round(16 * u), top: Math.round(104 * u) });
    head += say("Viraj", 122, 124, 14) + say("48", 122, 152, 17, 'font-weight="600"') + say("posts", 122, 170, 13) + say("1,204", 210, 152, 17, 'font-weight="600"') + say("followers", 210, 170, 13) + say("830", 304, 152, 17, 'font-weight="600"') + say("following", 304, 170, 13);
    let y = 214;
    for (const line of ["Slow pictures of loud places", "Boston and Nairobi", "35mm, mostly"]) { head += say(line, 16, y, 14); y += 18; }
    y += 4;
    if (extras) { head += box(16, y, 361, 56, 10) + say("Professional dashboard", 28, y + 24, 14, 'font-weight="600"') + say("1.2K views in the last 30 days", 28, y + 43, 12); y += 64; }
    head += box(16, y, 177, 34, 9) + say("Edit profile", 66, y + 22, 14, 'font-weight="600"') + box(199, y, 178, 34, 9) + say("Share profile", 246, y + 22, 14, 'font-weight="600"');
    y += 50;
    if (extras) {
      // Cards of suggested people, three across: the part of a header most like a grid.
      for (let i = 0; i < 3; i++) {
        const x = 16 + i * 124;
        head += box(x, y, 118, 160, 10);
        layers.push({ input: await round(80 + i, Math.round(80 * u)), left: Math.round((x + 19) * u), top: Math.round((y + 12) * u) });
        head += box(x + 10, y + 120, 98, 28, 7, "#0095f6");
      }
      y += 174;
    }
    if (highlights?.length || own) {
      const all = own ? [{ title: "New", plus: true }, ...highlights] : highlights;
      for (const [i, t] of all.entries()) {
        const cx = 16 + 34 + i * 84 - slide / u, cy = y + 34;
        if (cx < -40 || cx > 433) continue;
        head += `<circle cx="${cx * u}" cy="${cy * u}" r="${33.5 * u}" fill="none" stroke="${dim}" stroke-width="${u}"/>`;
        if (t.plus) head += box(cx - 9, cy - 0.8, 18, 1.6, 0, ink) + box(cx - 0.8, cy - 9, 1.6, 18, 0, ink);
        else if (t.color) head += `<circle cx="${cx * u}" cy="${cy * u}" r="${30 * u}" fill="${t.color}"/>`;
        else {
          const d = Math.round(60 * u), left = Math.round((cx - 30) * u), top = Math.round((cy - 30) * u);
          const pic = await round(t.photo, d), from = Math.max(0, -left), to = Math.min(d, width - left);
          if (to > from) layers.push({ input: await sharp(pic).extract({ left: from, top: 0, width: to - from, height: d }).toBuffer(), left: left + from, top });
        }
        head += say(t.title, cx, y + 86, 12, 'text-anchor="middle"');
      }
      y += 102;
    }
    // The row of tabs, with the current one underlined.
    head += box(48, y + 12, 22, 22, 3, ink) + box(180, y + 12, 22, 22, 3, dim) + box(312, y + 12, 22, 22, 3, dim) + box(24, y + 43, 72, 1.5, 0, ink);
    header = Math.round((y + 46) * u);
  }
  const long = header + Math.ceil(posts.length / 3) * (h + gap) + height;
  const tiles = await Promise.all(posts.map(async (n, i) => ({
    input: await sharp(await makePhoto(n, 600, Math.round(600 * shape))).resize(w, h, { fit: "fill" }).toBuffer(),
    left: xs[i % 3], top: header + Math.floor(i / 3) * (h + gap),
  })));
  const marks = !pins ? [] : tiles.slice(0, 3).map((t) => ({
    input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><circle cx="30" cy="30" r="18" fill="#fff"/></svg>`), left: t.left + w - 70, top: t.top + 12 }));
  const full = await sharp({ create: { width, height: long, channels: 3, background: page } })
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${header}">${head}</svg>`), left: 0, top: 0 }, ...layers, ...tiles, ...marks]).png().toBuffer();
  const bars = [];
  // Instagram's own bars stay put while the page scrolls under them.
  if (scroll) bars.push({ input: { create: { width, height: 280, channels: 3, background: page } }, left: 0, top: 0 });
  if (nav) bars.push({ input: { create: { width, height: nav, channels: 3, background: page } }, left: 0, top: height - nav });
  const seen = await sharp(full).extract({ left: 0, top: scroll, width, height }).composite(bars).png().toBuffer();
  const over = [];
  if (floating) {
    // A glass bar: whatever is behind it shows through, blurred.
    const bw = Math.round(351 * u), bh = Math.round(62 * u), left = Math.round(21 * u), top = height - Math.round(84 * u);
    const tint = `<svg xmlns="http://www.w3.org/2000/svg" width="${bw}" height="${bh}"><rect width="${bw}" height="${bh}" fill="${dark ? "#1c1f23" : "#fafafa"}" opacity="0.6"/>${[39, 107, 175, 243, 311].map((x) => `<rect x="${(x - 12) * u}" y="${19 * u}" width="${24 * u}" height="${24 * u}" rx="6" fill="${ink}"/>`).join("")}</svg>`;
    const mask = `<svg xmlns="http://www.w3.org/2000/svg" width="${bw}" height="${bh}"><rect width="${bw}" height="${bh}" rx="${bh / 2}"/></svg>`;
    const glass = await sharp(await sharp(seen).extract({ left, top, width: bw, height: bh }).blur(9 * u).png().toBuffer()).ensureAlpha()
      .composite([{ input: Buffer.from(tint) }, { input: Buffer.from(mask), blend: "dest-in" }]).png().toBuffer();
    over.push({ input: glass, left, top });
  }
  const out = sharp(await sharp(seen).composite(over).png().toBuffer());
  return jpeg ? out.jpeg({ quality: jpeg }).toBuffer() : out.png().toBuffer();
}
