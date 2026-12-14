// Rasterise each SVG at 128 px and measure, from pixels: the margins of each colour piece,
// the cream and gold peaks (topmost y), the cream:gold area ratio, and the gap.
// Usage: node verify.mjs <round-dir>
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const require = createRequire(new URL('../../package.json', import.meta.url));
const { chromium } = require('playwright');

const dir = process.argv[2];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const file of readdirSync(dir).filter((x) => x.endsWith('.svg')).sort()) {
  const svg = readFileSync(join(dir, file), 'utf8');
  const res = await page.evaluate(async (svg) => {
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,' + btoa(svg);
    await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0, 128, 128);
    const d = x.getImageData(0, 0, 128, 128).data;
    const px = (i, j) => { const k = (j * 128 + i) * 4; return [d[k], d[k + 1], d[k + 2]]; };
    const tile = px(64, 2);
    // Classify each pixel by its nearest of the colours present in the fill attributes.
    const cols = [...svg.matchAll(/fill="(#[0-9a-f]{6})"/gi)].map((m) => m[1]);
    const hex = (h) => [1, 3, 5].map((o) => parseInt(h.slice(o, o + 2), 16));
    const [tileC, keptC, chaffC] = cols.map(hex);
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const box = () => ({ x0: 999, y0: 999, x1: -1, y1: -1, n: 0 });
    const k = box(), g = box();
    for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
      if (d[(j * 128 + i) * 4 + 3] < 250) continue;
      const p = px(i, j);
      const dk = dist(p, keptC), dg = dist(p, chaffC), dt = dist(p, tileC);
      const b = dk < 40 && dk < dg && dk < dt ? k : dg < 40 && dg < dk && dg < dt ? g : null;
      if (!b) continue;
      b.n++; b.x0 = Math.min(b.x0, i); b.y0 = Math.min(b.y0, j); b.x1 = Math.max(b.x1, i); b.y1 = Math.max(b.y1, j);
    }
    const all = { x0: Math.min(k.x0, g.x0), y0: Math.min(k.y0, g.y0), x1: Math.max(k.x1, g.x1), y1: Math.max(k.y1, g.y1) };
    return { kept: k, chaff: g, margins: { left: all.x0, right: 127 - all.x1, top: all.y0, bottom: 127 - all.y1 },
      goldLead: k.y0 - g.y0, ratio: +(k.n / g.n).toFixed(2) };
  }, svg);
  console.log(file.padEnd(16), 'margins L/R/T/B', Object.values(res.margins).join('/'),
    '| cream top', res.kept.y0, 'gold top', res.chaff.y0, 'lead', res.goldLead, '| ratio', res.ratio);
}
await browser.close();
