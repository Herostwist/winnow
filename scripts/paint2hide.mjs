#!/usr/bin/env node
// Round 7 (reviewer, M7): on real pages in Automatic mode with the site on "Always run on", how
// long after the first paint does Winnow hide its first advert? Times from navigation start:
// first contentful paint, first hide (a MutationObserver on data-winnow installed before page
// scripts). Fresh headless profile per run, no sign-in, nothing submitted.
//   node scripts/paint2hide.mjs --dist <build> [--runs 3] <url>...
import { configure, launchWithExtension } from '../tests/harness.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d);
const DIST = opt('dist');
const RUNS = Number(opt('runs', 3));
const URLS = argv.filter((a) => /^https?:/.test(a));
const INIT = `(() => {
  window.__fh = { hide: 0, fcp: 0 };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint' && !window.__fh.fcp) window.__fh.fcp = e.startTime; }).observe({ type: 'paint', buffered: true });
  new MutationObserver((recs) => {
    if (window.__fh.hide) return;
    for (const r of recs) if (r.target.getAttribute && /^(hide|hold)$/.test(r.target.getAttribute('data-winnow') || '')) { window.__fh.hide = performance.now(); return; }
  }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-winnow'] });
})();`;
const med = (xs) => { const s = xs.filter((x) => x > 0).sort((a, b) => a - b); return s.length ? Math.round(s[Math.floor(s.length / 2)]) : null; };
for (const url of URLS) {
  const host = new URL(url).hostname.replace(/^www\./, '');
  const fcp = [], hide = [];
  for (let i = 0; i < RUNS; i++) {
    const app = await launchWithExtension({ headless: true, realistic: true, dist: DIST });
    try {
      await configure(app.sw, { schema: 2, mode: 'auto', alwaysRun: [host], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
      const page = await app.context.newPage();
      await page.setViewportSize({ width: 1360, height: 900 });
      await page.addInitScript(INIT);
      await page.goto(url, { waitUntil: 'load', timeout: 45000 }).catch(() => null);
      await page.waitForTimeout(6000);
      const r = await page.evaluate(() => window.__fh).catch(() => null);
      if (r) { fcp.push(r.fcp); hide.push(r.hide); }
    } finally {
      await app.close();
    }
  }
  const f = med(fcp), h = med(hide);
  console.log(JSON.stringify({ url, runs: RUNS, fcp, hide: hide.map(Math.round), medFcp: f, medHide: h, paintToHide: f && h ? h - f : null }));
}
