// End-to-end tests: the real extension in Playwright's Chromium, against the
// synthetic fixture sites and a deterministic mock model server.
import { test, expect, type Page, type Worker, type BrowserContext } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { startMockServer } from '../../scripts/mock-server.mjs';
import { configure, launchWithExtension, runOnTab, scrollThrough, tabIdFor, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; extensionId: string; close: () => Promise<void> };
let fixtures: import('node:http').Server;
let mock: { server: import('node:http').Server; state: Record<string, unknown> };
let port = 0;
let mockUrl = '';

const url = (host: string, file: string) => `http://${host}.test:${port}/${file}`;

async function mockConfig(cfg: Record<string, unknown>) {
  await fetch(`${mockUrl.replace('/v1', '')}/__config`, { method: 'POST', body: JSON.stringify(cfg) });
}
async function mockRequests(): Promise<{ messages: { role: string; content: string }[] }[]> {
  return (await fetch(`${mockUrl.replace('/v1', '')}/__requests`)).json();
}
/** Visible = rendered with size and not visibility:hidden. */
async function visible(page: Page, name: string): Promise<boolean> {
  return page.evaluate((n) => {
    const el = document.querySelector(`[gt-name="${n}"]`);
    if (!el) throw new Error(`no fixture element ${n}`);
    const hiddenBy = (e: Element | null): boolean => {
      for (let x = e; x; x = x.parentElement) {
        const cs = getComputedStyle(x);
        if (cs.display === 'none' || cs.visibility === 'hidden') return true;
      }
      return false;
    };
    // The region may be the gt element or a tight descendant/ancestor of it.
    const inner = [...el.querySelectorAll('[data-winnow="hide"],[data-winnow="hold"]')];
    return !hiddenBy(el) && !inner.some((i) => i.getBoundingClientRect().width * i.getBoundingClientRect().height > 0.5 * el.getBoundingClientRect().width * el.getBoundingClientRect().height);
  }, name);
}
async function badge(tabId: number) {
  return app.sw.evaluate((t) => chrome.action.getBadgeText({ tabId: t }), tabId);
}


test.beforeAll(async () => {
  fixtures = await startFixtureServer(0);
  port = (fixtures.address() as { port: number }).port;
  mock = await startMockServer(0);
  mockUrl = `http://127.0.0.1:${(mock.server.address() as { port: number }).port}/v1`;
  app = await launchWithExtension({ headless: true });
});

test.afterAll(async () => {
  await app?.close();
  fixtures?.close();
  mock?.server.close();
});

test.beforeEach(async () => {
  await mockConfig({ reset: true, delayMs: 30, apiKey: '', fail: null, models: ['mock-small', 'mock-large'] });
  await configure(app.sw, { mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: false, debug: true, threshold: 0.7, labelLog: false, backend: { server: { baseUrl: mockUrl, model: 'mock-small', timeoutMs: 10000 } } }, '');
});

test('manual mode: nothing happens until Hide ads, then ads are hidden and content stays', async () => {
  const page = await app.context.newPage();
  const u = url('dailyherald', 'news.html');
  await page.goto(u);
  await page.waitForTimeout(1500);
  expect(await mockRequests()).toHaveLength(0);
  expect(await page.locator('[data-winnow]').count()).toBe(0);

  const tabId = await tabIdFor(app.sw, u);
  expect(await runOnTab(app.sw, u)).toBe(true);
  await waitForQuiet(app.sw, tabId);
  for (const ad of ['leaderboard', 'in-article-mpu', 'native-widget', 'sidebar-mpu', 'sticky-footer']) expect(await visible(page, ad), ad).toBe(false);
  for (const neg of ['site-nav', 'newsletter-form', 'related-articles', 'cookie-dialog', 'comments', 'most-read']) expect(await visible(page, neg), neg).toBe(true);
  // A user-triggered run collapses hidden regions at once: no blank holes.
  expect(await page.locator('[data-winnow="hold"]').count()).toBe(0);
  expect(await page.locator('[data-winnow="hide"]').count()).toBeGreaterThanOrEqual(5);
  expect(Number(await badge(tabId))).toBeGreaterThanOrEqual(5);
  await page.close();
});

