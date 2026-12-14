// Round 7 (tester, Dia): hidden adverts must not leave holes. In Automatic mode, before the
// reader has touched the page, an advert in view collapses at once, and a wrapper left showing
// nothing (a reserved min-height, a label row, padding) goes with it in the same frame. A grid
// column that empties keeps its track (the article does not move sideways). Reveal brings every
// space back exactly; hiding again takes it away again; "Not an ad" brings its own space back.
import { test, expect, type Page, type Worker, type BrowserContext } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; extensionId: string; close: () => Promise<void> };
let fixtures: import('node:http').Server;
let port = 0;

test.beforeAll(async () => {
  fixtures = await startFixtureServer(0);
  port = (fixtures.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true });
  await configure(app.sw, { schema: 2, mode: 'manual', alwaysRun: ['dailyherald.test', 'courier-holes.test'], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => {
  await app?.close();
  fixtures?.close();
});

const reveal = (tabId: number, on: boolean) => app.sw.evaluate(([t, o]) => chrome.tabs.sendMessage(t as number, { type: 'reveal', on: o }, { frameId: 0 }), [tabId, on] as const);

async function open(u: string): Promise<{ page: Page; tabId: number }> {
  const page = await app.context.newPage();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  await waitForQuiet(app.sw, tabId, { quietMs: 1200, timeoutMs: 30000 });
  await page.waitForTimeout(400);
  return { page, tabId };
}

const holes = (page: Page) =>
  page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const before = document.querySelector('#after-mid')!.previousElementSibling!.previousElementSibling!.getBoundingClientRect();
    return {
      navToH1: Math.round(r('#headline').top - r('.topnav').bottom),
      midGap: Math.round(r('#after-mid').top - before.bottom),
      railH: Math.round(r('#rail').height),
      storyX: Math.round(r('#story').left),
      anchorH: Math.round(r('#anchor').height),
    };
  });

test('news page: no band above the headline and no hole above "Most read" (Automatic, 1920×1080)', async () => {
  const { page } = await open(`http://dailyherald.test:${port}/news.html`);
  const m = await page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const side = [...document.querySelectorAll('.sidebar > *')].find((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')!;
    return { navToH1: Math.round(r('h1').top - r('.topnav').bottom), sidebarFirst: side.className, railGap: Math.round(side.getBoundingClientRect().top - r('.layout').top) };
  });
  // Without any advert the headline sits 28 px below the navigation (the layout's own margin);
  // before this change it sat 165 px below it, and "Most read" 297 px down its column.
  expect(m.navToH1).toBeLessThanOrEqual(30);
  expect(m.sidebarFirst).toContain('mostread');
  expect(m.railGap).toBeLessThanOrEqual(20);
  await page.close();
});

for (const phase of ['initial', 'inserted', 'focused', 'large', 'late delivery', 'hovered'] as const) {
  test('masthead above a reading column — ' + phase, async () => {
    const page = await app.context.newPage();
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      const url = `http://courier-holes.test:${port}/guide`;
      const src = `http://adserve-one.test:${port}/ads/creative.html?w=728&h=90`;
      await page.route(url, route => route.fulfill({contentType:'text/html', body:`<!doctype html>
        <style>body{margin:0}nav{height:80px}small,iframe{display:block;border:none}
        section{width:1100px;display:grid;grid-template-columns:1fr 260px}
        main{height:1900px}</style>
        <nav>Events this week</nav>
        <div><small>Advertisement</small>
          <iframe width="728" height="${phase==='large'?250:90}" title="Advertisement"
            ${phase==='inserted'?'':'src="'+src+'"'}></iframe></div>
        <section><main><h1>Visiting the harbour</h1><a href="/times">Opening hours</a></main>
        <aside>What to bring</aside></section>`}));
      await page.route('**/ads/creative.html*', async route => {
        await ready;
        await route.fulfill({contentType:'text/html', body:'<a href="http://shop.test/boots" style="display:block;width:720px;height:88px">Hiking boots on sale</a>'});
      });
      await page.goto(url, {waitUntil:'domcontentloaded'});
      await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length);
      const heading = page.locator('h1');
      const before = await heading.boundingBox();
      if (phase === 'focused') await page.getByRole('link',{name:'Opening hours'}).focus();
      if (phase === 'hovered') await heading.hover();
      if (phase === 'late delivery') await page.waitForTimeout(1700);
      if (phase === 'inserted') {
        await page.waitForTimeout(140);
        await page.locator('iframe').evaluate((e,s) => (e as HTMLIFrameElement).src=s, src);
      }
      release();
      await expect(page.frameLocator('iframe').locator('a')).toHaveText('Hiking boots on sale');
      await expect(page.locator('iframe')).toBeHidden({timeout:10000});
      await page.waitForTimeout(550);
      if (phase === 'initial') await expect.poll(() => heading.evaluate(h => h.getBoundingClientRect().top)).toBeLessThan(120);
      else expect(await heading.boundingBox()).toEqual(before);
    } finally { release(); await page.close(); }
  });
}

