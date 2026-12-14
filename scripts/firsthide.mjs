#!/usr/bin/env node
// How soon does an ad go in automatic mode? Loads a page N times (fresh tab each time) with
// the extension at shipped defaults and reports the median time to the first hidden region,
// from navigation start and from the load event.
//
//   WINNOW_DIST=<build> node scripts/firsthide.mjs [--page search] [--runs 10]
//
// Pages are reviewer 3's adversarial pages (fixtures/thirdparty3/pages). Headless only.
import { startServer } from '../fixtures/thirdparty3/server.mjs';
import { configure, launchWithExtension } from '../tests/harness.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] ?? 'true']] : a), []));
const PAGE = args.page ?? 'search';
const RUNS = Number(args.runs ?? 10);
const HOST = { search: 'seekr.test', shop: 'fernbank.test', i18n: 'technikmarkt.test', rails: 'outdoorledger.test' }[PAGE] ?? 'site.test';

const INIT = `(() => {
  window.__fh = { hide: 0 };
  new MutationObserver((recs) => {
    if (window.__fh.hide) return;
    for (const r of recs) if (r.target.getAttribute && /^(hide|hold)$/.test(r.target.getAttribute('data-winnow') || '')) { window.__fh.hide = performance.now(); return; }
  }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-winnow'] });
})();`;

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : null;
};

const { server, port } = await startServer(0);
const app = await launchWithExtension({ headless: true, mapAll: true });
await configure(app.sw, {}); // shipped defaults: automatic mode, built-in model
await app.context.addInitScript(INIT);
const fromNav = [];
const fromLoad = [];
for (let i = 0; i < RUNS; i++) {
  const page = await app.context.newPage();
  await page.goto(`http://${HOST}:${port}/any/${PAGE}.html?run=${i}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__fh.hide > 0, null, { timeout: 10000 }).catch(() => {});
  const r = await page.evaluate(() => ({ hide: window.__fh.hide, load: performance.getEntriesByType('navigation')[0]?.loadEventStart ?? 0 }));
  if (r.hide) {
    fromNav.push(Math.round(r.hide));
    fromLoad.push(Math.round(r.hide - r.load));
  }
  await page.close();
}
console.log(`${PAGE}: ${fromNav.length}/${RUNS} loads hid something`);
console.log(`  first hide from navigation start: median ${median(fromNav)} ms  [${fromNav.join(', ')}]`);
console.log(`  first hide from the load event:   median ${median(fromLoad)} ms  [${fromLoad.join(', ')}]`);
await app.close();
server.close();
