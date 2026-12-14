// Round-5 regressions (built-in model, automatic mode), on layouts rebuilt from live pages:
//  - a marketplace results page: sponsored product cards, a sponsored brand carousel with its
//    heading, a sponsored video beside its product, next to a filter column marked role=dialog;
//  - a search engine's ads carousel holding a read-only promo field and a hidden feedback popover,
//    a block of three text ads each badged "Sponsored" inside its description, and a row of
//    local cards where two are sponsored and one (built the same way) is not;
//  - a Japanese product grid whose "スポンサー" badge shares a row with an info icon;
//  - a frame the page titles "Advertisement" (L2) beside an untitled frame of the same size (N2);
//  - a German front page's "ANZEIGE" streaming card (tester 1): the card goes, its neighbours stay;
//  - sponsored link rails (round 7: a real recommendation rail and a real below-article grid stand
//    in for "From our partners" and "Around the web") go whole (L3), while the site's
//    own "Related articles" and a "You may like" row of sister-site links stay.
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
  const u = `http://${host}:${port}/regress5/${file}`;
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  return { page, tabId };
}

const H = '[data-winnow="hide"],[data-winnow="hold"]';

// Round 7: the marketplace, search-engine and Japanese shop units that were tested here on
// synthetic markup are tested on pages rebuilt from real saved pages instead
// (tests/e2e/real7.spec.ts: every sponsored card, brand group, video, carousel and search ad
// whole; every organic result kept; the results column never hidden). What stays here: the
// filter column marked role=dialog and the two slots.
test('marketplace: the "Advertisement"-titled frame goes whole; the filter column and an untitled map frame stay', async () => {
  const { page, tabId } = await open('shop.html', 'www.brookfield-market.test');
  await page.mouse.wheel(0, 6000);
  await page.waitForTimeout(800);
  await waitForQuiet(app.sw, tabId);
  expect(await fate(page, '#titled-slot')).toBe('whole');
  for (const k of ['#filters', '#untitled-frame']) expect(await fate(page, k), k).toBe('none');
  for (const sel of ['#results', '#layout']) expect(await page.locator(sel).evaluate((e, h) => !!e.closest(h), H), sel).toBe(false);
  await page.close();
});

test('tester 1: a German "ANZEIGE" card in a story grid goes whole; the columns beside it stay', async () => {
  const { page, tabId } = await open('news-de.html', 'www.weserblick.test');
  await page.mouse.wheel(0, 3000);
  await page.waitForTimeout(600);
  await waitForQuiet(app.sw, tabId);
  expect(await fate(page, '#anzeige-card')).toBe('whole');
  for (const k of ['#lead', '#nb-left', '#nb-right', '#story-a', '#story-b']) expect(await fate(page, k), k).toBe('none');
  for (const sel of ['#sect', '#sect2']) expect(await page.locator(sel).evaluate((e, h) => !!e.closest(h), H), sel).toBe(false);
  await page.close();
});

test('link rails: "From our partners" and "Around the web" go whole; "Related articles" and sister-site links stay', async () => {
  const { page, tabId } = await open('rails.html', 'www.fenwick-post.test');
  await page.mouse.wheel(0, 3000);
  await page.waitForTimeout(600);
  await waitForQuiet(app.sw, tabId);
  for (const ad of ['#partners', '#web-list']) expect(await fate(page, ad), ad).toBe('whole');
  for (const k of ['#story', '#related', '#sister']) expect(await fate(page, k), k).toBe('none');
  await page.close();
});

test('B1b: a story list item holding one story and the page\'s own ad slot loses the slot, never the story', async () => {
  const { page, tabId } = await open('storyslot.html', 'wiredesk.test');
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(600);
  await waitForQuiet(app.sw, tabId);
  for (const k of ['#story-1', '#story-2', '#story-3', '#story-4']) expect(await fate(page, k), k).toBe('none');
  let slots = 0;
  for (const k of ['#slot-1', '#slot-2', '#slot-3']) if ((await fate(page, k)) === 'whole') slots++;
  expect(slots).toBeGreaterThanOrEqual(2);
  await page.close();
});
