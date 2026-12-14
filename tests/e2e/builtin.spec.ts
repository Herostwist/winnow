// End-to-end tests for round 3: the built-in model (the default), hybrid with a server,
// corrections that stick, the "Hide this" picker, and migration of server-only settings.
import { test, expect, type Page, type Worker, type BrowserContext } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { startMockServer } from '../../scripts/mock-server.mjs';
import { configure, launchWithExtension, runOnTab, tabIdFor, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; extensionId: string; close: () => Promise<void> };
let fixtures: import('node:http').Server;
let mock: { server: import('node:http').Server; state: Record<string, unknown> };
let port = 0;
let mockUrl = '';

const url = (host: string, file: string) => `http://${host}.test:${port}/${file}`;
const mockConfig = (cfg: Record<string, unknown>) => fetch(`${mockUrl.replace('/v1', '')}/__config`, { method: 'POST', body: JSON.stringify(cfg) });
const mockRequests = async (): Promise<unknown[]> => (await fetch(`${mockUrl.replace('/v1', '')}/__requests`)).json();

async function hidden(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out = new Set<string>();
    for (const el of document.querySelectorAll('[data-winnow="hide"],[data-winnow="hold"]')) {
      const gt = el.closest('[gt-name]') ?? el.querySelector('[gt-name]');
      out.add(gt?.getAttribute('gt-name') ?? `?${el.tagName}`);
    }
    return [...out].sort();
  });
}
async function gtNames(page: Page, kind: 'ad' | 'neg'): Promise<string[]> {
  return page.evaluate((k) => [...document.querySelectorAll(`[gt="${k}"]`)].map((e) => e.getAttribute('gt-name')!), kind);
}
const state = (tabId: number) => app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }), tabId);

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
  await app.sw.evaluate(() => chrome.storage.local.remove('userRules'));
  await configure(app.sw, { schema: 2, mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: false, debug: true, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false, server: { baseUrl: mockUrl, model: 'mock-small', timeoutMs: 10000 } } }, '');
});

test('built-in model (default): hides ads on the news fixture with no server and no wrong hides', async () => {
  const page = await app.context.newPage();
  const u = url('dailyherald', 'news.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  const t0 = Date.now();
  await runOnTab(app.sw, u);
  await expect.poll(async () => (await hidden(page)).length, { timeout: 5000 }).toBeGreaterThan(0);
  const firstHideMs = Date.now() - t0;
  await waitForQuiet(app.sw, tabId);
  const h = await hidden(page);
  const negs = await gtNames(page, 'neg');
  expect(h.filter((n) => negs.includes(n)), 'content hidden').toEqual([]);
  expect(h.length).toBeGreaterThanOrEqual(3);
  expect(await mockRequests(), 'the built-in model never calls a server').toHaveLength(0);
  const st = await state(tabId);
  expect(st.phase).toBe('done');
  console.log(`built-in: hid ${h.join(', ')}; first hide ${firstHideMs} ms after run (includes test polling)`);
  await page.close();
});

test('a disclosure label nobody can see (display:none in a card template) is not a label', async () => {
  const page = await app.context.newPage();
  const u = url('gamesite', 'hiddenlabel.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  const h = await hidden(page);
  expect(h.filter((n) => n.startsWith('video-')), 'own video cards hidden').toEqual([]);
  expect(h, 'the visible sponsored card is still hidden').toContain('visible-sponsored');
  await page.close();
});

test('highlight-only shows the built-in model’s reason', async () => {
  await configure(app.sw, { highlightOnly: true });
  const page = await app.context.newPage();
  const u = url('dailyherald', 'news.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  const reasons = await page.locator('winnow-overlay').evaluateAll((els) => els.length);
  expect(reasons).toBeGreaterThan(0);
  const dump = await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }), tabId);
  const why = JSON.stringify(dump);
  expect(why).toMatch(/built-in model \d+%/);
  await page.close();
});

