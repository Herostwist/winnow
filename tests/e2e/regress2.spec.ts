// Regression tests for the round-2 reviewer's logic bugs (N1, N4, N5, N6, N7). The pages are the
// reviewer's own (fixtures/regress2, and fixtures/thirdparty2/spa.html for the SPA), built-in model.
import { test, expect, type Page, type Worker, type BrowserContext } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure, launchWithExtension, runOnTab, tabIdFor, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; extensionId: string; close: () => Promise<void> };
let fixtures: import('node:http').Server;
let port = 0;

const url = (host: string, file: string) => `http://${host}:${port}/${file}`;
const state = (tabId: number) => app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }).catch(() => null), tabId);
const hiddenCount = (page: Page) => page.locator('[data-winnow="hide"],[data-winnow="hold"]').count();

test.beforeAll(async () => {
  fixtures = await startFixtureServer(0);
  port = (fixtures.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, mapAll: true });
});

test.afterAll(async () => {
  await app?.close();
  fixtures?.close();
});

test.beforeEach(async () => {
  await app.sw.evaluate(() => chrome.storage.local.remove('userRules'));
  await configure(app.sw, { schema: 2, mode: 'auto', alwaysRun: [], neverRun: [], highlightOnly: false, debug: true, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
});

test('N1: a verdict is never shared between different regions (ad slot vs the site’s own chart frame)', async () => {
  const page = await app.context.newPage();
  const u = url('www.fenland-weather.test', 'regress2/sigcache.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  // The chart frame is inserted 3.5 s after load, after the ad slot was judged.
  await expect.poll(() => page.locator('#chart30').count(), { timeout: 10000 }).toBe(1);
  await page.waitForTimeout(1500);
  await waitForQuiet(app.sw, tabId);
  const slot = await page.locator('#div-gpt-ad-1700000-0').evaluate((e) => (e.closest('[data-winnow]') ?? e.querySelector('[data-winnow]'))?.getAttribute('data-winnow') ?? null);
  expect(slot, 'the GPT-style ad slot is hidden').not.toBeNull();
  const chart = await page.locator('#chart30').evaluate((e) => ({
    attr: (e.closest('[data-winnow]') ?? e.querySelector('[data-winnow]'))?.getAttribute('data-winnow') ?? null,
    vis: getComputedStyle(e).visibility,
    disp: getComputedStyle(e).display,
    verdict: (e.closest('[data-winnow-verdict]') ?? e.querySelector('[data-winnow-verdict]'))?.getAttribute('data-winnow-verdict') ?? null,
  }));
  expect(chart.attr, `chart frame must stay (verdict ${chart.verdict})`).toBeNull();
  expect(chart.vis).toBe('visible');
  expect(chart.disp).not.toBe('none');
  await page.close();
});

test('N4: a page firing "winnow-takeover" cannot switch Winnow off', async () => {
  // Automatic mode: the page fires the event at once and every 200 ms.
  const page = await app.context.newPage();
  const u = url('www.marsh-courier.test', 'regress2/takeover.html?kill');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await expect.poll(() => page.locator('#ad1').getAttribute('data-winnow'), { timeout: 10000 }).toMatch(/^(hide|hold)$/);
  await page.waitForTimeout(1000);
  const st = await state(tabId);
  expect(st, 'the content script still answers').not.toBeNull();
  expect(st.hidden).toBe(1);
  expect(await page.locator('#ad1').getAttribute('data-winnow')).toMatch(/^(hide|hold)$/);
  await page.close();

  // Manual mode: "Hide ads" still works after the page has fired the event.
  await configure(app.sw, { mode: 'manual' });
  const page2 = await app.context.newPage();
  const u2 = url('www.marsh-courier.test', 'regress2/takeover.html?kill&manual');
  await page2.goto(u2);
  await page2.waitForTimeout(800);
  expect(await page2.locator('#ad1').getAttribute('data-winnow')).toBeNull();
  const tab2 = await tabIdFor(app.sw, u2);
  expect(await runOnTab(app.sw, u2)).toBe(true);
  await waitForQuiet(app.sw, tab2);
  expect(await page2.locator('#ad1').getAttribute('data-winnow')).toBe('hide');
  expect((await state(tab2)).hidden).toBe(1);
  await page2.close();
});

test('N5: a settings change never starts Winnow inside a cross-site child frame', async () => {
  const page = await app.context.newPage();
  const u = url('www.saltmarsh-journal.test', 'regress2/xframe.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await page.waitForTimeout(1200);
  await waitForQuiet(app.sw, tabId);
  const child = page.frames().find((f) => f.url().includes('widget.html'))!;
  expect(child, 'cross-site child frame loaded').toBeTruthy();
  const touched = () => child.evaluate(() => document.querySelectorAll('[data-winnow],[data-winnow-cand],[data-winnow-verdict]').length);
  expect(await touched()).toBe(0);
  // An unrelated settings change (pausing some other site) is broadcast to every frame.
  await configure(app.sw, { neverRun: ['unrelated-site.example'] });
  await page.waitForTimeout(3500);
  expect(await touched(), 'Winnow attributes inside the cross-site frame').toBe(0);
  // The top frame did get its settings and still runs.
  expect((await state(tabId))?.phase).toBe('done');
  await page.close();
});

test('N6: "Hide something Winnow missed" hides protected blocks (player, form) the user picks, and the count and rules match', async () => {
  await configure(app.sw, { mode: 'manual' });
  const page = await app.context.newPage();
  const u = url('www.copper-ladle.test', 'regress2/pick.html');
  await page.goto(u);
  await page.waitForTimeout(800);
  const tabId = await tabIdFor(app.sw, u);
  const ids = ['t-plain', 't-video', 't-form', 't-list'];
  for (const [i, id] of ids.entries()) {
    const ok = await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'pick' }, { frameId: 0 }), tabId);
    expect(ok).toEqual({ ok: true });
    await page.waitForTimeout(300);
    const b = (await page.locator(`#${id}`).boundingBox())!;
    // A padding corner, so the target is the block itself rather than a child.
    await page.mouse.move(b.x + 4, b.y + 4, { steps: 3 });
    await page.waitForTimeout(150);
    await page.mouse.click(b.x + 4, b.y + 4);
    await expect.poll(() => page.locator(`#${id}`).evaluate((e) => getComputedStyle(e).display), { timeout: 3000 }).toBe('none');
    await expect.poll(async () => (await state(tabId))?.hidden).toBe(i + 1);
    expect(await hiddenCount(page)).toBe(i + 1);
  }
  await expect.poll(() => app.sw.evaluate(async () => ((await chrome.storage.local.get('userRules')).userRules ?? []).filter((r: { action: string }) => r.action === 'hide').length)).toBe(4);

  // After a reload all four stored picks are hidden again, and the count matches.
  await page.reload();
  await page.waitForTimeout(800);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, await tabIdFor(app.sw, u));
  for (const id of ids) expect(await page.locator(`#${id}`).evaluate((e) => getComputedStyle(e).display), id).toBe('none');
  expect((await state(await tabIdFor(app.sw, u)))?.hidden).toBe(await hiddenCount(page));
  await page.close();
});