for (const phase of ['initial', 'laptop', 'narrow', 'inserted', 'focused', 'hovered', 'short article', 'late delivery'] as const) {
  test('a slow sidebar response while reading — ' + phase, async () => {
    const page = await app.context.newPage();
    try {
      await page.setViewportSize(phase === 'laptop' ? { width: 1280, height: 720 } :
        phase === 'narrow' ? { width: 960, height: 720 } : { width: 1920, height: 1080 });
      const url = `http://dailyherald.test:${port}/columns`;
      const src = `http://adserve-one.test:${port}/ads/creative.html?w=300&h=250&brand=Hills&cta=Compare&host=hills.test`;
      await page.route(url, route => route.fulfill({contentType:'text/html', body:`<!doctype html>
        <style>body{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:32px}
          article{height:${phase === 'short article' ? 130 : 1600}px}aside{align-self:start}iframe{border:none}</style>
        <main><article><h1>The evening ferry</h1><p>Bookings open on Tuesday.</p></article></main>
        <aside><div><small>Advertisement</small>
          <iframe title="Advertisement" width="300" height="250" ${phase==='inserted'?'':'src="'+src+'"'}></iframe>
        </div><a href="/ferry">View timetable</a></aside>`}));
      let resume!: () => void;
      const ready = new Promise<void>(resolve => { resume = resolve; });
      await page.route('**/ads/creative.html*', async route => {
        await ready;
        await route.fulfill({contentType:'text/html',body:`<!doctype html><body style="margin:0">
          <a style="display:block;width:300px;height:250px" href="http://seller.test/checkout">Hills walking shoes on sale</a>`});
      });
      await page.goto(url, {waitUntil:'domcontentloaded'});
      const link = page.getByRole('link',{name:'View timetable'});
      const y = () => link.evaluate(e => e.getBoundingClientRect().top);
      const article = page.locator('article');
      const start = await article.boundingBox();
      const before = await y();
      try {
        await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length);
        if (phase === 'focused') await link.focus();
        if (phase === 'hovered') await link.hover();
        await page.waitForTimeout(phase === 'late delivery' ? 3200 : 1650);
        if (phase === 'inserted') await page.locator('iframe').evaluate((e,s) => (e as HTMLIFrameElement).src=s, src);
      } finally { resume(); }
      await expect(page.frameLocator('iframe').locator('a')).toHaveText('Hills walking shoes on sale');
      await expect(page.locator('iframe')).toBeHidden({timeout:10000});
      await page.waitForTimeout(1500);
      if (phase === 'initial' || phase === 'laptop') expect(await y()).toBeLessThan(30);
      else expect(await y()).toEqual(before);
      expect(await article.boundingBox()).toEqual(start);
      if (phase === 'focused') await expect(link).toBeFocused();
      if (phase === 'hovered') expect(await link.evaluate(e => e.matches(':hover'))).toBe(true);
    } finally { await page.close(); }
  });
}