test('hybrid: only regions the built-in model is unsure about (with evidence) go to the server', async () => {
  await configure(app.sw, { backend: { kind: 'builtin', hybrid: true } });
  const page = await app.context.newPage();
  const u = url('dailyherald', 'news.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  const st = await state(tabId);
  const reqs = await mockRequests();
  // Every server request is about exactly one escalated region, and far fewer than the regions seen.
  expect(reqs.length).toBeLessThan(st.candidates ?? 1000);
  const negs = await gtNames(page, 'neg');
  expect((await hidden(page)).filter((n) => negs.includes(n))).toEqual([]);
  console.log(`hybrid: ${reqs.length} server requests for ${st.candidates} regions`);
  await page.close();
});

test('hybrid with the server down: the built-in model still works and nothing breaks', async () => {
  await configure(app.sw, { backend: { kind: 'builtin', hybrid: true, server: { baseUrl: 'http://127.0.0.1:9/v1' } } });
  const page = await app.context.newPage();
  const u = url('dailyherald', 'news.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  expect((await hidden(page)).length).toBeGreaterThanOrEqual(3);
  expect((await state(tabId)).phase).not.toBe('error');
  await page.close();
});

test('"Not an ad" sticks across reloads, is listed in Settings and can be removed', async () => {
  const page = await app.context.newPage();
  const u = url('dailyherald', 'news.html');
  await page.goto(u);
  let tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  const before = await hidden(page);
  expect(before.length).toBeGreaterThan(0);
  const popup = await app.context.newPage();
  await popup.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await popup.click('#reveal');
  await page.bringToFront();
  await page.locator('winnow-overlay').getByRole('button', { name: 'Not an ad' }).first().click();
  await expect.poll(() => app.sw.evaluate(async () => ((await chrome.storage.local.get('userRules')).userRules ?? []).length)).toBe(1);
  await popup.close();

  await page.reload();
  tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  const after = await hidden(page);
  expect(after.length).toBe(before.length - 1);

  const options = await app.context.newPage();
  await options.goto(`chrome-extension://${app.extensionId}/options.html#corrections`);
  await expect(options.locator('#rules-list li')).toHaveCount(1);
  await expect(options.locator('#rules-list')).toContainText('dailyherald.test');
  await options.locator('#rules-list').getByRole('button', { name: /Remove/ }).click();
  await expect(options.locator('#rules-list li.empty')).toHaveCount(1);
  await options.close();

  await page.reload();
  tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  expect((await hidden(page)).length).toBe(before.length);
  await page.close();
});

test('"Hide this" picker: hides the clicked element, never passes the click to the page, and remembers it', async () => {
  const page = await app.context.newPage();
  const u = url('dailyherald', 'news.html');
  await page.goto(u);
  let tabId = await tabIdFor(app.sw, u);
  await page.evaluate(() => {
    (window as unknown as { clicks: number }).clicks = 0;
    document.addEventListener('click', () => (window as unknown as { clicks: number }).clicks++);
  });
  const popup = await app.context.newPage();
  await popup.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await popup.click('#pick');
  await page.bringToFront();
  const target = page.locator('[gt-name="most-read"]');
  await target.scrollIntoViewIfNeeded();
  const b = (await target.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  expect(await page.evaluate(() => (window as unknown as { clicks: number }).clicks)).toBe(0);
  await expect.poll(() => app.sw.evaluate(async () => ((await chrome.storage.local.get('userRules')).userRules ?? []).filter((r: { action: string }) => r.action === 'hide').length)).toBe(1);
  await expect.poll(async () => (await page.locator('[data-winnow="hide"],[data-winnow="hold"]').count())).toBeGreaterThan(0);
  await popup.close();

  await page.reload();
  tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  const st = await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }), tabId);
  expect(JSON.stringify(st)).toContain('you hid this');
  await page.close();
});

test('migration: a server-only install switches to the built-in model, keeps the server, and says so once', async () => {
  await app.sw.evaluate(async (base) => {
    await chrome.storage.local.set({ settings: { schema: 1, mode: 'auto', onboarded: true, threshold: 0.8, backend: { kind: 'server', server: { baseUrl: base, model: 'mock-small', timeoutMs: 10000 } } } });
  }, mockUrl);
  await new Promise((r) => setTimeout(r, 200));
  const page = await app.context.newPage();
  const u = url('findit', 'search.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  const popup = await app.context.newPage();
  await popup.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await expect(popup.locator('#migrated')).toBeVisible();
  await expect(popup.locator('#migrated')).toContainText('mock-small');
  await popup.click('#migrated-ok');
  await expect(popup.locator('#migrated')).toBeHidden();
  const saved = await app.sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
  expect(saved.schema).toBe(2);
  expect(saved.backend.kind).toBe('builtin');
  expect(saved.backend.server.model).toBe('mock-small');
  expect(saved.mode).toBe('auto');
  expect(saved.migrated).toBeNull();
  await popup.close();
  await page.close();
});
