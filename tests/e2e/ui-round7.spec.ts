// Round 7 UI (tester's real-Chrome pass, reviews/astra-chrome-b):
//  - a group whose every item was hidden takes its heading and wrapper with it, and they come
//    back with "Show hidden items" and when one item is marked "Not an ad";
//  - reveal chips are not drawn for items under the page's own dialog, nor over the dialog;
//  - the shortcut's notice shows text within 200 ms, keeps the result at least 3 s, and is on
//    top of the page's own fixed bars; the popup acknowledges a click within 200 ms.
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
  await configure(app.sw, { schema: 2, mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => {
  await app?.close();
  fixtures?.close();
});

const run = (tabId: number, via?: string) => app.sw.evaluate(([t, v]) => chrome.tabs.sendMessage(t as number, { type: 'run', ...(v ? { via: v } : {}) }, { frameId: 0 }), [tabId, via] as const);
const reveal = (tabId: number, on: boolean) => app.sw.evaluate(([t, o]) => chrome.tabs.sendMessage(t as number, { type: 'reveal', on: o }, { frameId: 0 }), [tabId, on] as const);
const shown = (page: Page, sel: string) => page.locator(sel).evaluate((e) => getComputedStyle(e).display !== 'none' && (e as HTMLElement).getClientRects().length > 0);

async function openPartnerRows(host: string): Promise<{ page: Page; tabId: number }> {
  const u = `http://${host}:${port}/regress7/partner-rows.html`;
  const page = await app.context.newPage();
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  await run(tabId);
  await waitForQuiet(app.sw, tabId, { quietMs: 800, timeoutMs: 20000 });
  await page.waitForTimeout(400);
  return { page, tabId };
}

test('a "Partner content" row whose every card is hidden loses its heading too; reveal and "Not an ad" bring it back', async () => {
  const { page, tabId } = await openPartnerRows('www.courier-news.test');
  for (const z of ['#partners-1', '#partners-2']) {
    // Hidden card by card or as one row of paid cards: either way none is left showing.
    for (const c of await page.locator(`${z} .card`).all()) expect(await shown(page, `${z} .card >> nth=${await c.evaluate((e) => [...e.parentElement!.children].indexOf(e))}`)).toBe(false);
    expect(await shown(page, `${z} .partner-head`)).toBe(false);
    expect(await shown(page, z)).toBe(false);
  }
  // The paper's own sections are untouched.
  for (const s of ['#top-stories', '#more-news', '#opinion']) {
    expect(await shown(page, s)).toBe(true);
    expect(await page.locator(`${s} [data-winnow="hide"]`).count()).toBe(0);
  }
  // "Show hidden items": headings back with their cards.
  await reveal(tabId, true);
  await page.waitForTimeout(400);
  expect(await shown(page, '#partners-1 .partner-head')).toBe(true);
  // "Not an ad" on one card (the chip's primary button): that row's heading stays once hidden again.
  await reveal(tabId, false);
  await page.waitForTimeout(400);
  expect(await shown(page, '#partners-1 .partner-head')).toBe(false);
  await reveal(tabId, true);
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const host = [...document.querySelectorAll('winnow-overlay')].find((h) => h.shadowRoot?.querySelector('.layer'))!;
    const first = document.querySelector('#partners-1 .card')!.getBoundingClientRect();
    // The chip of the hidden item that holds the first card (the card, or its whole row).
    for (const b of host.shadowRoot!.querySelectorAll<HTMLElement>('.box')) {
      const m = /translate\((-?\d+)px, (-?\d+)px\)/.exec(b.style.transform);
      const x = Number(m?.[1]), y = Number(m?.[2]), w = parseFloat(b.style.width), h = parseFloat(b.style.height);
      if (m && x <= first.left + 2 && y <= first.top + 2 && x + w >= first.right - 2 && y + h >= first.bottom - 2 && h < 400) {
        b.querySelector<HTMLButtonElement>('button.primary')!.click();
        return;
      }
    }
    throw new Error('no chip for the first partner card');
  });
  await reveal(tabId, false);
  await page.waitForTimeout(500);
  expect(await shown(page, '#partners-1 .card >> nth=0')).toBe(true);
  expect(await shown(page, '#partners-1 .partner-head')).toBe(true);
  expect(await shown(page, '#partners-2 .partner-head')).toBe(false);
  await page.close();
});

