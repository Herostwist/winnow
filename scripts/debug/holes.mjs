// Where a hidden advert leaves a wrapper that still takes space: which check stops the climb.
//   node scripts/debug/holes.mjs <build> <url>...        (headless, Automatic mode)
import path from 'node:path';
import { configure, launchWithExtension, scrollThrough, tabIdFor, waitForQuiet } from '../../tests/harness.mjs';
const [dist, ...urls] = process.argv.slice(2);
const app = await launchWithExtension({ headless: true, realistic: true, dist: path.resolve(dist) });
await configure(app.sw, { debug: true });
for (const url of urls) {
  const page = await app.context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(3000);
    for (const f of page.frames()) for (const n of [/accept|agree|akzept|zustimm|einverst|aceptar|accepter|accetta|zaakcept|godk/i]) { const b = f.getByRole('button', { name: n }).first(); if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(1500); } }
    for (let i = 0; i < 16; i++) { await page.mouse.wheel(0, 700); await page.waitForTimeout(350); }
    await waitForQuiet(app.sw, await tabIdFor(app.sw, page.url()).catch(() => 0), { quietMs: 1500, timeoutMs: 15000 }).catch(() => {});
    const out = await page.evaluate(() => {
      const t = (e) => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).trim().split(/\s+/).slice(0, 3).join('.')}`;
      const rows = [];
      for (const h of document.querySelectorAll('[data-winnow="hide"]')) {
        if (h.closest('[data-winnow-group]')) continue;
        const chain = [];
        for (let a = h.parentElement, i = 0; a && i < 5 && a !== document.body; a = a.parentElement, i++) {
          const b = a.getBoundingClientRect(); const p = a.parentElement; const ps = p && getComputedStyle(p);
          const text = (a.innerText ?? '').replace(/\s+/g, ' ').trim();
          if (text.length > 200) break;
          chain.push(`${t(a)} ${Math.round(b.width)}x${Math.round(b.height)} text=${JSON.stringify(text.slice(0, 60))} parent=${ps?.display}/${ps?.flexDirection} kids=${a.childElementCount} tag=${a.matches('main,article,header,footer,nav,body > *') ? 'PAGE' : ''}`);
        }
        if (chain.length && !/x0 /.test(chain[0])) rows.push(`${t(h)} [${h.getAttribute('data-winnow-verdict') ?? ''}]\n      ` + chain.join('\n      '));
      }
      return rows;
    });
    console.log(`## ${url}\n   ` + out.join('\n   '));
  } catch (e) { console.log('## ' + url, e.message.split('\n')[0]); }
  await page.close();
}
await app.close();
