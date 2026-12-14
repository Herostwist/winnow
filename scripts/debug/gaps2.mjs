// Measure fixtures/regress7/holes.html gaps (Automatic, 1920×1080). WINNOW_DIST=… node scripts/debug/gaps2.mjs [--noext]
import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../../tests/harness.mjs';
const fixtures = await startFixtureServer(0);
const port = fixtures.address().port;
const u = `http://courier-holes.test:${port}/regress7/holes.html`;
const app = await launchWithExtension({ headless: true });
await configure(app.sw, { schema: 2, mode: 'manual', alwaysRun: ['courier-holes.test'], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
const page = await app.context.newPage();
await page.setViewportSize({ width: 1920, height: 1080 });
await page.goto(u, { waitUntil: 'load' });
await waitForQuiet(app.sw, await tabIdFor(app.sw, u), { quietMs: 1500, timeoutMs: 30000 });
await page.waitForTimeout(800);
console.log(JSON.stringify(await page.evaluate(() => {
  const r = (s) => document.querySelector(s).getBoundingClientRect();
  const st = (s) => { const e = document.querySelector(s); return `${e.getAttribute('data-winnow') ?? '-'}/${e.getAttribute('data-winnow-group') ?? '-'}/${Math.round(e.getBoundingClientRect().height)}`; };
  return { navToH1: Math.round(r('#headline').top - r('.topnav').bottom), midGap: Math.round(r('#after-mid').top - r('#after-mid').top + (r('#after-mid').top - document.querySelector('#after-mid').previousElementSibling.getBoundingClientRect().bottom)), storyX: Math.round(r('#story').left), storyW: Math.round(r('#story').width), rail: Math.round(r('#rail').height), top: st('#top-slot-wrap'), mid: st('#mid-wrap'), railWrap: st('#rail-wrap'), anchor: st('#anchor') };
})));
await app.close(); fixtures.close();
