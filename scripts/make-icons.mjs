// Draws the app icon: a grid with one photo lifted out of it. Run: node scripts/make-icons.mjs
import { chromium } from "@playwright/test";

const cells = [];
for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
  if (x === 1 && y === 1) continue;
  cells.push(`<rect x="${112 + x * 100}" y="${86 + y * 118}" width="88" height="106" rx="12" fill="#f7f6f3" opacity="${[0.3, 0.42, 0.3, 0.42, 0, 0.42, 0.3, 0.42, 0.3][y * 3 + x]}"/>`);
}
const art = (k) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c98a62"/><stop offset=".55" stop-color="#8d5a63"/><stop offset="1" stop-color="#3d4a66"/></linearGradient></defs>
<rect width="512" height="512" fill="url(#g)"/><g transform="translate(256 256) scale(${k}) translate(-256 -257)">${cells.join("")}
<rect x="196" y="184" width="124" height="150" rx="16" fill="#fff" transform="rotate(-7 256 257)"/></g></svg>`;
const b = await chromium.launch();
for (const [name, size, k] of [["icon-192", 192, 1.12], ["icon-512", 512, 1.12], ["icon-maskable", 512, 0.88], ["../src/app/apple-icon", 180, 1.08], ["../src/app/icon", 64, 1.2]]) {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  await p.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${art(k)}`);
  await p.screenshot({ path: `public/${name}.png` });
}
await b.close();