test('reserved-height wrappers, a grid rail and an anchor banner: no holes, no sideways move; reveal and re-hide round trips are exact', async () => {
  const { page, tabId } = await open(`http://courier-holes.test:${port}/regress7/holes.html`);
  const shown0 = await holes(page);
  // Hidden: the reserved top slot and the in-article slot leave no space, the rail's track stays
  // where it was (the article does not move) but holds nothing tall, and the anchor bar is gone.
  expect(shown0.navToH1).toBeLessThanOrEqual(30);
  expect(shown0.midGap).toBeLessThanOrEqual(40);
  expect(shown0.railH).toBeLessThanOrEqual(10);
  expect(shown0.anchorH).toBe(0);
  const x = shown0.storyX;
  // Reveal: every space back exactly as the page had it.
  await reveal(tabId, true);
  await page.waitForTimeout(400);
  const open1 = await holes(page);
  expect(open1.navToH1).toBeGreaterThan(250);
  expect(open1.midGap).toBeGreaterThan(250);
  expect(open1.railH).toBeGreaterThanOrEqual(600);
  expect(open1.storyX).toBe(x);
  // Hide again: the same as before.
  await reveal(tabId, false);
  await page.waitForTimeout(400);
  expect(await holes(page)).toEqual(shown0);
  // Round trip once more.
  await reveal(tabId, true);
  await page.waitForTimeout(400);
  expect(await holes(page)).toEqual(open1);
  // "Not an ad" on the in-article slot brings its own space back, and only that.
  await page.locator('winnow-overlay').getByRole('button', { name: 'Not an ad' }).nth(1).click();
  await reveal(tabId, false);
  await page.waitForTimeout(500);
  const kept = await holes(page);
  const restored = [kept.navToH1 > 250, kept.midGap > 250].filter(Boolean).length;
  expect(restored).toBe(1);
  expect(kept.storyX).toBe(x);
  await page.close();
});

test('an advert that arrives after the reader has started reading keeps its space until it scrolls away', async () => {
  const page = await app.context.newPage();
  await page.setViewportSize({ width: 1920, height: 1080 });
  const u = `http://courier-holes.test:${port}/regress7/holes.html?late=1`;
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  await waitForQuiet(app.sw, tabId, { quietMs: 1200, timeoutMs: 30000 });
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(300);
  const top = await page.evaluate(() => document.querySelector('#headline')!.getBoundingClientRect().top);
  // A new slot arrives above the reading position, in view.
  await page.evaluate((p) => {
    const d = document.createElement('div');
    d.className = 'ad-container';
    d.id = 'late-slot';
    d.innerHTML = `<div class="ad-label">Advertisement</div><div id="div-gpt-ad-late"><iframe src="http://adserve-one.test:${p}/ads/creative.html?w=300&h=250&brand=Late&text=Late%20offer&cta=Go&host=late.test&c=333333" width="300" height="250" scrolling="no" title="Advertisement"></iframe></div>`;
    document.querySelector('#story p')!.after(d);
  }, port);
  await waitForQuiet(app.sw, tabId, { quietMs: 1200, timeoutMs: 30000 });
  const state = await page.evaluate(() => document.querySelector('#late-slot')!.getAttribute('data-winnow') ?? document.querySelector('#late-slot [data-winnow]')?.getAttribute('data-winnow'));
  expect(['hold', 'hide']).toContain(state);
  // The headline did not jump while the reader was reading.
  expect(Math.abs((await page.evaluate(() => document.querySelector('#headline')!.getBoundingClientRect().top)) - top)).toBeLessThan(2);
  await page.close();
});

// The same measured column can be fixed by the publisher or sized by
// the ad. Only the first is safe to empty after reading has begun.
for (const type of ['fixed', 'intrinsic', 'below', 'footer'] as const) {
  test('late dedicated rail preserves reading position — ' + type, async () => {
    const page = await app.context.newPage();
    const url = 'http://courier-holes.test:' + port + '/late-rail';
    try {
      await page.setViewportSize({ width: 1400, height: 900 });
      await page.route(url, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
        <style>
          #spread {display:grid;grid-template-columns:minmax(0,1fr) ${type === 'intrinsic' ? 'auto' : '300px'};gap:20px}
          aside {align-self:start} iframe {border:none;display:block} #mount {min-height:250px}
          article {min-height:${type === 'footer' ? 80 : 600}px}
        </style>
        <div id="spread"><main><article><h1>Shipping forecast</h1><p>Service updates for the west coast.</p></article></main>
          <aside><div id="mount"><iframe width="300" height="250" title="Advertisement"></iframe></div>
          ${type === 'below' ? '<a href="/forecast">Read tomorrow’s forecast</a>' : ''}</aside></div>
        ${type === 'footer' ? '<footer>Maritime safety bulletin</footer>' : ''}` }));
      const creative = 'http://adserve-one.test/creative';
      await page.route(creative, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
        <body style="margin:0"><a href="http://seller.test/checkout" style="display:block;width:300px;height:250px">
        <img width="300" height="200" alt="Raincoat" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='200'%3E%3Crect width='300' height='200' fill='teal'/%3E%3C/svg%3E">Shop now</a>` }));
      await page.goto(url);
      const positions = () => page.locator('h1,p,a,footer').evaluateAll(nodes => nodes.map(el => {
        const b = el.getBoundingClientRect();
        return [b.x, b.y, b.width, b.height];
      }));
      await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length);
      await page.waitForTimeout(1800);
      const before = await positions();
      await expect(page.locator('iframe')).toBeVisible();
      await page.locator('iframe').evaluate((el, src) => { (el as HTMLIFrameElement).src = src; }, creative);
      await expect.poll(() => page.frames().some(frame => frame.url() === creative)).toBe(true);
      await expect(page.locator('iframe')).toBeHidden();
      await page.waitForTimeout(1450);
      expect(await positions()).toEqual(before);
      const height = await page.locator('aside').evaluate(el => el.getBoundingClientRect().height);
      if (type === 'fixed') expect(height).toBe(0);
      else expect(height).toBeGreaterThanOrEqual(250);
    } finally { await page.close(); }
  });
}

