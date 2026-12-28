import sharp from "sharp";
const LOOKS = [["#e9b08a", "#7a3b2a"], ["#2f6db5", "#dfe9f5"], ["#3e7c4f", "#e8e0a8"], ["#222831", "#c9d1d9"], ["#c2455e", "#f7d9c4"], ["#5a4a8c", "#cdbff0"], ["#1f7a7a", "#f4e3c1"], ["#b98b2f", "#33261a"]];
/** A distinct, textured picture for each number, so no real photos are needed. */
export function makePhoto(i, width = 1600, height = 2000) {
  const [a, b] = LOOKS[i % LOOKS.length];
  let seed = i * 7919 + 17;
  const r = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const shapes = Array.from({ length: 26 }, () => `<circle cx="${r() * width}" cy="${r() * height}" r="${40 + r() * 260}" fill="${r() > 0.5 ? a : b}" opacity="${0.25 + r() * 0.6}"/>`).join("");
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>${shapes}</svg>`)).jpeg({ quality: 90 }).toBuffer();
}
