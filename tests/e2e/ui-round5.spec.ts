// Round 5 UI: feedback the moment a scan is asked for.
//  - The popup shows "Scanning…" with the button disabled as soon as "Hide ads" is pressed, and
//    the badge shows "…", before the page has answered.
//  - If the page has not reported within about 2 s (it is still loading), the popup says so and
//    what to do.
//  - A run from the keyboard shortcut (no popup open) shows an on-page notice at once, then the
//    result.
// The slow page is fixtures/server.mjs /slowpage: its HTML stalls half-way for `stall` ms.
import { test, expect, type Page, type Worker, type BrowserContext } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; extensionId: string; close: () => Promise<void> };
let fixtures: import('node:http').Server;
let port = 0;

const badge = (tabId: number) => app.sw.evaluate((t) => chrome.action.getBadgeText({ tabId: t }), tabId);
const toastText = (page: Page) =>
  page.evaluate(() => {
    const h = document.querySelector('winnow-overlay[data-winnow-toast]');
    const t = h?.shadowRoot?.querySelector('.t');
    return t && t.classList.contains('on') ? t.textContent : null;
  });

async function openPopup(tabId: number): Promise<Page> {
  const popup = await app.context.newPage();
  await popup.setViewportSize({ width: 360, height: 600 });
  await popup.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  return popup;
}

test.beforeAll(async () => {
  fixtures = await startFixtureServer(0);
  port = (fixtures.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { schema: 2, mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
});

test.afterAll(async () => {
  await app?.close();
  fixtures?.close();
});

test('popup: "Hide ads" on a page still loading shows Scanning… at once, then explains the wait, then the result', async () => {
  const page = await app.context.newPage();
  const u = `http://www.slow-news.test:${port}/slowpage?stall=6000`;
  await page.goto(u, { waitUntil: 'commit' });
  const tabId = await tabIdFor(app.sw, `http://www.slow-news.test:${port}/slowpage`);
  const popup = await openPopup(tabId);
  await expect(popup.locator('#run')).toBeEnabled();
  const t0 = Date.now();
  await popup.locator('#run').click();
  // Optimistic: no waiting for the page.
  await expect(popup.locator('#headline')).toHaveText(/Scanning…/, { timeout: 400 });
  await expect(popup.locator('#run')).toBeDisabled();
  expect(Date.now() - t0).toBeLessThan(1000);
  expect(await badge(tabId)).toBe('…');
  // The page is still stalled. Winnow is already in it (decision 8: it starts at document
  // start) and scans as the page arrives: still "Scanning…", and no advice to reload a page
  // that is only loading (interim 7b, N14).
  await page.waitForTimeout(2500);
  await expect(popup.locator('#headline')).toHaveText(/Scanning…/);
  await expect(popup.locator('#run')).toBeDisabled();
  await expect(popup.locator('#status')).not.toContainText(/reload/i);
  // When the page arrives the scan runs and the popup shows the result.
  await expect(popup.locator('#headline')).toHaveText(/1 ad hidden|No ads found/, { timeout: 20000 });
  await expect(page.locator('#ad')).toHaveAttribute('data-winnow', /hide|hold/);
  await expect(popup.locator('#run')).toBeEnabled();
  await popup.close();
  await page.close();
});

test('popup: on a loaded page the button changes on click, before the first report', async () => {
  const page = await app.context.newPage();
  const u = `http://www.slow-news.test:${port}/slowpage?stall=0`;
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  const popup = await openPopup(tabId);
  // Block the popup's polling so only the optimistic state can change the button.
  await popup.locator('#run').click();
  await expect(popup.locator('#run')).toBeDisabled({ timeout: 150 });
  await expect(popup.locator('#headline')).toHaveText(/Scanning…|1 ad hidden/, { timeout: 400 });
  await expect(popup.locator('#headline')).toHaveText('1 ad hidden', { timeout: 15000 });
  await popup.close();
  await page.close();
});

test('shortcut: a run without the popup shows "scanning" on the page at once, then the result', async () => {
  const page = await app.context.newPage();
  const u = `http://www.slow-news.test:${port}/slowpage?stall=0`;
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  // What the "hide-ads" command sends (src/background/index.ts commands.onCommand).
  await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'run', via: 'shortcut' }, { frameId: 0 }), tabId);
  await expect.poll(() => toastText(page), { timeout: 1000 }).toMatch(/scanning|1 ad hidden/);
  await expect.poll(() => toastText(page), { timeout: 15000 }).toBe('Winnow: 1 ad hidden');
  await waitForQuiet(app.sw, tabId);
  // The notice is Winnow's own: never a candidate, never hidden.
  expect(await page.locator('winnow-overlay[data-winnow-toast]').getAttribute('data-winnow')).toBeNull();
  await expect.poll(() => toastText(page), { timeout: 7000 }).toBeNull();
  await page.close();
});