for (const placement of ['stacked rail', 'late stack on scroll', 'above the reader']) {
  test('preserve reading position for frames ' + placement, async () => {
    const page = await app.context.newPage();
    const url = 'http://courier-holes.test:' + port + '/flow';
    const rail = placement !== 'above the reader';
    const late = placement === 'late stack on scroll';
    const slot = '<div class="ad-slot"><iframe width="300" height="250" title="Advertisement"></iframe></div>';
    const story = '<article>' + '<p>Weather updates for the west coast</p>'.repeat(80) + '</article>';
    try {
      await page.setViewportSize({ width: 1360, height: 900 });
      await page.route(url, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
        <style>body{margin:0;overflow-anchor:none} iframe{border:none;display:block}
          main{display:grid;grid-template-columns:1fr 320px} p{height:60px;margin:0}</style>
        ${rail ? '<main>' + story + '<aside>' + slot.repeat(3) + '<a href="/more">More news</a>' +
          '<p>Travel bulletin</p>'.repeat(12) + '</aside></main>' : slot + story}` }));
      await page.route('http://merchant-frame.test/**', route => route.fulfill({ contentType: 'text/html', body: `
        <body style="margin:0"><a href="http://seller.test/offer" style="display:block;width:300px;height:250px">
        <img width="300" height="200" alt="Raincoat" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='200'%3E%3Crect width='300' height='200' fill='blue'/%3E%3C/svg%3E">Shop now</a>` }));
      await page.goto(url);
      await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length);
      if (late) await page.waitForTimeout(1800);
      if (!rail) {
        await page.waitForTimeout(1800);
        await page.mouse.wheel(0, 640);
        await page.waitForFunction(() => scrollY >= 600);
      }
      const target = page.locator(rail ? 'aside a' : 'article p:nth-child(9)');
      const top = () => target.evaluate(el => el.getBoundingClientRect().top);
      const before = await top();
      await page.locator('iframe').evaluateAll(nodes => nodes.forEach((node, i) => {
        (node as HTMLIFrameElement).src = 'http://merchant-frame.test/creative?item=' + i;
      }));
      await expect(page.locator('iframe:visible')).toHaveCount(0, { timeout: 8000 });
      await page.waitForTimeout(1100);
      if (late) {
        expect(await top()).toBe(before);
        const storyTop = () => page.locator('article').evaluate(el => el.getBoundingClientRect().top + scrollY);
        const article = await storyTop();
        await page.mouse.wheel(0, 650);
        await page.waitForFunction(() => scrollY >= 600);
        await page.waitForTimeout(300);
        expect(await storyTop()).toBe(article);
        expect(before - await top() - await page.evaluate(() => scrollY)).toBeLessThanOrEqual(250);
      } else if (rail) {
        expect(before - await top()).toBeLessThanOrEqual(250);
        await expect(target).toBeVisible();
      } else {
        expect(await top()).toBe(before);
        expect(await page.evaluate(() => scrollY)).toBeLessThan(600);
      }
    } finally { await page.close(); }
  });
}
