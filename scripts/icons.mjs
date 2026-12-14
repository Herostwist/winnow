// Rasterise the icon SVGs into the PNG sizes the manifest needs (normal + "off" variant).
// Uses Playwright's Chromium so there is no native image dependency.
// Generated PNGs are committed in assets/icons so `npm run build` works without a browser.
//
// Sources (see research/logo/ for how they were drawn):
//   assets/icon.svg        master, used for 32, 48 and 128
//   assets/icon-16.svg     tuned for 16 px (wider gap, bigger disc)
//   assets/icon-off.svg    "off" state master
//   assets/icon-off-16.svg "off" state at 16 px
// The 128 px PNG follows the Chrome Web Store guidance: 96x96 artwork with 16 px of
// transparent padding on each side. The other sizes are full-bleed.
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const assets = path.join(root, 'assets');
const outDir = path.join(assets, 'icons');
const SIZES = [16, 32, 48, 128];
const PADDED = { 128: 16 };
const VARIANTS = {
  '': { master: 'icon.svg', small: 'icon-16.svg' },
  '-off': { master: 'icon-off.svg', small: 'icon-off-16.svg' },
};
const sources = Object.values(VARIANTS).flatMap((v) => [v.master, v.small]).map((f) => path.join(assets, f));

export async function iconsStale() {
  try {
    const png = (await stat(path.join(outDir, 'icon-128.png'))).mtimeMs;
    for (const s of sources) if ((await stat(s)).mtimeMs > png) return true;
    return false;
  } catch {
    return true;
  }
}

export async function generateIcons() {
  const { chromium } = await import('@playwright/test');
  await mkdir(outDir, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const [suffix, files] of Object.entries(VARIANTS)) {
      for (const size of SIZES) {
        const svg = await readFile(path.join(assets, size === 16 ? files.small : files.master), 'utf8');
        const pad = PADDED[size] ?? 0;
        const inner = size - 2 * pad;
        await page.setViewportSize({ width: size, height: size });
        await page.setContent(
          `<html><body style="margin:0;background:transparent"><div style="padding:${pad}px;width:${inner}px;height:${inner}px">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" style="display:block" `)}</div></body></html>`,
        );
        const buf = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
        await writeFile(path.join(outDir, `icon${suffix}-${size}.png`), buf);
      }
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await generateIcons();
  console.log('icons written to assets/icons');
}
