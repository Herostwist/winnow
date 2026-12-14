// End-to-end regressions for the round 4 UI fixes: the popup on pages Winnow can't run on
// (after the same tab showed an ordinary page), empty ad slots counted apart, the confidence
// slider by keyboard, the picker by keyboard, "Hide this" rules in manual mode (N11), and a
// status live region that doesn't chatter.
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
const badge = (tabId: number) => app.sw.evaluate((t) => chrome.action.getBadgeText({ tabId: t }), tabId);
const hiddenCount = (page: Page) => page.locator('[data-winnow="hide"],[data-winnow="hold"]').count();
const hideRules = () => app.sw.evaluate(async () => ((await chrome.storage.local.get('userRules')).userRules ?? []).filter((r: { action: string }) => r.action === 'hide').length);

async function openPopup(tabId: number): Promise<Page> {
  const popup = await app.context.newPage();
  await popup.setViewportSize({ width: 360, height: 600 });
  await popup.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  return popup;
}

/** The popup's compact "can't run here" state: no count, no host, no site actions. */
async function expectUnavailable(popup: Page): Promise<void> {
  await expect(popup.locator('#headline')).toHaveText('Not available on this page');
  await expect(popup.locator('#host')).toHaveText('This page');
  for (const sel of ['#site-h', '#site-toggle', '#always', '#run', '#reveal', '#pick']) await expect(popup.locator(sel), sel).toBeHidden();
  const text = await popup.evaluate(() => document.body.innerText);
  expect(text).not.toMatch(/hidden|No ads found|\.test/);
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
  await app.sw.evaluate(() => chrome.storage.local.remove('userRules'));
  await configure(app.sw, { mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: false, debug: true, threshold: 0.7, labelLog: false, backend: { kind: 'server', hybrid: false, server: { baseUrl: mockUrl, model: 'mock-small', timeoutMs: 10000 } } }, '');
});

test('popup: a tab reused for chrome://extensions, the new-tab page or a PDF shows "Not available", not the old page’s count', async () => {
  const page = await app.context.newPage();
  const u = url('findit', 'search.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  expect(Number(await badge(tabId))).toBeGreaterThan(0);

  // A same-document change (hash) is not a new page: the count stands.
  await page.evaluate(() => (location.hash = 'results'));
  let popup = await openPopup(tabId);
  await expect(popup.locator('#headline')).toContainText(/ads? hidden/);
  await popup.close();

  // The same tab goes to a browser page: the browser gives the extension no URL for it.
  await page.goto('chrome://extensions');
  popup = await openPopup(tabId);
  await expectUnavailable(popup);
  expect(await badge(tabId)).toBe('');
  await popup.close();

  await page.goto('chrome://newtab').catch(() => undefined);
  popup = await openPopup(tabId);
  await expectUnavailable(popup);
  await popup.close();

  // Back to an ordinary page, hide something, then a PDF on the same site: no content script
  // ever reports there.
  await page.goto(u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  expect(Number(await badge(tabId))).toBeGreaterThan(0);
  await page.goto(url('findit', 'doc.pdf')).catch(() => undefined); // the viewer may abort the navigation promise
  await expect.poll(() => app.sw.evaluate(async (t) => (await chrome.tabs.get(t)).status, tabId)).toBe('complete');
  popup = await openPopup(tabId);
  await expectUnavailable(popup);
  await expect.poll(() => badge(tabId)).toBe('');
  await popup.close();
  await page.close();
});

test('empty ad slots are counted apart from filled adverts (popup, reveal tags); the badge shows the total', async () => {
  const page = await app.context.newPage();
  const u = url('greenleaf', 'emptyslot.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  const st = await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }), tabId);
  expect(st.hidden).toBe(2);
  expect(st.empty).toBe(1);
  expect(await badge(tabId)).toBe('2');
  const popup = await openPopup(tabId);
  await expect(popup.locator('#headline')).toHaveText('1 ad hidden · 1 empty ad slot');
  await expect(popup.locator('#reveal')).toContainText('Show hidden items (2)');
  await popup.click('#reveal');
  const overlay = page.locator('winnow-overlay');
  await expect(overlay.getByText('Empty ad slot', { exact: true })).toHaveCount(1);
  await expect(overlay.getByText(/^Ad: (labelled “|advert frame|sponsored links|looks like an advert)/)).toHaveCount(1);
  await popup.click('#reveal'); // hide them again
  await popup.close();
  await page.close();
});

test('settings: the server confidence slider changed by keyboard (Home, arrows, End) is saved and survives a reload', async () => {
  const opts = await app.context.newPage();
  await opts.goto(`chrome-extension://${app.extensionId}/options.html#behaviour`);
  const slider = opts.locator('#threshold');
  await expect(slider).toBeVisible();
  await slider.focus();
  await opts.keyboard.press('Home');
  for (let i = 0; i < 7; i++) await opts.keyboard.press('ArrowRight');
  await expect(opts.locator('#threshold-value')).toHaveText('95%');
  await opts.reload();
  await expect(opts.locator('#threshold-value')).toHaveText('95%');
  expect(await opts.locator('#threshold').inputValue()).toBe('0.95');
  expect((await app.sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings)).threshold).toBe(0.95);
  // And down again with End/Home, leaving the field by Tab (blur saves too).
  await opts.locator('#threshold').focus();
  await opts.keyboard.press('Home');
  await opts.keyboard.press('ArrowRight');
  await opts.keyboard.press('Tab');
  await expect.poll(async () => (await app.sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings)).threshold).toBe(0.65);
  await opts.reload();
  await expect(opts.locator('#threshold-value')).toHaveText('65%');
  await opts.close();
});

test('settings page uses the width of a 1360 px window', async () => {
  const opts = await app.context.newPage();
  await opts.setViewportSize({ width: 1360, height: 900 });
  await opts.goto(`chrome-extension://${app.extensionId}/options.html`);
  const main = (await opts.locator('main').boundingBox())!;
  const nav = (await opts.locator('.sidenav').boundingBox())!;
  expect(main.width).toBeGreaterThanOrEqual(880);
  // Centred as one block: similar margins either side.
  const left = nav.x;
  const right = 1360 - (main.x + main.width);
  expect(Math.abs(left - right)).toBeLessThan(80);
  await opts.close();
});

test('picker by keyboard alone (Esc cancels; Tab moves; Enter hides); "Hide this" rules then apply in manual mode before Hide ads, but not on a "Never run on" site', async () => {
  const page = await app.context.newPage();
  const u = url('dailyherald', 'news.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await page.evaluate(() => {
    (window as unknown as { clicks: number }).clicks = 0;
    document.addEventListener('click', () => (window as unknown as { clicks: number }).clicks++);
  });
  const pick = () => app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'pick' }, { frameId: 0 }), tabId);
  await page.bringToFront();

  // Esc cancels without hiding anything.
  expect((await pick())?.ok).toBe(true);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  expect(await hideRules()).toBe(0);
  expect(await hiddenCount(page)).toBe(0);

  // The picker starts on a block; → moves to another; Enter hides it. No pointer at all.
  // (Round 7: Tab moves between the bar's own buttons; the arrows move between blocks.)
  expect((await pick())?.ok).toBe(true);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect.poll(hideRules).toBe(1);
  await expect.poll(() => hiddenCount(page)).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as unknown as { clicks: number }).clicks)).toBe(0);

  // N11: after a reload in manual mode, the rule applies at once, with no "Hide ads" and no model.
  await page.reload();
  await expect.poll(() => hiddenCount(page)).toBeGreaterThan(0);
  expect(await mockRequests()).toHaveLength(0);
  const popup = await openPopup(tabId);
  await expect(popup.locator('#headline')).toContainText('hidden by you');
  await popup.close();

  // "Never run on" turns everything off, including the user's own rules.
  await configure(app.sw, { neverRun: ['dailyherald.test'] });
  await page.reload();
  await page.waitForTimeout(1200);
  expect(await hiddenCount(page)).toBe(0);
  await page.close();
});

