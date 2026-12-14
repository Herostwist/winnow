// Round 9, third interim review (reviews/fable-interim7c/report.md), decision A: pop-ups are
// judged by the result. Each test fails on .build-r8d and passes on .build-r9a
// (reviews/r9a-interface-notes.md). Headless, throwaway profiles.
import { test, expect } from '@playwright/test';
import { clearRules, hideRules, notice, open, pick, setup, shown, sleep, ui, usable, type App } from './interim7c-helpers.ts';

let app: App;
let port = 0;
let close: () => Promise<void>;
test.beforeAll(async () => {
  ({ app, port, close } = await setup('manual'));
});
test.afterAll(async () => close?.());

const url = (host: string, q: string) => `http://${host}:${port}/popup.html?${q}`;

/** Open the picker and click the pop-up's box (or the cookie bar). */
async function pickBox(page: import('@playwright/test').Page, tabId: number, sel = '#box') {
  expect((await pick(app, tabId))?.ok).toBe(true);
  const b = (await page.locator(sel).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2 - 40, b.y + 20, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + 25, { steps: 2 });
  await sleep(120);
  await page.mouse.click(b.x + b.width / 2, b.y + 25);
  await sleep(700);
}

// F1: six ways of building a pop-up that r8d left dimmed, dead or unable to scroll. After the
// pick, and on the next visit, the page must scroll and take clicks; v5 (a pseudo-element of
// the page wrapper dims the page, which Winnow cannot remove alone) must be refused instead.
for (const v of ['v8', 'v8b', 'v11', 'v12', 'v9'] as const) {
  test(`F1 (${v}): picking the pop-up leaves a page that scrolls and takes clicks, now and on the next visit`, async () => {
    await clearRules(app);
    const u = url(`pebble-${v}.test`, `v=${v}`);
    const { page, tabId, cdp } = await open(app, u);
    await sleep(400);
    await pickBox(page, tabId);
    await expect.poll(async () => (await ui(cdp)).toast).toMatch(/Hidden\. Winnow will hide this pop-up/);
    expect(await shown(page, '#box')).toBe(false);
    const after = await usable(page);
    expect(after, 'after the pick').toEqual({ scrolls: true, clicks: true, covered: expect.not.stringMatching(/#bd$/) });
    await expect.poll(async () => (await hideRules(app)).length).toBe(1);
    await page.goto('about:blank');
    await page.goto(u, { waitUntil: 'load' });
    await sleep(1200);
    expect(await shown(page, '#box')).toBe(false);
    const next = await usable(page);
    expect(next, 'next visit').toEqual({ scrolls: true, clicks: true, covered: expect.not.stringMatching(/#bd$/) });
    await page.close();
  });
}

test('F1 (v5): a pop-up dimmed by a pseudo-element of the page wrapper is refused, and the page is left as it was', async () => {
  await clearRules(app);
  const { page, tabId, cdp } = await open(app, url('pebble-v5.test', 'v=v5'));
  await sleep(400);
  await pickBox(page, tabId);
  await expect.poll(async () => (await ui(cdp)).toast).toMatch(/Not hidden: Winnow could not remove this pop-up/);
  expect(await shown(page, '#box')).toBe(true);
  expect((await hideRules(app)).length).toBe(0);
  await page.close();
});

test('F2: hiding a cookie bar leaves the site’s transparent message layer alone; the site’s later message shows', async () => {
  await clearRules(app);
  const { page, tabId, cdp } = await open(app, url('pebble-v10.test', 'v=v10'));
  await sleep(400);
  await pickBox(page, tabId, '#cookie');
  const t = (await ui(cdp)).toast;
  expect(t).toMatch(/Hidden\. Winnow will hide this on/);
  expect(t).not.toMatch(/pop-up/);
  expect(await shown(page, '#cookie')).toBe(false);
  expect(await page.locator('#toast-root').getAttribute('data-winnow')).toBeNull();
  await page.locator('#sitebtn').click();
  expect(await shown(page, '#sitetoast')).toBe(true);
  // Next visit: the same.
  await page.reload({ waitUntil: 'load' });
  await sleep(1000);
  expect(await shown(page, '#cookie')).toBe(false);
  expect(await page.locator('#toast-root').getAttribute('data-winnow')).toBeNull();
  await page.close();
});

test('F6: a saved pop-up rule is checked by the result on later visits (site redesigned two ways), and a rule that cannot be applied is reported once, not on every visit', async () => {
  await clearRules(app);
  const host = 'pebble-f6.test';
  const { page, tabId, cdp } = await open(app, url(host, 'v=v2'));
  await sleep(400);
  await pickBox(page, tabId);
  await expect.poll(async () => (await hideRules(app)).length).toBe(1);
  // (b) the backdrop is now an absolutely positioned sibling; (c) scrolling is locked on a wrapper.
  for (const v of ['v8', 'v9']) {
    await page.goto('about:blank');
    await page.goto(url(host, `v=${v}`), { waitUntil: 'load' });
    await sleep(1200);
    const u = await usable(page);
    const boxShown = await shown(page, '#box');
    // Either the rule was applied and the page works, or it was not applied and the user told.
    if (boxShown) expect(await notice(cdp)).toMatch(/was not applied/);
    else expect(u, `rule on ${v}`).toEqual({ scrolls: true, clicks: true, covered: expect.not.stringMatching(/#bd$/) });
  }
  // (a) the backdrop is a pseudo-element of <body>: not applied, told once.
  await page.goto('about:blank');
  await page.goto(url(host, 'v=v4'), { waitUntil: 'load' });
  await expect.poll(() => notice(cdp), { timeout: 4000 }).toMatch(/was not applied/);
  expect(await shown(page, '#box')).toBe(true);
  await page.goto('about:blank');
  await page.goto(url(host, 'v=v4'), { waitUntil: 'load' });
  await sleep(1500);
  expect(await notice(cdp)).not.toMatch(/was not applied/);
  await page.close();
});

test('F7: a rule saved for a pop-up whose wrapper has no size is applied on the next visit', async () => {
  await clearRules(app);
  const u = url('pebble-v12b.test', 'v=v12b');
  const { page, tabId, cdp } = await open(app, u);
  await sleep(400);
  await pickBox(page, tabId);
  await expect.poll(async () => (await ui(cdp)).toast).toMatch(/Hidden\. Winnow will hide this pop-up/);
  await expect.poll(async () => (await hideRules(app)).length).toBe(1);
  await page.goto('about:blank');
  await page.goto(u, { waitUntil: 'load' });
  await sleep(1200);
  expect(await shown(page, '#box')).toBe(false);
  expect(await usable(page)).toEqual({ scrolls: true, clicks: true, covered: expect.not.stringMatching(/#bd$/) });
  await page.close();
});

test('F14: inside a full-screen element the picker outlines and hides one card; the full-screen element is not a pop-up', async () => {
  await clearRules(app);
  const { page, tabId, cdp } = await open(app, `http://pebble-fs.test:${port}/picker.html`);
  await page.evaluate(() => document.getElementById('grid')!.scrollIntoView({ block: 'center' }));
  // Playwright evaluates with transient user activation. Wait for Chromium's real
  // fullscreen transition, without relying on a pointer event during initial layout.
  // The picker below still has to receive and handle a real mouse click in fullscreen.
  await page.evaluate(() => document.getElementById('grid')!.requestFullscreen());
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id ?? null)).toBe('grid');
  expect((await pick(app, tabId))?.ok).toBe(true);
  const c3 = (await page.locator('#c3').boundingBox())!;
  await page.mouse.move(c3.x + c3.width / 2, c3.y + c3.height / 2, { steps: 3 });
  await sleep(150);
  const label = (await ui(cdp)).picker?.label ?? '';
  expect(label).not.toMatch(/^Pop-up/);
  await page.mouse.click(c3.x + c3.width / 2, c3.y + c3.height / 2);
  await sleep(500);
  expect(await shown(page, '#c3')).toBe(false);
  expect(await shown(page, '#c2')).toBe(true);
  expect((await ui(cdp)).toast).not.toMatch(/Not hidden/);
  await page.evaluate(() => document.exitFullscreen().catch(() => undefined));
  await page.close();
});
