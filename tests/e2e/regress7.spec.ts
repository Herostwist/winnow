// Round-7 regressions (built-in model, automatic mode), on layouts rebuilt from the four
// wrong-hide patterns of the round-6 untouched set (brand names changed):
//  - an ad slot must not grow over the site's titled video module beside it;
//  - an "Advertisement" box whose frame shows the site's own short-video reel is not hidden;
//  - a recommendation frame with one of the site's stories and one paid card is not hidden whole;
//  - logos under an event's "Presented by" heading are event information.
// Each page also holds a real ad, which must still go.
import { test, expect, type Page, type Worker, type BrowserContext } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure, launchWithExtension, tabIdForPage, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; extensionId: string; close: () => Promise<void> };
let fixtures: import('node:http').Server;
let port = 0;

test.beforeAll(async () => {
  fixtures = await startFixtureServer(0);
  port = (fixtures.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { schema: 2, mode: 'auto', alwaysRun: [], neverRun: [], highlightOnly: false, debug: true, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
});

test.afterAll(async () => {
  await app?.close();
  fixtures?.close();
});

function fate(page: Page, sel: string): Promise<'whole' | 'part' | 'none'> {
  return page.locator(sel).evaluate((el) => {
    const H = '[data-winnow="hide"],[data-winnow="hold"]';
    if (el.closest(H)) return 'whole';
    if (!el.querySelector(H)) return 'none';
    return ((el as HTMLElement).innerText ?? '').trim() ? 'part' : 'whole';
  });
}

async function open(file: string, host: string): Promise<{ page: Page; tabId: number }> {
  const page = await app.context.newPage();
  const u = `http://${host}:${port}/regress7/${file}`;
  await page.goto(u);
  // The concurrent feed test deliberately loads four copies of one URL.
  const tabId = await tabIdForPage(app.sw, page);
  expect(tabId, 'the fixture must match exactly one top document').toBeGreaterThanOrEqual(0);
  await page.mouse.wheel(0, 2500);
  await page.waitForTimeout(800);
  await page.mouse.wheel(0, -2500);
  // Frames report at 0, 1.2 and 3.5 s; a region is judged again when its frame's report lands.
  await page.waitForTimeout(4000);
  await waitForQuiet(app.sw, tabId);
  return { page, tabId };
}

test('a loading ad slot does not grow over the site’s titled video module', async () => {
  const { page } = await open('video-module.html', 'www.diarioplaza.test');
  expect(await fate(page, '#video-module')).toBe('none');
  expect(await fate(page, '.most-read')).toBe('none');
  expect(await fate(page, '#slot')).toBe('whole');
  // The slot itself (labelled, empty while loading) may go; nothing around the article does.
  expect(await fate(page, 'article')).toBe('none');
  await page.close();
});

test('frames that show the site’s own feed stay; the real ad frame beside them goes', async () => {
  const { page } = await open('feed-frames.html', 'www.parentnest.test');
  expect(await fate(page, '#shorts')).toBe('none');
  expect(await fate(page, '#reco')).toBe('none');
  expect(await fate(page, 'article')).not.toBe('whole');
  expect(await fate(page, '#side-ad iframe')).toBe('whole');
  await page.close();
});

test('the same feed stays when several copies of the page load at once (the frame speaks late)', async () => {
  const pages = await Promise.all([1, 2, 3, 4].map(() => open('feed-frames.html', 'www.parentnest.test')));
  expect(new Set(pages.map(p => p.tabId)).size).toBe(pages.length);
  for (const { page } of pages) {
    expect(await fate(page, '#shorts')).toBe('none');
    await page.close();
  }
});

test('logos under "Presented by" and the sponsor and vendor lists are event information; the display ad goes', async () => {
  const { page } = await open('event.html', 'www.harbor-brew.test');
  for (const s of ['#presented', '#p1', '#p2', '#p3', '#sponsors', '#vendors']) expect(await fate(page, s), s).toBe('none');
  expect(await fate(page, '#ad iframe')).toBe('whole');
  await page.close();
});

test('an "AD" badge over a card’s picture, or linking to an ad network, is a disclosure; initials in an avatar are not', async () => {
  const { page } = await open('ad-badges.html', 'www.harbourside-daily.test');
  for (const s of ['#rc1', '#rc2', '#rc3']) expect(await fate(page, s), s).toBe('whole');
  for (const s of ['#c1', '#c2', '#c3', 'article']) expect(await fate(page, s), s).toBe('none');
  await page.close();
});
