import type { PhotoStats } from "./actions";
import { chromaOf, distance, labToHex, rgbToLab, type Lab } from "./color";

export type Pixels = { data: Uint8ClampedArray; width: number; height: number };

/** Measures a small copy of a photo. Pure arithmetic, so it runs on the device and in tests alike. */
export function analyze({ data, width: w, height: h }: Pixels): PhotoStats {
  const n = w * h;
  const labs: Lab[] = new Array(n);
  const lum = new Float32Array(n);
  const mean: Lab = [0, 0, 0];
  let chroma = 0;
  for (let i = 0; i < n; i++) {
    const lab = rgbToLab(data[i * 4] / 255, data[i * 4 + 1] / 255, data[i * 4 + 2] / 255);
    labs[i] = lab; lum[i] = lab[0]; chroma += chromaOf(lab);
    for (let k = 0; k < 3; k++) mean[k] += lab[k] / n;
  }
  let variance = 0;
  for (let i = 0; i < n; i++) variance += (lum[i] - mean[0]) ** 2;

  // Edge energy: how crisp the photo is, and where the eye goes.
  let lap = 0, lapSq = 0, inner = 0, ex = 0, ey = 0, etot = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const v = 4 * lum[i] - lum[i - 1] - lum[i + 1] - lum[i - w] - lum[i + w];
    lap += v; lapSq += v * v; inner++;
    const centre = 1 - 0.55 * Math.hypot(x / w - 0.5, y / h - 0.5);
    const e = (Math.abs(lum[i + 1] - lum[i - 1]) + Math.abs(lum[i + w] - lum[i - w])) ** 2 * centre;
    ex += e * (x / w); ey += e * (y / h); etot += e;
  }
  const round = (x: number) => Math.round(x * 1e4) / 1e4;
  return {
    palette: palette(labs),
    lab: mean.map(round) as Lab,
    contrast: round(Math.sqrt(variance / n)),
    chroma: round(chroma / n),
    sharpness: round(inner ? (lapSq / inner - (lap / inner) ** 2) * 1000 : 0),
    hash: differenceHash(lum, w, h),
    interest: etot > 1e-6 ? [round(ex / etot), round(ey / etot)] : [0.5, 0.5],
  };
}

/** Crispness. Only meaningful at a fixed size: smaller copies hide blur. Calibrated at 640px on the long side. */
export function sharpnessOf({ data, width: w, height: h }: Pixels): number {
  const at = (i: number) => rgbToLab(data[i * 4] / 255, data[i * 4 + 1] / 255, data[i * 4 + 2] / 255)[0];
  const lum = new Float32Array(w * h);
  for (let i = 0; i < lum.length; i++) lum[i] = at(i);
  let sum = 0, sq = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const v = 4 * lum[i] - lum[i - 1] - lum[i + 1] - lum[i - w] - lum[i + w];
    sum += v; sq += v * v; n++;
  }
  return n ? Math.round((sq / n - (sum / n) ** 2) * 1e7) / 1e4 : 0;
}

/** k-means with farthest-point seeding, so the same photo always gives the same palette. */
function palette(all: Lab[], k = 5): PhotoStats["palette"] {
  const step = Math.max(1, Math.floor(all.length / 2500));
  const pts = all.filter((_, i) => i % step === 0);
  const seeds: Lab[] = [pts[0]];
  while (seeds.length < k) {
    let far = pts[0], d = -1;
    for (const p of pts) {
      const near = Math.min(...seeds.map((s) => distance(s, p)));
      if (near > d) { d = near; far = p; }
    }
    if (d < 0.03) break;
    seeds.push(far);
  }
  let centres = seeds, counts: number[] = [];
  for (let round = 0; round < 8; round++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (const p of pts) {
      let best = 0, d = Infinity;
      centres.forEach((c, i) => { const x = distance(c, p); if (x < d) { d = x; best = i; } });
      const s = sums[best]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    centres = sums.map((s, i) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : centres[i]));
    counts = sums.map((s) => s[3]);
  }
  return centres.map((c, i) => ({ hex: labToHex(c), weight: Math.round((counts[i] / pts.length) * 1000) / 1000 }))
    .filter((c) => c.weight > 0.01).sort((a, b) => b.weight - a.weight);
}

function differenceHash(lum: Float32Array, w: number, h: number): string {
  const cell = (cx: number, cy: number) => {
    let s = 0, c = 0;
    for (let y = Math.floor((cy * h) / 8); y < Math.max(Math.floor(((cy + 1) * h) / 8), Math.floor((cy * h) / 8) + 1); y++)
      for (let x = Math.floor((cx * w) / 9); x < Math.max(Math.floor(((cx + 1) * w) / 9), Math.floor((cx * w) / 9) + 1); x++) {
        s += lum[Math.min(h - 1, y) * w + Math.min(w - 1, x)]; c++;
      }
    return s / c;
  };
  let out = "";
  for (let y = 0; y < 8; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) byte = (byte << 1) | (cell(x, y) > cell(x + 1, y) + 1e-4 ? 1 : 0);
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}
