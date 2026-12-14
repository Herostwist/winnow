// Why a box was hidden: node scripts/debug/why.mjs <dist> <url> <text inside the box>
import { configure, launchWithExtension } from '../../tests/harness.mjs';
const [dist, url, text] = process.argv.slice(2);
const app = await launchWithExtension({ headless: true, dist });
await configure(app.sw, { schema: 2, mode: 'auto', alwaysRun: [], neverRun: [], highlightOnly: false, debug: true, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
const p = await app.context.newPage();
await p.setViewportSize({ width: 1360, height: 900 });
await p.addInitScript((t) => {
  if (window !== window.top) return;
  const log = (window.__log = []);
  new MutationObserver((ms) => { for (const m of ms) { const e = m.target; if ((e.textContent || '').includes(t) && e.textContent.length < 3000) log.push(`${Math.round(performance.now())} ${e.tagName}.${String(e.className).slice(0, 40)} ${m.attributeName}=${(e.getAttribute(m.attributeName) || '').slice(0, 160)} frames=${e.querySelectorAll('iframe').length} h=${e.offsetHeight}`); } }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-winnow', 'data-winnow-why', 'data-winnow-cand', 'data-winnow-verdict', 'data-winnow-group'] });
}, text);
await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
for (let i = 0; i < 16; i++) { await p.mouse.wheel(0, 400); await p.waitForTimeout(600); }
console.log((await p.evaluate(() => window.__log)).join('\n').slice(0, 6000));
await Promise.race([app.close(), new Promise((r) => setTimeout(r, 8000))]);
process.exit(0);
