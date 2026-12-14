// Round-4 regressions (built-in model, automatic mode):
//  - finding 5: a CSS pseudo-element "Sponsored" feed card, a sticky "Sponsored" footer and a
//    sponsored card inserted after load are hidden; the organic stories and the site's own store
//    special stay (fixtures/regress4/feed.html, rebuilt from the tester's report);
//  - the label-unit rules: a label condemns the smallest item that holds it, whole, and nothing
//    beside it (fixtures/regress4/units.html; each case is described in the page).
import { test, expect, type Page, type Worker, type BrowserContext } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../harness.mjs';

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

/**
 * How `sel` fares: 'whole' when it (or a block around it) is hidden, or when what is hidden
 * inside it leaves none of its text on screen; 'part' when only some of it is hidden; 'none'
 * otherwise.
 */
function fate(page: Page, sel: string): Promise<'whole' | 'part' | 'none'> {
  return page.locator(sel).evaluate((el) => {
    const H = '[data-winnow="hide"],[data-winnow="hold"]';
    if (el.closest(H)) return 'whole';
    if (!el.querySelector(H)) return 'none';
    // Something inside is hidden: the whole block is gone when none of its text is still shown.
    return ((el as HTMLElement).innerText ?? '').trim() ? 'part' : 'whole';
  });
}

async function open(file: string, host: string): Promise<{ page: Page; tabId: number }> {
  const page = await app.context.newPage();
  const u = `http://${host}:${port}/regress4/${file}`;
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  return { page, tabId };
}

test('finding 5: CSS-labelled feed card, sticky sponsor footer and a late sponsored card go; stories and the store special stay', async () => {
  const { page, tabId } = await open('feed.html', 'www.harbour-lane-gazette.test');
  await expect.poll(() => page.locator('#late-sponsored').count(), { timeout: 8000 }).toBe(1);
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(800);
  await waitForQuiet(app.sw, tabId);
  for (const ad of ['#sponsored-card', '#sticky-sponsor', '#late-sponsored']) expect(await fate(page, ad), ad).toBe('whole');
  for (const keep of ['#story1', '#story2', '#story3', '#story4', '#store-special']) expect(await fate(page, keep), keep).toBe('none');
  await page.close();
});

test('label units: each labelled item goes whole and alone (mixed row, slot in a section sidebar, search ad with sitelinks, deep product row, a real front page’s stories beside its sponsored teaser, headline list, invisible frame label, portal grid, write-ups with a slot below, a section titled "Sponsored …")', async () => {
  const { page, tabId } = await open('units.html', 'www.northwick-daily.test');
  await page.mouse.wheel(0, 4000);
  await page.waitForTimeout(600);
  await waitForQuiet(app.sw, tabId);
  // '#teaser-sponsored' has its own test below (expected to fail until tonight's gate retrain).
  const ads = ['#row-sponsored', '#sect-slot', '#serp-ad', '#shop-sponsored'];
  const keeps = ['#row', '#sect', '#sect-story1', '#serp-org1', '#serp-org2', '#shop-org1', '#shop-org2', '#teaser-org1', '#teaser-org2', '#trk', '#portal-lead', '#portal-quiz', '#portal-s1', '#portal-s2', '#expeditions', '#nlrow-1', '#nlrow-2', '#widget-s1', '#widget-s2', '#widget-s3', '#widget-s4', '#shelf-1', '#shelf-2', '#shelf-3'];
  const got: Record<string, string> = {};
  for (const s of [...ads, ...keeps]) got[s] = await fate(page, s);
  for (const ad of ads) expect(got[ad], `${ad} (all: ${JSON.stringify(got)})`).toBe('whole');
  for (const k of keeps.slice(2)) expect(got[k], `${k} (all: ${JSON.stringify(got)})`).toBe('none');
  // The row and the section themselves are never hidden whole (only the item inside them).
  expect(await page.locator('#row').evaluate((e) => !!e.closest('[data-winnow="hide"],[data-winnow="hold"]'))).toBe(false);
  expect(await page.locator('#sect').evaluate((e) => !!e.closest('[data-winnow="hide"],[data-winnow="hold"]'))).toBe(false);
  // The newsletter row and the story widget are never hidden whole (Irish Times, PC Gamer).
  for (const sel of ['#nlrow', '#widget', '#shelf']) expect(await page.locator(sel).evaluate((e) => !!e.closest('[data-winnow="hide"],[data-winnow="hold"]')), sel).toBe(false);
  // A portal's story grid with one product card (Onet): the grid is never hidden whole.
  expect(await page.locator('#portal-sect').evaluate((e) => !!e.closest('[data-winnow="hide"],[data-winnow="hold"]'))).toBe(false);
  // Each write-up stays (the slot after it may go on its own).
  const shownWriteups = await page.locator('#gallery .gitem h3, #gallery .gitem p').evaluateAll((els) => els.filter((e) => !e.closest('[data-winnow="hide"],[data-winnow="hold"]')).length);
  expect(shownWriteups, 'every write-up title and paragraph stays').toBe(6);
  // The headline list keeps every story row (the paid row may go on its own, or stay).
  const shownRows = await page.locator('#hlist li.hl:not(#hlist-paid)').evaluateAll((els) => els.filter((e) => !e.closest('[data-winnow="hide"],[data-winnow="hold"]')).length);
  expect(shownRows, 'every story row of the headline list stays').toBe(7);
  await page.close();
});

// Round 7: the teaser case is now a real front-page section (fixtures/regress4/units.html #teaser).
// Its "SPONSORED" teaser links to the site's own travel section. The g4 gate scored it 0.973,
// just under its threshold, so it stayed; the g5 gate (round 7, night) hides it. The
// neighbouring stories staying is checked in the test above.
test('label units: a real "SPONSORED" teaser among a front page\'s stories goes whole and alone', async () => {
  const { page, tabId } = await open('units.html', 'www.northwick-daily.test');
  await page.mouse.wheel(0, 4000);
  await page.waitForTimeout(600);
  await waitForQuiet(app.sw, tabId);
  expect(await fate(page, '#teaser-sponsored')).toBe('whole');
  for (const k of ['#teaser-org1', '#teaser-org2']) expect(await fate(page, k), k).toBe('none');
  await page.close();
});