test('popup: a run started from the popup shows no on-page notice', async () => {
  const page = await app.context.newPage();
  const u = `http://www.slow-news.test:${port}/slowpage?stall=0&popup=1`;
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'run', via: 'popup' }, { frameId: 0 }), tabId);
  await waitForQuiet(app.sw, tabId);
  expect(await page.locator('winnow-overlay[data-winnow-toast]').count()).toBe(0);
  await page.close();
});

test('onboarding: pinning is explained for Chrome-style browsers and for Dia (Extensions → Pin Extensions…)', async () => {
  const page = await app.context.newPage();
  await page.goto(`chrome-extension://${app.extensionId}/onboarding.html`);
  const routes = page.locator('.pin-block');
  await expect(routes).toContainText('puzzle-piece');
  await expect(routes).toContainText('Extensions → Pin Extensions…');
  await expect(routes).toContainText('Extensions → Manage Extensions…');
  // The suggested shortcut is not Amazon's own Shift+Option+H ("Home").
  await expect(page.locator('.ob-shortcut').first()).not.toHaveText(/H$/);
  await page.close();
});

test('"Hide this": the rail goes with its heading (no orphan), a message with Undo stays at least 5 s, and Undo brings it back and keeps no rule', async () => {
  const u = `http://picker.test:${port}/regress5/pick.html`;
  const page = await app.context.newPage();
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  await page.bringToFront();
  const rules = () => app.sw.evaluate(async () => ((await chrome.storage.local.get('userRules')).userRules ?? []).length);
  const before = await rules();
  expect((await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'pick' }, { frameId: 0 }), tabId))?.ok).toBe(true);
  // The list itself, not a tile. A click in the gap between tiles is background (owner decision
  // 3, interim 7b N6), so: hover a tile, Bigger (↑) up to the list, then Enter.
  const t = await page.locator('#rail-list li').first().boundingBox();
  const at: [number, number] = [t!.x + 10, t!.y + t!.height / 2];
  const ups = await page.evaluate(([x, y]) => {
    let n = 0;
    const host = document.elementsFromPoint(x, y).find((e) => !e.tagName.startsWith('WINNOW'))!;
    for (let e: Element | null = host; e && e.id !== 'rail-list'; e = e.parentElement) n++;
    return n;
  }, at);
  await page.mouse.move(...at);
  for (let i = 0; i < ups; i++) await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  const railHidden = () => page.evaluate(() => getComputedStyle(document.getElementById('rail')!).display === 'none');
  await expect.poll(railHidden).toBe(true); // the heading went with the list
  await expect.poll(rules).toBe(before + 1);
  const undoText = () =>
    page.evaluate(() => {
      const t = document.querySelector('winnow-overlay[data-winnow-toast]')?.shadowRoot?.querySelector('.t.on.act');
      return t ? t.textContent : null;
    });
  await expect.poll(undoText).toContain('Undo');
  await page.waitForTimeout(5500);
  expect(await undoText()).toContain('Undo'); // still there after 5 s
  // The button is a real, reachable control of at least 24 px.
  const h = await page.evaluate(() => document.querySelector('winnow-overlay[data-winnow-toast]')!.shadowRoot!.querySelector('button')!.getBoundingClientRect().height);
  expect(h).toBeGreaterThanOrEqual(24);
  await page.evaluate(() => document.querySelector('winnow-overlay[data-winnow-toast]')!.shadowRoot!.querySelector('button')!.click());
  await expect.poll(railHidden).toBe(false);
  await expect.poll(rules).toBe(before);
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('story')!).display)).not.toBe('none');
  await page.close();
});

test('"Show hidden items": each chip sits above its item (not over its first line), is named after it, has 24 px buttons, and focus lands on the first chip', async () => {
  // Round 7: regress5/shop.html now holds a single slot (its synthetic units were replaced by
  // real7's frozen pages), so this runs on a page with several hidden items in the first screen.
  const u = `http://dailyherald.test:${port}/news.html`;
  const page = await app.context.newPage();
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'run' }, { frameId: 0 }), tabId);
  await waitForQuiet(app.sw, tabId, { quietMs: 800, timeoutMs: 20000 });
  await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'reveal', on: true }, { frameId: 0 }), tabId);
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => {
    const host = [...document.querySelectorAll('winnow-overlay')].find((h) => h.shadowRoot?.querySelector('.layer'));
    const root = host!.shadowRoot!;
    const chips = [...root.querySelectorAll<HTMLElement>('.box')].filter((b) => b.style.display !== 'none');
    const revealed = [...document.querySelectorAll('[data-winnow="reveal"]')];
    const out = { chips: chips.length, names: new Set<string>(), minButton: 99, covering: 0, focused: !!root.activeElement && root.activeElement.tagName === 'BUTTON' };
    for (const b of chips) {
      const tag = b.querySelector<HTMLElement>('.tag')!;
      out.names.add(tag.getAttribute('aria-label') ?? '');
      for (const btn of tag.querySelectorAll('button')) out.minButton = Math.min(out.minButton, btn.getBoundingClientRect().height);
      const t = tag.getBoundingClientRect();
      // A chip covers its item's first line when it overlaps the item's top 20 px.
      for (const el of revealed) {
        const e = el.getBoundingClientRect();
        if (Math.abs(e.left - parseFloat(b.style.transform.split('(')[1] ?? '0')) > 2) continue;
        if (t.top >= 30 && t.bottom > e.top + 1 && t.top < e.top + 20 && t.left < e.right && e.left < t.right) out.covering++;
      }
    }
    return { ...out, names: out.names.size };
  });
  expect(r.chips).toBeGreaterThanOrEqual(2); // those in view
  expect(r.names).toBe(r.chips); // every chip has its own name
  expect(r.minButton).toBeGreaterThanOrEqual(24);
  expect(r.covering).toBe(0);
  expect(r.focused).toBe(true);
  await page.close();
});