test('the toolbar count and tooltip clear when the tab commits to the next page, not when that page reports', async () => {
  // Tester (Chrome): after "3 hidden" on one site, the next site's tab still read
  // "Winnow — 3 hidden" 1.6 s later. A slow next page makes the gap measurable: its content
  // script (document_idle) can't say anything for seconds after the navigation commits.
  await configure(app.sw, { mode: 'auto' });
  const page = await app.context.newPage();
  const u = url('dailyherald', 'news.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  expect(Number(await badge(tabId))).toBeGreaterThan(0);
  const title = () => app.sw.evaluate((t) => chrome.action.getTitle({ tabId: t }), tabId);
  expect(await title()).toMatch(/hidden/);
  for (const next of [url('wikifacts', 'slowpage?stall=6000'), url('dailyherald', 'slowpage?stall=6000')]) {
    if (next.includes('dailyherald')) {
      await page.goto(u);
      await waitForQuiet(app.sw, tabId);
      expect(Number(await badge(tabId)), 'same site, before').toBeGreaterThan(0);
    }
    const t0 = Date.now();
    await page.goto(next, { waitUntil: 'commit' });
    // Cleared within a moment of the commit, long before the slow page could report.
    await expect.poll(() => badge(tabId), { timeout: 1000, intervals: [50] }).toBe('');
    await expect.poll(title, { timeout: 1000, intervals: [50] }).not.toMatch(/\d+ hidden/);
    expect(Date.now() - t0, next).toBeLessThan(4000);
  }
  await page.close();
});

test('requests carry no URLs with query strings and no form values', async () => {
  const page = await app.context.newPage();
  const u = url('dailyherald', 'news.html');
  await page.goto(u);
  await page.fill('.newsletter input', 'secret-email@example.test');
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, await tabIdFor(app.sw, u));
  const reqs = await mockRequests();
  expect(reqs.length).toBeGreaterThan(0);
  const all = JSON.stringify(reqs);
  expect(all).not.toContain('utm_');
  expect(all).not.toContain('click_id');
  expect(all).not.toContain('secret-email');
  expect(all).not.toMatch(/https?:\/\//);
  await page.close();
});

test('automatic mode scans after load, including lazy-loaded slots', async () => {
  await configure(app.sw, { mode: 'auto' });
  const page = await app.context.newPage();
  const u = url('dailyherald', 'news.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await scrollThrough(page);
  await waitForQuiet(app.sw, tabId);
  expect(await visible(page, 'leaderboard')).toBe(false);
  expect(await visible(page, 'lazy-skyscraper')).toBe(false);
  await page.close();
});

// Round 7 (tester, Dia): an advert hidden before the reader has touched the page collapses at
// once, in the same frame, so it leaves no hole. Space is held only under a reader who is already
// scrolling or clicking (holes.spec.ts, "a late ad after engagement"), and collapses later.
test('automatic mode collapses adverts in view before the reader engages: no holds, no holes', async () => {
  await configure(app.sw, { mode: 'auto' });
  const page = await app.context.newPage();
  const u = url('dailyherald', 'news.html');
  // Record when each visible gap was reserved, distinguishing early
  // collapse regressions from responses received after the layout window.
  await page.addInitScript(() => {
    const times = new WeakMap<Element, number>();
    Object.assign(window,{holdTimes:times});
    new MutationObserver(rs => {
      for (const {target} of rs) if (target instanceof Element &&
        target.getAttribute('data-winnow') === 'hold' && !times.has(target)) times.set(target,performance.now());
    }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-winnow']});
  });
  await page.goto(u);
  await waitForQuiet(app.sw, await tabIdFor(app.sw, u));
  expect(await page.locator('[data-winnow="hide"]').count()).toBeGreaterThan(0);
  const held = await page.locator('[data-winnow="hold"]').evaluateAll(nodes => nodes.map(n => {
    const {x,y,width,height} = n.getBoundingClientRect();
    const heldAt = (window as unknown as {holdTimes: WeakMap<Element,number>}).holdTimes.get(n);
    return {unit:n.closest('[gt-name]')?.getAttribute('gt-name'), x,y,width,height,heldAt,
      firstPaint:performance.getEntriesByName('first-contentful-paint')[0]?.startTime, checked:performance.now()};
  }));
  expect(held).toEqual([]);
  await page.close();
});

test('"Never run on" excludes a site completely; it wins over "Always run on"', async () => {
  await configure(app.sw, { mode: 'auto', neverRun: ['dailyherald.test'], alwaysRun: ['*.dailyherald.test', 'dailyherald.test'] });
  const page = await app.context.newPage();
  const u = url('dailyherald', 'news.html');
  await page.goto(u);
  await page.waitForTimeout(2000);
  await runOnTab(app.sw, u); // even an explicit run does nothing
  await page.waitForTimeout(800);
  expect(await mockRequests()).toHaveLength(0);
  expect(await page.locator('[data-winnow]').count()).toBe(0);
  await page.close();
});

test('"Always run on" makes a site automatic in manual mode', async () => {
  await configure(app.sw, { mode: 'manual', alwaysRun: ['pebbleblog.test'] });
  const page = await app.context.newPage();
  const u = url('pebbleblog', 'blog.html');
  await page.goto(u);
  await waitForQuiet(app.sw, await tabIdFor(app.sw, u));
  // Round 7: the run is shown by the captioned sidebar advert going (the invented "Ad" text
  // advert is checked in its own test below, expected to fail until g5).
  expect(await visible(page, 'sidebar-image-ad')).toBe(false);
  expect(await visible(page, 'video-player')).toBe(true);
  expect(await visible(page, 'author-box')).toBe(true);
  await page.close();
});

test('"Always run on": the in-content text advert labelled "Ad" goes too', async () => {
  await configure(app.sw, { mode: 'manual', alwaysRun: ['pebbleblog.test'] });
  const page = await app.context.newPage();
  const u = url('pebbleblog', 'blog.html');
  await page.goto(u);
  await waitForQuiet(app.sw, await tabIdFor(app.sw, u));
  expect(await visible(page, 'text-ad')).toBe(false);
  await page.close();
});

test('popup: pause and resume this site edits the rules', async () => {
  const page = await app.context.newPage();
  const u = url('findit', 'search.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  const popup = await app.context.newPage();
  await popup.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await expect(popup.locator('#headline')).toContainText('Ready');
  await popup.click('#site-toggle');
  await expect(popup.locator('#headline')).toContainText('Paused on this site');
  const s1 = await app.sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
  expect(s1.neverRun).toContain('findit.test');
  await popup.click('#run'); // "Resume on this site"
  await expect(popup.locator('#headline')).toContainText('Ready');
  const s2 = await app.sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
  expect(s2.neverRun).not.toContain('findit.test');
  // Hide ads from the popup button.
  await popup.click('#run');
  await expect(popup.locator('#headline')).toContainText(/ads? hidden/, { timeout: 20000 });
  expect(await visible(page, 'sponsored-result-1')).toBe(false);
  expect(await visible(page, 'organic-1')).toBe(true);
  // Show hidden items, then "Not an ad" on one of them.
  await popup.click('#reveal');
  await expect(page.locator('[data-winnow="reveal"]').first()).toBeVisible();
  expect(await visible(page, 'sponsored-result-1')).toBe(true);
  await page.bringToFront();
  const notAd = page.locator('winnow-overlay').getByRole('button', { name: 'Not an ad' }).first();
  await notAd.click();
  await popup.click('#reveal'); // hide them again
  await page.waitForTimeout(400);
  const stillHidden = await page.locator('[data-winnow="hide"],[data-winnow="hold"]').count();
  expect(stillHidden).toBe(3); // 4 ads minus the one marked "Not an ad"
  await popup.close();
  await page.close();
});

test('popup: "Run automatically here" saves the new value and starts a scan (tester issue 3)', async () => {
  const page = await app.context.newPage();
  const u = url('findit', 'search.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  const popup = await app.context.newPage();
  await popup.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await expect(popup.locator('#headline')).toContainText('Ready');
  await expect(popup.locator('#always')).not.toBeChecked();
  await popup.locator('#always').check({ force: true }); // the switch's styled track covers the input
  await expect.poll(async () => (await app.sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings)).alwaysRun).toContain('findit.test');
  await expect(popup.locator('#always')).toBeChecked();
  await expect(popup.locator('#headline')).toContainText(/ads? hidden/, { timeout: 20000 });
  // And off again.
  await popup.locator('#always').uncheck({ force: true });
  await expect.poll(async () => (await app.sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings)).alwaysRun).not.toContain('findit.test');
  await expect(popup.locator('#always')).not.toBeChecked();
  // Re-opened, the popup shows the saved state.
  await popup.reload();
  await expect(popup.locator('#always')).not.toBeChecked();
  await popup.close();
  await page.close();
});

test('popup: compact state on pages Winnow cannot run on, without the extension id', async () => {
  const page = await app.context.newPage();
  await page.goto(`chrome-extension://${app.extensionId}/options.html`);
  const tabId = await tabIdFor(app.sw, `chrome-extension://${app.extensionId}/options.html`);
  const popup = await app.context.newPage();
  await popup.setViewportSize({ width: 360, height: 600 });
  await popup.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await expect(popup.locator('#headline')).toContainText('Not available on this page');
  expect(await popup.evaluate(() => document.body.textContent)).not.toContain(app.extensionId);
  await expect(popup.locator('#site-h')).toBeHidden();
  await expect(popup.locator('#run')).toBeHidden();
  const overflow = await popup.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
  await popup.close();
  await page.close();
});

test('onboarding: Finish keeps the tab open and says what happens next', async () => {
  const page = await app.context.newPage();
  await page.goto(`chrome-extension://${app.extensionId}/onboarding.html`);
  await page.click('#ob-done');
  await expect(page.locator('#ob-finish')).toContainText('All set');
  await expect(page.locator('#ob-done')).toHaveText('Close this tab');
  expect(page.isClosed()).toBe(false);
  await page.close();
});

test('highlight-only mode outlines with verdict and confidence instead of hiding', async () => {
  await configure(app.sw, { mode: 'auto', highlightOnly: true });
  const page = await app.context.newPage();
  const u = url('marketsquare', 'shop.html');
  await page.goto(u);
  await waitForQuiet(app.sw, await tabIdFor(app.sw, u));
  expect(await page.locator('[data-winnow="hide"],[data-winnow="hold"]').count()).toBe(0);
  expect(await page.locator('[data-winnow="mark"]').count()).toBeGreaterThanOrEqual(3);
  expect(await visible(page, 'sponsored-product-1')).toBe(true);
  await expect(page.locator('winnow-overlay').getByText(/^Would hide: labelled “Sponsored”$/).first()).toBeVisible();
  await page.close();
});

test('dynamic content: infinite-scroll posts are judged as they arrive', async () => {
  await configure(app.sw, { mode: 'auto' });
  const page = await app.context.newPage();
  const u = url('chatterbox', 'feed.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  expect(await visible(page, 'promoted-post-1')).toBe(false);
  expect(await page.locator('[gt-name="promoted-post-2"]').count()).toBe(0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.locator('[gt-name="promoted-post-2"]')).toHaveCount(1);
  await expect.poll(() => visible(page, 'promoted-post-2'), { timeout: 15000 }).toBe(false);
  expect(await visible(page, 'post-kim')).toBe(true);
  expect(await visible(page, 'composer')).toBe(true);
  await page.close();
});

test('SPA navigation re-scans the new view; recycled nodes are re-judged', async () => {
  await configure(app.sw, { mode: 'auto' });
  const page = await app.context.newPage();
  const u = url('tidewater', 'spa.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  expect(await visible(page, 'home-sponsored-story')).toBe(false);
  // Recycle the sponsored node into an organic story: it must come back.
  await page.evaluate(() => (window as unknown as { recycleSponsored: () => boolean }).recycleSponsored());
  await expect.poll(() => visible(page, 'home-recycled-story'), { timeout: 15000 }).toBe(true);
  // Client-side navigation to another view.
  await page.click('a[data-route=science]');
  await expect(page).toHaveURL(/section=science/);
  await expect.poll(() => visible(page, 'science-banner'), { timeout: 15000 }).toBe(false);
  await expect.poll(() => visible(page, 'science-promoted'), { timeout: 15000 }).toBe(false);
  expect(await visible(page, 'science-story-1')).toBe(true);
  await page.close();
});

test('video page: the captioned ad slot and the sponsored card go; the player and "Up next" stay', async () => {
  const page = await app.context.newPage();
  const u = url('streamline', 'video.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  expect(await visible(page, 'companion-ad')).toBe(false);
  expect(await visible(page, 'sponsored-video-card')).toBe(false);
  for (const n of ['video-player', 'channel-bar', 'description', 'comments', 'upnext-1', 'upnext-2', 'upnext-3', 'upnext-4', 'upnext-5']) expect(await visible(page, n), n).toBe(true);
  await page.close();
});

test('invalid model output leaves everything visible and reports an error', async () => {
  await mockConfig({ fail: 'garbage' });
  const page = await app.context.newPage();
  const u = url('streamline', 'video.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await expect
    .poll(async () => (await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }), tabId))?.phase, { timeout: 15000 })
    .toBe('error');
  expect(await page.locator('[data-winnow="hide"],[data-winnow="hold"]').count()).toBe(0);
  await expect.poll(() => badge(tabId)).toBe('!');
  await page.close();
});

test('one region that keeps failing never stops the rest of the page (it stays visible and is reported)', async () => {
  await mockConfig({ garbleMatch: 'StrideMax' }); // every answer about regions mentioning StrideMax is garbage
  const page = await app.context.newPage();
  const u = url('findit', 'search.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  const st = await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }), tabId);
  expect(st.phase).toBe('done');
  expect(st.failed).toBeGreaterThan(0);
  expect(st.errorCode).toBe('bad-output');
  // The failing ad stays visible; the other sponsored results are still judged and hidden.
  expect(await visible(page, 'sponsored-result-1')).toBe(true);
  expect(await visible(page, 'sponsored-products')).toBe(true); // also mentions StrideMax
  for (const n of ['sponsored-result-2', 'sponsored-result-bottom']) expect(await visible(page, n), n).toBe(false);
  await page.close();
});

test('unreachable server: popup explains and offers settings', async () => {
  await configure(app.sw, { backend: { server: { baseUrl: 'http://127.0.0.1:9/v1', model: 'mock-small', timeoutMs: 5000 } } });
  const page = await app.context.newPage();
  const u = url('streamline', 'video.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  const popup = await app.context.newPage();
  await popup.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await popup.click('#run');
  await expect(popup.locator('#headline')).toContainText('Model server unreachable', { timeout: 20000 });
  await expect(popup.locator('#fix')).toBeVisible();
  expect(await page.locator('[data-winnow="hide"],[data-winnow="hold"]').count()).toBe(0);
  await popup.close();
  await page.close();
});

test('options: connection test distinguishes auth failure, missing model and success', async () => {
  const opts = await app.context.newPage();
  await opts.goto(`chrome-extension://${app.extensionId}/options.html#model`);
  await mockConfig({ apiKey: 'right-key' });
  await opts.fill('#api-key', 'wrong-key');
  await opts.locator('#api-key').blur();
  await opts.click('#test');
  await expect(opts.locator('#test-result')).toContainText('Authentication failed');
  await opts.fill('#api-key', 'right-key');
  await opts.locator('#api-key').blur();
  await configure(app.sw, { backend: { server: { baseUrl: mockUrl, model: 'not-there', timeoutMs: 10000 } } });
  await opts.click('#test');
  await expect(opts.locator('#test-result')).toContainText('Model missing');
  await opts.click('#model-refresh');
  await opts.selectOption('#model-select', 'mock-small');
  await opts.click('#test');
  await expect(opts.locator('#test-result')).toContainText('Working');
  // The key is stored locally, never in sync storage.
  const sync = await app.sw.evaluate(() => chrome.storage.sync.get(null));
  expect(JSON.stringify(sync)).not.toContain('right-key');
  await opts.close();
});

test('options: pattern validation and the live URL tester', async () => {
  const opts = await app.context.newPage();
  await opts.goto(`chrome-extension://${app.extensionId}/options.html#sites`);
  await opts.fill('#never-input', 'ex*mple.com');
  await opts.locator('#never-input').press('Enter');
  await expect(opts.locator('#never-err')).toContainText('whole name part');
  await opts.fill('#never-input', 'https://Shop.Example.com/cart?x=1');
  await opts.locator('#never-input').press('Enter');
  await expect(opts.locator('#never-list .chip')).toContainText('shop.example.com');
  await opts.fill('#always-input', '*.example.com');
  await opts.locator('#always-input').press('Enter');
  await opts.fill('#tester-input', 'https://shop.example.com/a');
  await expect(opts.locator('#tester-out')).toContainText('never runs');
  await opts.fill('#tester-input', 'news.example.com');
  await expect(opts.locator('#tester-out')).toContainText('runs automatically (matches “*.example.com”');
  await opts.fill('#tester-input', 'example.com');
  await expect(opts.locator('#tester-out')).toContainText('no rule matches');
  await opts.close();
});

test('options: site rules say what a valid entry is, and a save note goes when the list changes', async () => {
  const opts = await app.context.newPage();
  await opts.goto(`chrome-extension://${app.extensionId}/options.html#sites`);
  // Tester (Chrome): "http://" said "Empty pattern".
  await opts.fill('#always-input', 'http://');
  await opts.locator('#always-input').press('Enter');
  await expect(opts.locator('#always-err')).toHaveText('Enter a site, like example.com or *.example.com');
  await expect(opts.locator('#always-input')).toHaveAttribute('aria-invalid', 'true');
  // A path is dropped and the note says so after saving…
  await opts.fill('#always-input', 'example.org/news/*');
  await opts.locator('#always-input').press('Enter');
  // "Added example.org." already names the saved form; no "Saved as" repeat (interim 7b, M11 nit).
  await expect(opts.locator('#always-err')).toContainText('Added example.org.');
  await expect(opts.locator('#always-err')).not.toContainText('Saved as');
  await expect(opts.locator('#always-err')).toContainText('Paths are ignored');
  // …but once that rule is removed the note no longer describes anything: it goes.
  await opts.getByRole('button', { name: 'Remove example.org' }).click();
  await expect(opts.locator('#always-list .chip')).toHaveCount(0);
  await expect(opts.locator('#always-err')).toHaveText('');
  await expect(opts.locator('#always-input')).not.toHaveAttribute('aria-invalid', 'true');
  await opts.close();
});

test('options: warns when the model server is not on this computer', async () => {
  const opts = await app.context.newPage();
  await opts.goto(`chrome-extension://${app.extensionId}/options.html#model`);
  const original = await opts.inputValue('#base-url');
  await expect(opts.locator('#base-url-warn')).toBeHidden();
  await opts.fill('#base-url', 'http://192.168.1.20:8000/v1');
  await opts.locator('#base-url').press('Tab');
  await expect(opts.locator('#base-url-warn')).toContainText('192.168.1.20, which is not this computer, over unencrypted http');
  await opts.fill('#base-url', original);
  await opts.locator('#base-url').press('Tab');
  await expect(opts.locator('#base-url-warn')).toBeHidden();
  await opts.close();
});

test('label log records verdicts and corrections, exports JSONL', async () => {
  await configure(app.sw, { mode: 'auto', labelLog: true });
  const page = await app.context.newPage();
  const u = url('pebbleblog', 'blog.html');
  await page.goto(u);
  await waitForQuiet(app.sw, await tabIdFor(app.sw, u));
  const opts = await app.context.newPage();
  await opts.goto(`chrome-extension://${app.extensionId}/options.html#data`);
  await expect(opts.locator('#labellog-count')).toContainText(/On · [1-9]\d* records?/);
  const [download] = await Promise.all([opts.waitForEvent('download'), opts.click('#export')]);
  const text = await (await download.createReadStream()).toArray();
  const lines = Buffer.concat(text).toString('utf8').trim().split('\n').map((l) => JSON.parse(l));
  expect(lines.length).toBeGreaterThan(0);
  expect(lines[0]).toHaveProperty('descriptor.kind');
  expect(lines.some((l) => l.verdict === 'ad')).toBe(true);
  // M7: the final outcome, the rule and its reason are recorded next to the raw verdict.
  const hiddenOnes = lines.filter((l) => l.hidden);
  expect(hiddenOnes.length).toBeGreaterThan(0);
  for (const l of hiddenOnes) {
    expect(l.decision).toBe('hide');
    expect(l.rule).toMatch(/^P\d|L1|merged/);
    expect(typeof l.reason).toBe('string');
  }
  opts.on('dialog', (d) => d.accept());
  await opts.click('#clear');
  await expect(opts.locator('#labellog-count')).toContainText('0 records');
  await opts.close();
  await page.close();
});

test('M3: every region is judged in its own request (verdicts cannot depend on batch order)', async () => {
  const page = await app.context.newPage();
  const u = url('findit', 'search.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  const reqs = await mockRequests();
  const judged = reqs.filter((r) => r.messages?.some((m) => m.role === 'user' && /<<<REGION/.test(m.content)));
  expect(judged.length).toBeGreaterThan(0);
  for (const r of judged) {
    const user = r.messages.find((m) => m.role === 'user')!.content;
    expect(user.match(/^#\S+ kind=/gm)?.length, user).toBe(1);
  }
  await page.close();
});

test('M4/M6/shadow DOM: live budget is reported, headings of earlier blocks are not context, open shadow roots are scanned', async () => {
  await configure(app.sw, { maxCandidates: 40 });
  const page = await app.context.newPage();
  const u = url('regress', 'regress.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  const st = await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }), tabId);
  // The live budget (40) holds what is in flight or shown; kept regions far from the reader
  // give their place back (M3), so the page is not reported as limited for long, and the
  // regions tracked stay within the hard cap (hidden ones up to 2 × the budget).
  expect(typeof st.limited).toBe('boolean');
  expect(st.candidates).toBeLessThanOrEqual(80);
  // Scrolling on frees budget as earlier regions are settled; later ads still get hidden.
  await scrollThrough(page, 150);
  await waitForQuiet(app.sw, tabId);
  // Shadow DOM ad hidden (the host collapses or the inner card is hidden).
  const shadowHidden = await page.evaluate(() => {
    const host = document.getElementById('shadow-host')!;
    const card = host.shadowRoot!.querySelector('.card') as HTMLElement;
    const st = (e: Element) => getComputedStyle(e);
    return st(host).display === 'none' || st(card).display === 'none' || st(card).visibility === 'hidden' || card.getAttribute('data-winnow') === 'hide' || host.getAttribute('data-winnow') === 'hide';
  });
  expect(shadowHidden).toBe(true);
  // M6: the later block's description doesn't borrow the "Sponsored picks" heading.
  const regions = (await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }), tabId)) as { desc: { text: string; context: string; label: unknown } | null }[];
  const later = regions.find((r) => r.desc?.text.includes('gardening guide'));
  if (later) {
    expect(later.desc!.context).not.toMatch(/Sponsored picks/);
    expect(later.desc!.label).toBeNull();
  }
  expect(await visible(page, 'later-block')).toBe(true);
  await configure(app.sw, { maxCandidates: 400 });
  await page.close();
});

test('real model server smoke test (opt-in: WINNOW_E2E_REAL=1)', async () => {
  test.skip(!process.env.WINNOW_E2E_REAL, 'set WINNOW_E2E_REAL=1 (and WINNOW_API_KEY / WINNOW_MODEL) to run');
  const base = process.env.WINNOW_BASE_URL || 'http://127.0.0.1:8000/v1';
  await configure(app.sw, { mode: 'auto', backend: { server: { baseUrl: base, model: process.env.WINNOW_MODEL || '', timeoutMs: 60000 } } }, process.env.WINNOW_API_KEY ?? '');
  const page = await app.context.newPage();
  const u = url('findit', 'search.html');
  await page.goto(u);
  await waitForQuiet(app.sw, await tabIdFor(app.sw, u), { timeoutMs: 120000 });
  expect(await visible(page, 'sponsored-result-1')).toBe(false);
  expect(await visible(page, 'organic-1')).toBe(true);
  await page.close();
});
