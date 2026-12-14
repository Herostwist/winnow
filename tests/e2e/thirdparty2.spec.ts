// Regression set from the round-2 reviewer's adversarial pages (fixtures/thirdparty2): the
// built-in model must make ZERO wrong hides on every page ("Hide ads", scroll, wait until
// quiet). Recall is logged, not asserted. Scored on the DOM exactly as `npm run eval -- --set
// thirdparty2` does (scripts/eval.mjs collectDom): a block counts as hidden when it or an
// ancestor is hidden or all its core content (frames, images, links, players, controls) is.
import { test, expect, type Worker, type BrowserContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { collectDom, scoreDom } from '../../scripts/eval.mjs';
import { configure, launchWithExtension, runOnTab, scrollThrough, tabIdFor, waitForQuiet } from '../harness.mjs';

interface PageSpec { name: string; host: string; file: string; navigate?: string; scrollMs?: number }
const PAGES: PageSpec[] = JSON.parse(readFileSync(new URL('../../fixtures/thirdparty2/pages.json', import.meta.url), 'utf8')).pages;

let app: { context: BrowserContext; sw: Worker; extensionId: string; close: () => Promise<void> };
let fixtures: import('node:http').Server;
let port = 0;

test.beforeAll(async () => {
  fixtures = await startFixtureServer(0);
  port = (fixtures.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { schema: 2, mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: false, debug: true, threshold: 0.7, labelLog: false, backend: { kind: 'builtin', hybrid: false } }, '');
});

test.afterAll(async () => {
  await app?.close();
  fixtures?.close();
});

for (const spec of PAGES) {
  test(`reviewer-2 ${spec.name}: no wrong hides (built-in model)`, async () => {
    test.setTimeout(240_000);
    const page = await app.context.newPage();
    const u = `http://${spec.host}:${port}/${spec.file}`;
    await page.goto(u, { waitUntil: 'load' });
    const tabId = await tabIdFor(app.sw, u);
    await page.waitForTimeout(500);
    expect(await runOnTab(app.sw, u)).toBe(true);
    await waitForQuiet(app.sw, tabId, { quietMs: 1000 });
    await scrollThrough(page, spec.scrollMs ?? 200);
    await waitForQuiet(app.sw, tabId, { quietMs: 1500 });
    const views: [string, ReturnType<typeof scoreDom>][] = [];
    const measure = async () => scoreDom(await page.evaluate(collectDom), (await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }), tabId)) ?? []);
    views.push([spec.name, await measure()]);
    if (spec.navigate) {
      await page.click(spec.navigate);
      await page.waitForTimeout(1200);
      await waitForQuiet(app.sw, tabId, { quietMs: 1500 });
      views.push([`${spec.name}:after-navigation`, await measure()]);
    }
    for (const [label, s] of views) {
      console.log(`${label}: ads ${s.ads}, hidden ${s.hiddenAds} (recall ${s.ads ? Math.round((100 * s.hiddenAds) / s.ads) : '–'}%), negs ${s.negs}, wrong hides ${s.hardNegativeHides}${s.wrongHides.length ? ` → ${s.wrongHides.join('; ')}` : ''}`);
    }
    for (const [label, s] of views) expect(s.wrongHides, `${label}: content that is not an ad was hidden`).toEqual([]);
    await page.close();
  });
}
