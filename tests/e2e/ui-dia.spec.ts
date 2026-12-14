// Round 7, the tester's night session in Dia (reviews/astra-dia-night-1, -2): one test per item.
//  - Welcome page: on a Mac, a browser without Chrome's brand (how Dia reaches the page) gets
//    Dia's complete steps first, side by side with the generic ones, with no disclosure.
//  - Settings > About links back to the welcome page.
//  - Toolbar badge: high-contrast colours both ways round, at most three characters, and a tooltip
//    with the count in words.
//  - Picker: started while focus is in another frame, it takes focus itself and is driven by keys
//    alone (Tab moves, Enter hides; Esc cancels), and again after the window loses and regains focus.
//  - "Not an ad" shows a notice with Undo, and Undo hides the item again and removes the correction;
//    the correction is named as a person would name it.
import { test, expect, type Page, type Worker, type BrowserContext } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure, launchWithExtension, runOnTab, tabIdFor, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; extensionId: string; close: () => Promise<void> };
let fixtures: import('node:http').Server;
let port = 0;

test.beforeAll(async () => {
  fixtures = await startFixtureServer(0);
  port = (fixtures.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true });
  await configure(app.sw, { schema: 2, mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => {
  await app?.close();
  fixtures?.close();
});

const toastText = (page: Page) =>
  page.evaluate(() => {
    const h = document.querySelector('winnow-overlay[data-winnow-toast]');
    const t = h?.shadowRoot?.querySelector('.t');
    return t && t.classList.contains('on') ? t.textContent : null;
  });
const pickedCount = (page: Page) => page.evaluate(() => document.querySelectorAll('[data-winnow="hide"],[data-winnow="hold"]').length);

test('welcome (Dia): on a Mac without Chrome’s brand, Dia’s complete steps come first, side by side, with no disclosure', async () => {
  const page = await app.context.newPage();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgentData', { configurable: true, get: () => ({ brands: [{ brand: 'Chromium', version: '140' }, { brand: 'Not_A Brand', version: '24' }], platform: 'macOS' }) });
  });
  await page.goto(`chrome-extension://${app.extensionId}/onboarding.html`);
  const here = page.locator('#pin-here li');
  await expect(here).toHaveCount(2);
  await expect(here.first()).toHaveAttribute('data-browser', 'dia');
  await expect(here.first()).toContainText('in the macOS menu bar, Extensions → Pin Extensions…, tick Winnow, then Save.');
  await expect(here.nth(1)).toHaveAttribute('data-browser', 'chromium');
  // Side by side on a desktop-width window.
  const [a, b] = [await here.first().boundingBox(), await here.nth(1).boundingBox()];
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(4);
  expect(b!.x).toBeGreaterThan(a!.x + a!.width - 1);
  await expect(page.locator('#pin-other-list li[data-browser="dia"]')).toHaveCount(0);
  await page.close();
});

test('Settings > About: a link back to the welcome page', async () => {
  const page = await app.context.newPage();
  await page.goto(`chrome-extension://${app.extensionId}/options.html#about`);
  const link = page.locator('#about').getByRole('link', { name: 'How to pin and use Winnow' });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/onboarding\.html$/);
  await page.close();
});

test('toolbar badge: high-contrast colours, at most three characters, the count in words in the tooltip', async () => {
  const page = await app.context.newPage();
  const u = `http://dailyherald.test:${port}/news.html`;
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  const b = await app.sw.evaluate(async (t) => ({
    text: await chrome.action.getBadgeText({ tabId: t }),
    bg: await chrome.action.getBadgeBackgroundColor({ tabId: t }),
    fg: await chrome.action.getBadgeTextColor({ tabId: t }),
    title: await chrome.action.getTitle({ tabId: t }),
  }), tabId);
  expect(b.text).toMatch(/^\d{1,2}$|^99\+$/);
  expect(b.fg.slice(0, 3)).toEqual([255, 255, 255]);
  const lum = (c: number[]) => {
    const v = c.slice(0, 3).map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
  };
  expect((lum(b.fg) + 0.05) / (lum(b.bg) + 0.05)).toBeGreaterThanOrEqual(7);
  const n = Number(b.text);
  expect(b.title).toBe(`Winnow — ${n} ${n === 1 ? 'ad' : 'ads'} hidden on this page`);
  await page.close();
});

test('picker: started with focus in another frame, it is driven by keys alone, and again after the window regains focus', async () => {
  const page = await app.context.newPage();
  const u = `http://picker3.test:${port}/regress5/pick.html`;
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  // Focus goes into a cross-origin frame with a text box, as when a page's embed holds focus.
  await page.evaluate((p) => {
    const f = document.createElement('iframe');
    f.src = `http://elsewhere.test:${p}/regress5/pick.html`;
    f.style.cssText = 'width:300px;height:120px';
    document.body.prepend(f);
  }, port);
  const frame = page.frameLocator('iframe');
  await frame.locator('h1').waitFor();
  await frame.locator('body').evaluate((b) => {
    const i = document.createElement('input');
    b.prepend(i);
    i.focus();
  });
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME');
  const start = async () => expect((await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'pick' }, { frameId: 0 }), tabId))?.ok).toBe(true);

  // Esc by keyboard alone ends the picker.
  await start();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('WINNOW-OVERLAY');
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe('WINNOW-OVERLAY');
  expect(await pickedCount(page)).toBe(0);

  // The window loses focus to another window, then comes back: the keys still drive the picker.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await start();
  const other = await app.context.newPage();
  await other.goto('about:blank');
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new FocusEvent('focus')));
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('WINNOW-OVERLAY');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect.poll(() => pickedCount(page)).toBe(1);
  await expect.poll(() => toastText(page)).toMatch(/^Hidden\. Winnow will hide this on picker3\.test for 180 days\./);
  await other.close();
  await page.close();
});

test('"Not an ad": a notice with Undo; Undo hides it again and drops the correction; the correction is named for a person', async () => {
  const page = await app.context.newPage();
  const u = `http://dailyherald.test:${port}/news.html`;
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await runOnTab(app.sw, u);
  await waitForQuiet(app.sw, tabId);
  const before = await pickedCount(page);
  expect(before).toBeGreaterThan(0);
  const rules = () => app.sw.evaluate(async () => (((await chrome.storage.local.get('userRules')).userRules ?? []) as { text: string; action: string; site: string }[]).filter((r) => r.site === 'dailyherald.test'));
  await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'reveal', on: true }, { frameId: 0 }), tabId);
  await page.locator('winnow-overlay').getByRole('button', { name: 'Not an ad' }).first().click();
  await expect.poll(() => toastText(page)).toMatch(/^Kept\. Winnow will leave this alone on dailyherald\.test\.\s*Undo$/);
  await expect.poll(async () => (await rules()).length).toBe(1);
  const text = (await rules())[0]!.text;
  expect(text).toMatch(/^(Ad|[A-Z][a-z ]+) (strip|block|link|item|frame)\b|^Ad frame|^Advert slot, /);
  expect(text.length).toBeLessThanOrEqual(120);
  // Undo: hidden again, no correction left.
  await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'reveal', on: false }, { frameId: 0 }), tabId);
  await page.locator('winnow-overlay[data-winnow-toast]').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await rules()).length).toBe(0);
  await expect.poll(() => pickedCount(page)).toBe(before);
  await page.close();
});
