// What a collapsed wrapper holds: node scripts/debug/groupcut.mjs <dist> <url>
import { configure, launchWithExtension } from '../../tests/harness.mjs';
const app = await launchWithExtension({ headless: true, dist: process.argv[2] });
await configure(app.sw, {});
const p = await app.context.newPage();
await p.setViewportSize({ width: 1360, height: 900 });
await p.goto(process.argv[3], { waitUntil: 'domcontentloaded', timeout: 45000 });
for (let i = 0; i < 14; i++) { await p.mouse.wheel(0, 500); await p.waitForTimeout(500); }
console.log(await p.evaluate(() => { const out = []; for (const g of document.querySelectorAll('[data-winnow-group]')) { g.removeAttribute('data-winnow-group'); const d = (e, n) => n > 6 || /^(SCRIPT|STYLE)$/.test(e.tagName) ? '' : `${' '.repeat(n)}${e.tagName}.${String(e.className).slice(0, 50)} ${e.getAttribute('data-winnow') ?? ''} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)} vis=${e.checkVisibility({ opacityProperty: true, visibilityProperty: true })} "${[...e.childNodes].filter((c) => c.nodeType === 3).map((c) => c.data.trim()).join('').slice(0, 40)}"\n` + [...e.children].map((c) => d(c, n + 1)).join(''); out.push(d(g, 0)); } return out.join('\n').slice(0, 4000); }));
await Promise.race([app.close(), new Promise((r) => setTimeout(r, 8000))]);
process.exit(0);