test('reveal chips: none for items under the page’s own modal, none drawn over the modal', async () => {
  const { page, tabId } = await openPartnerRows('www.courier-modal.test');
  await page.evaluate(() => document.querySelector('#partners-1')!.scrollIntoView({ block: 'center' }));
  await reveal(tabId, true);
  await page.waitForTimeout(500);
  const chips = () =>
    page.evaluate(() => {
      const host = [...document.querySelectorAll('winnow-overlay')].find((h) => h.shadowRoot?.querySelector('.layer'))!;
      return [...host.shadowRoot!.querySelectorAll<HTMLElement>('.box')].filter((b) => b.style.display !== 'none').map((b) => b.querySelector('.tag')!.getBoundingClientRect().toJSON() as DOMRect);
    });
  expect((await chips()).length).toBeGreaterThan(0);
  // The site opens its membership offer: a dimmed backdrop over the page and a dialog.
  await page.evaluate(() => {
    const back = document.createElement('div');
    back.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:1000';
    const dlg = document.createElement('div');
    dlg.id = 'offer';
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.style.cssText = 'position:fixed;left:50%;top:50%;width:520px;height:360px;margin:-180px 0 0 -260px;background:#fff;z-index:1001;padding:24px';
    dlg.textContent = 'Become a member: unlimited access for £1';
    document.body.append(back, dlg);
  });
  await page.waitForTimeout(1000); // chips are placed again at least every 700 ms
  const after = await chips();
  const dlg = await page.locator('#offer').boundingBox();
  for (const t of after) expect(t.left < dlg!.x + dlg!.width && dlg!.x < t.right && t.top < dlg!.y + dlg!.height && dlg!.y < t.bottom).toBe(false);
  expect(after.length).toBe(0); // every revealed card is under the backdrop
  // The dialog closes: the chips come back.
  await page.evaluate(() => {
    document.querySelector('#offer')!.previousElementSibling!.remove();
    document.querySelector('#offer')!.remove();
  });
  await page.waitForTimeout(1000);
  expect((await chips()).length).toBeGreaterThan(0);
  await page.close();
});

test('shortcut notice: text within 200 ms, the result stays at least 3 s, and nothing of the page covers it', async () => {
  const u = `http://www.courier-toast.test:${port}/regress7/partner-rows.html`;
  const page = await app.context.newPage();
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  const t0 = Date.now();
  await run(tabId, 'shortcut');
  // Visible text, read from the page (not the DOM alone): the notice is on top at its centre.
  const visible = () =>
    page.evaluate(() => {
      const host = document.querySelector('winnow-overlay[data-winnow-toast]');
      const t = host?.shadowRoot?.querySelector<HTMLElement>('.t');
      if (!t || !t.classList.contains('on') || getComputedStyle(t).opacity === '0') return null;
      // In the browser's top layer, nothing of the page (its z-index 2147483647 bottom bar
      // included) can paint over it.
      return t.matches(':popover-open') ? t.textContent : 'not in the top layer';
    });
  await expect.poll(visible, { timeout: 200, intervals: [20] }).toMatch(/^Winnow: scanning…$|^Winnow: \d+ ads? hidden$/);
  expect(Date.now() - t0).toBeLessThan(1000);
  await expect.poll(visible, { timeout: 20000 }).toMatch(/^Winnow: \d+ ads hidden$/);
  const shownAt = Date.now();
  await expect.poll(visible, { timeout: 10000, intervals: [100] }).toBeNull();
  expect(Date.now() - shownAt).toBeGreaterThanOrEqual(3000);
  await page.close();
});

test('popup: pressing "Hide ads on this page" changes the popup’s text within 200 ms', async () => {
  const u = `http://www.courier-popup.test:${port}/regress7/partner-rows.html`;
  const page = await app.context.newPage();
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  const popup = await app.context.newPage();
  await popup.setViewportSize({ width: 360, height: 600 });
  await popup.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await expect(popup.locator('#run')).toHaveText('Hide ads on this page');
  const t0 = Date.now();
  await popup.locator('#run').click();
  await expect(popup.locator('#headline')).toHaveText(/Scanning…|\d+ ads? hidden/, { timeout: 200 });
  expect(Date.now() - t0).toBeLessThan(600);
  await expect(popup.locator('#headline')).toHaveText(/\d+ ads hidden/, { timeout: 20000 });
  await popup.close();
  await page.close();
});
