// For each short label on a page: its markup chain and what Winnow decided about the parts around it.
//   node scripts/debug/labels.mjs <build> <regex> <url>...
import path from 'node:path';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../../tests/harness.mjs';
const [dist, re, ...urls] = process.argv.slice(2);
const app = await launchWithExtension({ headless: true, realistic: true, dist: path.resolve(dist) });
await configure(app.sw, { debug: true });
for (const url of urls) {
  const page = await app.context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(3000);
    for (const f of page.frames()) { const b = f.getByRole('button', { name: /accept|agree|akzept|zustimm|aceptar|accepter|accetta|continue/i }).first(); if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(1200); } }
    for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 700); await page.waitForTimeout(400); }
    const tab = await tabIdFor(app.sw, page.url()).catch(() => 0);
    await waitForQuiet(app.sw, tab, { quietMs: 1500, timeoutMs: 15000 }).catch(() => {});
    await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }).catch(() => null), tab);
    const out = await page.evaluate((re) => {
      const R = new RegExp(`^(${re})$`, 'i'); const rows = [];
      for (const e of document.querySelectorAll('body *')) {
        if (e.childElementCount || !R.test((e.textContent ?? '').trim())) continue;
        const b = e.getBoundingClientRect();
        let s = `${JSON.stringify(e.textContent.trim())} ${Math.round(b.width)}x${Math.round(b.height)}`;
        for (let a = e, i = 0; a && i < 9 && a !== document.body; a = a.parentElement, i++) { const r = a.getBoundingClientRect(); s += `\n      ${a.tagName.toLowerCase()}.${String(a.className?.baseVal ?? a.className).trim().split(/\s+/).slice(0, 2).join('.').slice(0, 50)} ${Math.round(r.width)}x${Math.round(r.height)} kids=${a.childElementCount} sib=${a.parentElement?.childElementCount}${a.hasAttribute('data-winnow') ? ' W=' + a.getAttribute('data-winnow') : ''}${a.hasAttribute('data-winnow-why') ? ' why=' + a.getAttribute('data-winnow-why') : ''}${a.hasAttribute('data-winnow-cand') ? ' cand=' + a.getAttribute('data-winnow-cand') + ' ' + (a.getAttribute('data-winnow-verdict') ?? '') : ''}`; }
        rows.push(s);
      }
      return { n: rows.length, rows: [...new Set(rows)].slice(0, 6), cands: document.querySelectorAll('[data-winnow-cand]').length };
    }, re);
    console.log(`## ${url} labels=${out.n} candidates=${out.cands}\n   ${out.rows.join('\n   ')}`);
  } catch (e) { console.log('## ' + url, e.message.split('\n')[0]); }
  await page.close();
}
await app.close();
