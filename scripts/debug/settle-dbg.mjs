// Does Winnow come to rest on a page? node scripts/debug/settle.mjs <build> <url> [seconds]
// Prints the state changes after load, which elements gain and lose its attributes, and script time.
import { launchWithExtension, tabIdFor } from '../../tests/harness.mjs';
const [dist, url, secs = '45'] = process.argv.slice(2);
const app = await launchWithExtension({ dist, realistic: true });
const page = await app.context.newPage();
await page.addInitScript(() => {
  if (window !== top) return;
  const c = (window.__flip = {}); window.__muts = 0;
  // Frames in which something hidden before is drawn again (its box has height, though hidden within the last 3 s).
  const seen = new Map(); window.__vis = { frames: 0, shown: 0, worst: 0 };
  const tick = () => { const now = performance.now(); let n = 0; for (const e of document.querySelectorAll('[data-winnow=hide]')) seen.set(e, now); if (now > 12000) { for (const [e, t] of seen) if (now - t < 3000 && !e.hasAttribute('data-winnow') && e.isConnected && e.getBoundingClientRect().height > 20) n++; __vis.frames++; if (n) __vis.shown++; __vis.worst = Math.max(__vis.worst, n); } requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  const name = (e) => `${e.tagName}#${e.id}.${String(e.className).slice(0, 50)}`;
  new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'attributes') { const k = `${Math.floor(performance.now() / 10000)}0s ${m.attributeName}=${m.target.getAttribute(m.attributeName)} ${name(m.target)}`; c[k] = (c[k] || 0) + 1; } else window.__muts += 1; } }).observe(document, { subtree: true, attributes: true, childList: true, attributeFilter: ['data-winnow', 'data-winnow-group'] });
});
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch((e) => console.log('goto', e.message.slice(0, 80)));
await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
const t0 = Date.now(); let tab = await tabIdFor(app.sw, page.url());
for (let y = 0; y < 12000; y += 700) { await page.evaluate((y) => scrollTo(0, y), y).catch(() => {}); await page.waitForTimeout(220); }
await page.evaluate(() => scrollTo(0, 0)).catch(() => {});
let last = '', n = 0; const log = [];
while (Date.now() - t0 < +secs * 1000) {
  const s = await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }).catch(() => null), tab);
  const g = JSON.stringify(s); if (g !== last) { n++; log.push(`${((Date.now() - t0) / 1000).toFixed(1)} ${s?.phase} h${s?.hidden} j${s?.judged} c${s?.candidates} u${s?.unsure} e${s?.empty}`); last = g; }
  await new Promise((r) => setTimeout(r, 200));
}
console.log(dist, url.slice(0, 90)); console.log('state changes', n); console.log(log.slice(0, 2).join('\n')); console.log('...\n' + log.slice(-3).join('\n'));
console.log("DBG", (await page.evaluate(() => document.documentElement.getAttribute("data-dbg")) || "").slice(-5000)); const r = await page.evaluate(() => ({ f: window.__flip, m: window.__muts, v: window.__vis }));
console.log('page DOM changes', r.m, 'frames after 12 s', r.v.frames, 'with a released advert drawn', r.v.shown, 'most at once', r.v.worst); console.log(Object.entries(r.f).sort((a, b) => b[1] - a[1]).filter(([k, v]) => v > 1 || /^[2-9]0s/.test(k)).slice(0, 4).map(([k, v]) => v + ' ' + k).join('\n'));
await Promise.race([app.context.close(), new Promise((r) => setTimeout(r, 10000))]); process.exit(0);
