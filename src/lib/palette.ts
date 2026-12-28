import type { PhotoStats } from "./actions";
import { chromaOf, contrast, distance, hexToLab, hueOf, lch, type Lab } from "./color";

export type Theme = {
  paper: string; surface: string; sunk: string; ink: string; ink2: string; line: string;
  accent: string; accentInk: string; wash: [string, string, string, string];
};
type Swatch = { lab: Lab; weight: number };

/** A calm, almost colourless set for an empty or black-and-white feed. */
const QUIET_HUE = 1.25;

/** Four colours that are both common in the photos and different from one another. */
function pickFour(swatches: Swatch[]): Swatch[] {
  const pool = [...swatches];
  const out: Swatch[] = [];
  while (out.length < 4 && pool.length) {
    let best = 0, score = -1;
    pool.forEach((s, i) => {
      const apart = out.length ? Math.min(...out.map((o) => distance(o.lab, s.lab))) : 0.3;
      const v = Math.sqrt(s.weight) * (0.05 + apart) * (0.4 + chromaOf(s.lab) * 6);
      if (v > score) { score = v; best = i; }
    });
    out.push(pool.splice(best, 1)[0]);
  }
  while (out.length && out.length < 4) out.push(out[out.length - 1]);
  return out;
}

/** Nudges lightness until the colour is readable on every background it can land on. */
function readable(C: number, h: number, on: string[], want: number, from: number, step: number) {
  let L = from;
  for (let i = 0; i < 80; i++) {
    const hex = lch(L, C, h);
    if (on.every((b) => contrast(hex, b) >= want)) return hex;
    L += step;
    if (L <= 0.02 || L >= 0.99) break;
  }
  return step < 0 ? "#111111" : "#ffffff";
}

export function makeTheme(stats: (PhotoStats | null)[], mode: "light" | "dark"): Theme {
  const swatches: Swatch[] = stats.flatMap((s, i) =>
    // The top row colours the room more than the third row does.
    (s?.palette ?? []).map((p) => ({ lab: hexToLab(p.hex), weight: p.weight * (i < 3 ? 1.5 : 1) })));
  const four = pickFour(swatches);
  const vivid = Math.max(0, ...four.map((s) => chromaOf(s.lab)));
  const colourful = vivid > 0.035;
  const lead = four.length
    ? four.reduce((a, b) => (chromaOf(b.lab) * Math.sqrt(b.weight) > chromaOf(a.lab) * Math.sqrt(a.weight) ? b : a))
    : null;
  const hue = lead && colourful ? hueOf(lead.lab) : QUIET_HUE;
  const dark = mode === "dark";

  const wash = [0, 1, 2, 3].map((i) => {
    const s = four[i];
    const h = s && colourful ? (chromaOf(s.lab) > 0.02 ? hueOf(s.lab) : hue) : QUIET_HUE;
    const c = s && colourful ? Math.min(chromaOf(s.lab) * 0.9, dark ? 0.075 : 0.085) : 0.006;
    const L = dark ? [0.36, 0.27, 0.31, 0.22][i] : [0.86, 0.92, 0.89, 0.95][i];
    return lch(L, c, h);
  }) as Theme["wash"];

  const tint = colourful ? 1 : 0.5;
  const paper = dark ? lch(0.165, 0.009 * tint, hue) : lch(0.972, 0.006 * tint, hue);
  const surface = dark ? lch(0.215, 0.011 * tint, hue) : lch(0.995, 0.002 * tint, hue);
  const sunk = dark ? lch(0.255, 0.012 * tint, hue) : lch(0.938, 0.009 * tint, hue);
  const grounds = [paper, surface, sunk, ...wash];
  const accentGrounds = [paper, surface, sunk];
  const accentC = colourful ? Math.min(0.17, Math.max(0.09, vivid)) : 0.004;
  const accent = dark
    ? readable(accentC, hue, accentGrounds, 4.5, colourful ? 0.74 : 0.93, 0.01)
    : readable(accentC, hue, accentGrounds, 4.5, colourful ? 0.58 : 0.25, -0.01);
  return {
    paper, surface, sunk, wash, accent,
    ink: dark ? readable(0.008, hue, grounds, 7, 0.94, 0.005) : readable(0.02, hue, grounds, 7, 0.24, -0.01),
    ink2: dark ? readable(0.012, hue, grounds, 4.5, 0.72, 0.01) : readable(0.022, hue, grounds, 4.5, 0.52, -0.01),
    line: dark ? lch(0.31, 0.012 * tint, hue) : lch(0.895, 0.01 * tint, hue),
    accentInk: contrast(accent, "#ffffff") >= 4.5 ? "#ffffff" : "#0d0d0d",
  };
}
