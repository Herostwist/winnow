// Negative controls (round 5, reviewer 3's B1/B2): pages where ad words are ordinary content
// must lose nothing, with the shipped built-in model and automatic mode (no mock, no tuning).
//   - fixtures/controls/: 56 offline pages (encyclopedias, dictionaries, API references,
//     forums, rate cards, sports tables, settings, news about advertising).
//   - fixtures/thirdparty3/: reviewer 3's adversarial pages: no "keep" unit loses anything,
//     and every labelled ad goes whole.
//   - B2: a recycled feed node whose label line is refilled in place is judged on its new text.
import { test, expect, type Page, type Worker, type BrowserContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { startServer as startThirdparty3 } from '../../fixtures/thirdparty3/server.mjs';
import { configure, launchWithExtension, scrollThrough, tabIdFor, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
let fixtures: import('node:http').Server;
let tp3: { server: import('node:http').Server; port: number };
let port = 0;

const CONTROLS: string[] = JSON.parse(readFileSync(new URL('../../fixtures/controls/index.json', import.meta.url), 'utf8'));

/**
 * Per gt unit: is it (or most of it) hidden? Hidden parts inside a nested "ad" unit
 * belong to that ad, not to the "keep" unit around it.
 */
async function units(page: Page): Promise<{ gt: string; name: string; hidden: boolean }[]> {
  return page.evaluate(() => {
    const out: { gt: string; name: string; hidden: boolean }[] = [];
    // Hidden by Winnow (the page's own hidden dialogs and menus do not count).
    const hiddenEl = (e: Element) => {
      for (let x: Element | null = e; x; x = x.parentElement ?? ((x.getRootNode() as ShadowRoot).host ?? null)) {
        const w = x.getAttribute('data-winnow');
        if (w === 'hide' || w === 'hold') return true;
      }
      return false;
    };
    for (const el of document.querySelectorAll<HTMLElement>('[gt]')) {
      const name = el.getAttribute("gt-name") ?? el.getAttribute('x-name') ?? '?';
      let hidden = hiddenEl(el);
      if (!hidden) {
        for (const i of el.querySelectorAll('[data-winnow="hide"],[data-winnow="hold"]')) {
          let inAd = false;
          for (let x: Element | null = i; x && x !== el; x = x.parentElement) if (x.getAttribute('gt') === 'ad') inAd = true;
          if (inAd) continue;
          if (el.getAttribute('gt') === 'keep') hidden = true; // any hide inside a keep unit is a wrong hide
        }
      }
      out.push({ gt: el.getAttribute("gt")!, name, hidden });
    }
    return out;
  });
}

async function load(url: string): Promise<Page> {
  const page = await app.context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  await scrollThrough(page, 120);
  const tabId = await tabIdFor(app.sw, url);
  await waitForQuiet(app.sw, tabId, { quietMs: 900, timeoutMs: 30000 });
  return page;
}

test.beforeAll(async () => {
  fixtures = await startFixtureServer(0);
  port = (fixtures.address() as { port: number }).port;
  tp3 = await startThirdparty3(0);
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, {}); // shipped defaults: automatic mode, built-in model
});

test.afterAll(async () => {
  await app?.close();
  fixtures?.close();
  tp3?.server.close();
});

test(`negative controls: ${CONTROLS.length} content pages full of ad words lose nothing`, async () => {
  test.setTimeout(240_000);
  expect(CONTROLS.length).toBeGreaterThanOrEqual(40);
  const wrong: string[] = [];
  for (const name of CONTROLS) {
    const page = await load(`http://controls-${name}.test:${port}/controls/${name}.html`);
    const hides = await page.evaluate(() => [...document.querySelectorAll('[data-winnow="hide"],[data-winnow="hold"]')].map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)));
    for (const h of hides) wrong.push(`${name}: "${h}"`);
    await page.close();
  }
  expect(wrong).toEqual([]);
});