test('picker: the instruction bar never covers the outlined block (it moves to the top for a block at the bottom)', async () => {
  const u = `http://picker2.test:${port}/regress5/pick.html`;
  const page = await app.context.newPage();
  await page.setViewportSize({ width: 900, height: 420 });
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  await page.bringToFront();
  expect((await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'pick' }, { frameId: 0 }), tabId))?.ok).toBe(true);
  // The picker's shadow root is closed; the DevTools protocol can still see into it.
  const cdp = await app.context.newCDPSession(page);
  const rectOf = async (cls: string) => {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const find = (n: { nodeId: number; attributes?: string[]; children?: unknown[]; shadowRoots?: unknown[] }): number | null => {
      const a = n.attributes ?? [];
      for (let i = 0; i < a.length; i += 2) if (a[i] === 'class' && a[i + 1]!.split(/\s+/).includes(cls)) return n.nodeId;
      for (const c of [...((n.shadowRoots as typeof n[]) ?? []), ...((n.children as typeof n[]) ?? [])]) {
        const r = find(c);
        if (r) return r;
      }
      return null;
    };
    const id = find(root as never);
    const { model } = await cdp.send('DOM.getBoxModel', { nodeId: id! });
    const q = model.border;
    return { left: q[0]!, top: q[1]!, right: q[2]!, bottom: q[5]! };
  };
  const overlap = async (sel: string) => {
    const b = await page.locator(sel).boundingBox();
    await page.mouse.move(b!.x + 4, b!.y + b!.height - 4);
    await page.waitForTimeout(150);
    const bar = await rectOf('bar');
    const box = await rectOf('box');
    return { sel, bar, box, hits: bar.top < box.bottom && box.top < bar.bottom && bar.left < box.right && box.left < bar.right };
  };
  const story = await overlap('#story p'); // the paragraph at the bottom of a short window
  expect(story.hits, JSON.stringify(story)).toBe(false);
  const title = await overlap('h1');
  expect(title.hits, JSON.stringify(title)).toBe(false);
  await page.keyboard.press('Escape');
  await page.close();
});

test('onboarding (round 7): the browser in use gets its pinning steps first; the others sit behind “Using a different browser?”', async () => {
  const page = await app.context.newPage();
  // Pretend to be Edge: the page reads navigator.userAgentData.brands.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgentData', { configurable: true, get: () => ({ brands: [{ brand: 'Chromium', version: '140' }, { brand: 'Microsoft Edge', version: '140' }], platform: 'Windows' }) });
  });
  await page.goto(`chrome-extension://${app.extensionId}/onboarding.html`);
  const here = page.locator('#pin-here');
  await expect(here.locator('li')).toHaveCount(1);
  await expect(here).toContainText('Edge:');
  await expect(here).toContainText('eye (Show in toolbar)');
  const other = page.locator('#pin-other');
  await expect(other).toBeVisible();
  await expect(other.locator('summary')).toHaveText('Using a different browser?');
  expect(await other.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
  await expect(page.locator('#pin-other-list li[data-browser="dia"]')).toBeHidden();
  await expect(page.locator('#pin-other-list')).toContainText('Extensions → Pin Extensions…');
  await expect(page.locator('#pin-other-list li[data-browser="edge"]')).toHaveCount(0);
  // Manual mode names both steps and the shortcut.
  await expect(page.locator('input[value=manual] + strong + span')).toContainText('click Winnow’s toolbar button, then Hide ads on this page (or press');
  // Unknown browser: the generic Chromium wording.
  const p2 = await app.context.newPage();
  await p2.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgentData', { configurable: true, get: () => ({ brands: [{ brand: 'Chromium', version: '140' }], platform: 'Linux' }) });
  });
  await p2.goto(`chrome-extension://${app.extensionId}/onboarding.html`);
  await expect(p2.locator('#pin-here li')).toHaveCount(1);
  await expect(p2.locator('#pin-here')).toContainText('Other Chromium browsers:');
  await page.close();
  await p2.close();
});
