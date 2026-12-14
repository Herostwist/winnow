// Round 7 (tester, Dia): measure the space hidden adverts leave behind on the news fixture, and
// the page's layout shift, in Automatic mode (an "Always run on" rule) at 1920×1080.
//   WINNOW_DIST=.build-x node scripts/debug/gaps.mjs [--noext]
import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../../tests/harness.mjs';
import { chromium } from 'playwright';

const noext = process.argv.includes('--noext');
const fixtures = await startFixtureServer(0);
const port = fixtures.address().port;
const u = `http://dailyherald.test:${port}/news.html`;
let app, context;
if (noext) {
  const b = await chromium.launch({ headless: true, args: ['--host-resolver-rules=MAP *.test 127.0.0.1'] });
  context = await b.newContext();
  app = { close: () => b.close() };
} else {
  app = await launchWithExtension({ headless: true });
  context = app.context;
  await configure(app.sw, { schema: 2, mode: 'manual', alwaysRun: ['dailyherald.test'], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
}
const page = await context.newPage();
await page.setViewportSize({ width: 1920, height: 1080 });
await page.addInitScript(() => {
  window.__cls = 0;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
});
await page.goto(u, { waitUntil: 'load' });
if (!noext) await waitForQuiet(app.sw, await tabIdFor(app.sw, u), { quietMs: 1500, timeoutMs: 30000 });
await page.waitForTimeout(1500);
const m = await page.evaluate(() => {
  const r = (s) => document.querySelector(s)?.getBoundingClientRect();
  const nav = r('.topnav'), h1 = r('h1'), side = document.querySelector('.sidebar'), layout = r('.layout');
  const firstShown = side ? [...side.querySelectorAll(':scope > *')].find((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden') : null;
  const states = [...document.querySelectorAll('[gt="ad"]')].map((e) => `${e.getAttribute('gt-name')}:${e.getAttribute('data-winnow') ?? (e.closest('[data-winnow]')?.getAttribute('data-winnow') ?? '-')}`);
  return {
    navToH1: Math.round(h1.top - nav.bottom),
    layoutTopToSidebarFirst: firstShown ? Math.round(firstShown.getBoundingClientRect().top - layout.top) : null,
    sidebarFirst: firstShown?.className,
    cls: Math.round(window.__cls * 1000) / 1000,
    states,
  };
});
console.log(JSON.stringify(m));
await app.close();
fixtures.close();