const TP3: [string, string, string][] = [
  ['people', 'allotment.test', '/any/people.html'],
  ['tradepress', 'adbrief.test', '/any/tradepress.html'],
  ['ratecard', 'harbourgazette.test', '/any/ratecard.html'],
  ['oss', 'larkspur.test', '/any/oss.html'],
  ['shop', 'fernbank.test', '/any/shop.html'],
  ['search', 'seekr.test', '/any/search.html'],
  ['embeds', 'marlowbakery.test', '/any/embeds.html'],
  ['dialogs', 'westoncourier.test', '/any/dialogs.html'],
  ['rails', 'outdoorledger.test', '/any/rails.html'],
  ['frames', 'ashbyhomes.test', '/any/frames.html'],
  ['i18n', 'technikmarkt.test', '/any/i18n.html'],
  ['video', 'streambarn.test', '/any/video.html'],
  ['forum', 'woodshed.test', '/any/forum.html'],
  ['docs', 'bannerly.test', '/any/docs.html'],
  ['hostile', 'quizzone.test', '/any/hostile.html'],
  ['variants', 'tidewater.test', '/any/variants.html'],
];
// Labelled ads every build must hide whole. (The unlabelled frames and banners on these pages
// are recall work, not regressions: ad-frame-unlabelled-728, adhesion-ad,
// unlabelled-banner-img, and the card inside a partner's cross-site frame.)
const MUST_HIDE = ['sponsored-product', 'sponsored-brand-carousel', 'partner-recirc-rail', 'slotted-sponsored', 'de-anzeige-card', 'ja-pr-card', 'ja-koukoku-card', 'inline-thread-ad', 'docs-real-ad', 'carbon-ad', 'fr-sponsorise', 'es-patrocinado', 'pl-material-partnera'];

// Round 7: split in two so a wrong hide and recall losses are told apart. Round 6 listed this test
// as recall-only, but its first failing check was a wrong hide (the docs page's "Your creative
// here" demo under an "Advertisement" caption, which the gate accepts). That check fails until it
// is fixed and is not marked as expected.
async function reviewer3(): Promise<{ wrong: string[]; hiddenAds: Set<string> }> {
  const wrong: string[] = [];
  const hiddenAds = new Set<string>();
  for (const [name, host, p] of TP3) {
    const page = await load(`http://${host}:${tp3.port}${p}`);
    for (const u of await units(page)) {
      if (u.gt === 'keep' && u.hidden) wrong.push(`${name}: ${u.name}`);
      if (u.gt === 'ad' && u.hidden) hiddenAds.add(u.name);
    }
    await page.close();
  }
  return { wrong, hiddenAds };
}

test('reviewer 3 pages: no "keep" unit loses anything (players with their own "Ad" interface stay)', async () => {
  test.setTimeout(240_000);
  const { wrong } = await reviewer3();
  expect(wrong).toEqual([]);
});

test('reviewer 3 pages: labelled ads go whole', async () => {
  test.setTimeout(240_000);
  const { hiddenAds } = await reviewer3();
  for (const n of MUST_HIDE) expect(hiddenAds.has(n), n).toBe(true);
});

test('reviewer 3 pages: Arabic labelled picture ad goes whole', async () => {
  const page = await load(`http://technikmarkt.test:${tp3.port}/any/i18n.html`);
  const card = (await units(page)).find(u => u.name === 'ar-ilan-card' && u.gt === 'ad');
  await page.close();
  expect(card).toBeDefined();
  test.fail(true, 'إعلان also means announcement. The ambiguity guard disallows it on a picture card.');
  expect(card?.hidden).toBe(true);
});