test('N7: after SPA Back/Forward the popup count equals what is hidden, and no judged ad is left visible', async () => {
  const page = await app.context.newPage();
  const u = url('pinecone-app.test', 'app/discover');
  await page.goto(u);
  await page.waitForTimeout(1500);
  const tabId = await tabIdFor(app.sw, url('pinecone-app.test', 'app/'));
  const snap = async (label: string) => {
    await page.waitForTimeout(1200);
    await waitForQuiet(app.sw, tabId, { quietMs: 1000 });
    const st = await state(tabId);
    const dom = await page.evaluate(() => ({
      hid: document.querySelectorAll('[data-winnow=hide],[data-winnow=hold]').length,
      adNotHidden: [...document.querySelectorAll('[data-winnow-verdict^="ad"]')].filter((e) => !e.getAttribute('data-winnow')).map((e) => e.getAttribute('x-name') || e.id || e.className),
    }));
    expect(st?.hidden, `${label}: popup count vs hidden elements`).toBe(dom.hid);
    expect(dom.adNotHidden, `${label}: ad verdict but visible`).toEqual([]);
    return dom.hid;
  };
  expect(await snap('initial')).toBeGreaterThan(0);
  await page.click('nav.tabs a[data-r=story]');
  await snap('story');
  await page.goBack();
  const back = await snap('back');
  await page.goForward();
  await snap('forward');
  await page.goBack();
  expect(await snap('back again')).toBe(back);
  await page.close();
});