test('popup: screen readers hear state changes only, not every progress tick of a slow scan', async () => {
  await mockConfig({ delayMs: 400 });
  const page = await app.context.newPage();
  const u = url('findit', 'search.html');
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  const popup = await openPopup(tabId);
  await expect(popup.locator('#headline')).toContainText('Ready');
  expect(await popup.locator('#status').getAttribute('aria-live')).toBeNull();
  await popup.evaluate(() => {
    const w = window as unknown as { said: string[] };
    w.said = [];
    const a = document.getElementById('announce')!;
    new MutationObserver(() => w.said.push(a.textContent ?? '')).observe(a, { childList: true, characterData: true, subtree: true });
  });
  await popup.click('#run');
  await expect(popup.locator('#detail')).toContainText('page parts checked');
  await expect(popup.locator('#headline')).toHaveText(/^\d+ ads? hidden/, { timeout: 30000 });
  const said = await popup.evaluate(() => (window as unknown as { said: string[] }).said);
  expect(said.some((s) => /page parts checked/.test(s)), said.join(' | ')).toBe(false);
  expect(said.length, said.join(' | ')).toBeLessThanOrEqual(3);
  expect(said.at(-1)).toMatch(/ads? hidden/);
  await popup.close();
  await page.close();
});

test('closing Settings during a slow reply keeps the last keyboard threshold', async () => {
  const opts = await app.context.newPage();
  try {
    const url = `chrome-extension://${app.extensionId}/options.html#behaviour`;
    await opts.goto(url);
    await expect(opts.locator('#threshold-value')).toHaveText('70%');
    // A real write is dispatched immediately. Delay only its receipt by
    // this page, just like a slow broadcast to another tab.
    await opts.evaluate(() => {
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      Object.assign(chrome.runtime, {sendMessage: async (msg: {type: string}) => {
        const result = await send(msg);
        if (msg.type === 'settingsChanged' || msg.type === 'setThreshold') {
          await new Promise(resolve => setTimeout(resolve, 4000));
        }
        return result;
      }});
    });
    const stored = () => app.sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.threshold);
    const slider = opts.locator('#threshold');
    await slider.press('Home');
    await expect.poll(stored).toBe(0.6);
    await slider.press('End');
    await expect(opts.locator('#threshold-value')).toHaveText('95%');
    await opts.close();
    await expect.poll(stored, {timeout:3500}).toBe(0.95);
    const next = await app.context.newPage();
    try {
      await next.goto(url);
      await expect(next.locator('#threshold-value')).toHaveText('95%');
    } finally { await next.close(); }
  } finally { if (!opts.isClosed()) await opts.close(); }
});