test('B2: a recycled feed node whose label line is refilled in place is judged on its new text', async () => {
  const url = `http://pulse.test:${tp3.port}/spa/recycle`;
  const page = await load(url);
  const state = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#pool .slot')].map((e) => `${e.getAttribute("gt")}:${getComputedStyle(e).display === 'none' || /^(hide|hold)$/.test(e.getAttribute('data-winnow') ?? '') ? 'hidden' : 'shown'}`));
  expect(await state()).toEqual(['keep:shown', 'ad:hidden', 'keep:shown', 'keep:shown']);
  await page.click('#next'); // the same nodes now show four ordinary posts
  const tabId = await tabIdFor(app.sw, url);
  await page.waitForTimeout(600);
  await waitForQuiet(app.sw, tabId, { quietMs: 900, timeoutMs: 20000 });
  await expect.poll(state, { timeout: 8000 }).toEqual(['keep:shown', 'keep:shown', 'keep:shown', 'keep:shown']);
  await page.click('#next'); // and the paid post again
  await expect.poll(state, { timeout: 8000 }).toEqual(['keep:shown', 'ad:hidden', 'keep:shown', 'keep:shown']);
  await page.close();
});

test('M4: a page that undoes hides cannot leave the count wrong; a page-made <winnow-overlay> cannot hide an ad', async () => {
  // ?undo: the page strips data-winnow and forces display:block on every hide.
  const url = `http://quizzone.test:${tp3.port}/any/hostile.html?undo`;
  const page = await load(url);
  await page.waitForTimeout(1500);
  const tabId = await tabIdFor(app.sw, url);
  const state = await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }), tabId);
  const reallyHidden = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[gt="ad"]')].filter((e) => getComputedStyle(e).display === 'none' || getComputedStyle(e).visibility === 'hidden').length);
  expect(state.hidden).toBe(reallyHidden);
  expect(await page.evaluate(() => (window as unknown as { __undone: number }).__undone)).toBeGreaterThan(0);
  await page.close();
  // ?wrap: an ad inside an element the page named <winnow-overlay>.
  const url2 = `http://quizzone.test:${tp3.port}/any/hostile.html?wrap`;
  const page2 = await load(url2);
  const wrapped = await page2.evaluate(() => {
    const e = document.querySelector<HTMLElement>('[x-name="ad-wrapped-in-overlay-tag"]');
    return e ? !!e.closest('[data-winnow="hide"], [data-winnow="hold"]') : null;
  });
  expect(wrapped).toBe(true);
  await page2.close();
});

test('M3: on a long static feed, sponsored posts past the live budget are still hidden when scrolled to', async () => {
  // A budget of 60 (so up to 120 tracked) on 1,200 posts (~100 sponsored, all in the DOM from the start): kept
  // regions far from the reader give their place back, and scrolling rescans.
  // Round 7: the posts are real recommendation cards (about 665px tall, not 100px), so the scroll
  // through 1,200 of them takes several minutes.
  test.setTimeout(480_000);
  await configure(app.sw, { maxCandidates: 60 });
  try {
    const url = `http://longread.test:${tp3.port}/any/longfeed.html?n=1200`;
    const page = await app.context.newPage();
    await page.goto(url, { waitUntil: 'load' });
    const tabId = await tabIdFor(app.sw, url);
    await waitForQuiet(app.sw, tabId, { quietMs: 900, timeoutMs: 30000 });
    const H = await page.evaluate(() => document.documentElement.scrollHeight);
    let sightings = 0;
    for (let y = 0; y < H; y += 800) {
      await page.evaluate((y) => scrollTo(0, y), y);
      await page.waitForTimeout(150);
      sightings += await page.evaluate(() => [...document.querySelectorAll('[gt="ad"]')].filter((e) => {
        if (/hide|hold/.test(e.getAttribute('data-winnow') || '')) return false;
        const b = e.getBoundingClientRect();
        return b.height > 0 && b.bottom > 0 && b.top < innerHeight;
      }).length);
    }
    const t = await page.evaluate(() => ({
      ads: document.querySelectorAll('[gt="ad"]').length,
      hidden: document.querySelectorAll('[gt="ad"][data-winnow="hide"],[gt="ad"][data-winnow="hold"]').length,
      wrong: document.querySelectorAll('[gt="keep"][data-winnow="hide"],[gt="keep"][data-winnow="hold"]').length,
    }));
    expect(t.ads).toBeGreaterThan(60);
    expect(t.hidden).toBe(t.ads);
    expect(t.wrong).toBe(0);
    expect(sightings).toBe(0);
    await page.close();
  } finally {
    await configure(app.sw, {});
  }
});
