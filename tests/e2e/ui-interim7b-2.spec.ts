// Second interim review of r7w (Fable, reviews/fable-interim7b/report.md), part 2: the popup,
// counts, saving and scanning (N8, N9/M4, N10, N12, N13, N14, L1, decision 8's early pass).
// Each test fails on .build-r7w and passes on .build-r8a (reviews/dev-round7.md, 8.11).
// Headless, throwaway profiles. Run against another build with WINNOW_DIST=<dir>.
import http from 'node:http';
import { test, expect, type Page, type Worker, type BrowserContext } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; extensionId: string; close: () => Promise<void> };
let fixtures: import('node:http').Server;
let port = 0;
const BASE = { schema: 2, mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } };

test.beforeAll(async () => {
  fixtures = await startFixtureServer(0);
  port = (fixtures.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true });
  await configure(app.sw, BASE, '');
});
test.afterAll(async () => {
  await app?.close();
  fixtures?.close();
});
test.beforeEach(async () => {
  await configure(app.sw, BASE, '');
  await app.sw.evaluate(() => chrome.storage.local.set({ userRules: [] }));
});

const url = (host: string, file: string) => `http://${host}:${port}/${file}`;
const run = (tabId: number) => app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'run' }, { frameId: 0 }), tabId);
const pick = (tabId: number) => app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'pick' }, { frameId: 0 }), tabId);
const getState = (tabId: number) => app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }), tabId) as Promise<{ phase: string; hidden: number; judged: number }>;
const notice = (page: Page) => page.evaluate(() => {
  const t = document.querySelector('winnow-overlay[data-winnow-toast]')?.shadowRoot?.querySelector('.t');
  return t?.classList.contains('on') ? t.textContent : null;
});

async function open(host: string, file: string, width = 1360, height = 900): Promise<{ page: Page; tabId: number }> {
  const u = url(host, file);
  const page = await app.context.newPage();
  await page.setViewportSize({ width, height });
  await page.goto(u, { waitUntil: 'load' });
  return { page, tabId: await tabIdFor(app.sw, u) };
}

async function popupFor(tabId: number, width = 340): Promise<Page> {
  const popup = await app.context.newPage();
  await popup.setViewportSize({ width, height: 900 });
  await popup.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await expect(popup.locator('#headline')).not.toHaveText('Loading…');
  return popup;
}

/** Everything in the popup that sticks out past its right-hand edge. */
const sideways = (popup: Page) => popup.evaluate(() => {
  const de = document.documentElement;
  const out: string[] = [];
  for (const e of document.querySelectorAll('body *')) {
    const b = e.getBoundingClientRect();
    if (b.width && b.right > de.clientWidth + 1) out.push(`${e.tagName.toLowerCase()}#${e.id}.${e.className} right=${Math.round(b.right)}`);
  }
  return { scroll: de.scrollWidth - de.clientWidth, out: out.slice(0, 6) };
});

// ---------------------------------------------------------------- N8: held spaces

test('N8: a space held for a late advert in view does not close while it is in view, and closes once it has left the window', async () => {
  await configure(app.sw, { ...BASE, alwaysRun: ['courier-holes.test'] }, '');
  const { page, tabId } = await open('courier-holes.test', 'regress7/holes.html?late=1', 1920, 1080);
  await waitForQuiet(app.sw, tabId, { quietMs: 1200, timeoutMs: 30000 });
  await page.mouse.move(900, 500);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(400);
  await page.evaluate((p) => {
    const d = document.createElement('div');
    d.className = 'ad-container';
    d.id = 'late-slot';
    d.innerHTML = `<div class="ad-label">Advertisement</div><div id="div-gpt-ad-late"><iframe src="http://adserve-one.test:${p}/ads/creative.html?w=300&h=250&brand=Late&text=Late%20offer&cta=Go&host=late.test&c=333333" width="300" height="250" scrolling="no" title="Advertisement"></iframe></div>`;
    document.querySelector('#story p')!.after(d);
  }, port);
  const state = () => page.evaluate(() => document.querySelector('#late-slot')!.getAttribute('data-winnow') ?? document.querySelector('#late-slot [data-winnow]')?.getAttribute('data-winnow') ?? null);
  await expect.poll(state, { timeout: 15000 }).toBe('hold');
  const below = () => page.evaluate(() => Math.round(document.querySelector('#late-slot')!.nextElementSibling!.getBoundingClientRect().top));
  const before = await below();
  // The reader reads: no input for longer than r7w's 2 s timer. Nothing in view moves.
  await page.waitForTimeout(3500);
  expect(await state()).toBe('hold');
  expect(await below()).toBe(before);
  // Round 9 (F18, revises decision 7): a scroll that leaves it in view does not close it either.
  await page.mouse.wheel(0, 60);
  await page.waitForTimeout(1200);
  expect(await state()).toBe('hold');
  // Out of the window it closes.
  await page.evaluate(() => {
    // The fixture is shorter than the window: give the reader something to scroll on to.
    for (let i = 0; i < 40; i++) document.querySelector('#story')!.append(Object.assign(document.createElement('p'), { textContent: `Further report ${i}: engineers will return to the harbour wall in the spring to finish the last section of the work.` }));
  });
  await page.mouse.wheel(0, 1400);
  await expect.poll(state, { timeout: 5000 }).toBe('hide');
  await page.close();
});

// ---------------------------------------------------------------- N9, M4: popup width and height

test('N9 + M4: no sideways overflow at 300 and 340 px with a long hostname and an "Always run on" rule; a name that fits is not shortened; the migrated notice fits under 560 px', async () => {
  const long = 'the-extremely-long-registrable-domain-name-of-a-newspaper.test';
  const { page, tabId } = await open(long, 'news.html');
  const popup = await popupFor(tabId);
  for (const w of [300, 340]) {
    await popup.setViewportSize({ width: w, height: 900 });
    await popup.reload();
    await expect(popup.locator('#headline')).not.toHaveText('Loading…');
    expect(await sideways(popup), `plain at ${w}px`).toEqual({ scroll: 0, out: [] });
  }
  await popup.click('#always-line .switch');
  await expect(popup.locator('#always')).toBeChecked();
  for (const w of [300, 340]) {
    await popup.setViewportSize({ width: w, height: 900 });
    await popup.reload();
    await expect(popup.locator('#site-rule')).toContainText('Rule:');
    expect(await sideways(popup), `always rule at ${w}px`).toEqual({ scroll: 0, out: [] });
  }
  await configure(app.sw, { migrated: 'from-server' });
  await popup.setViewportSize({ width: 340, height: 900 });
  await popup.reload();
  await expect(popup.locator('#migrated')).toBeVisible();
  expect(await sideways(popup)).toEqual({ scroll: 0, out: [] });
  expect(await popup.evaluate(() => document.body.scrollHeight)).toBeLessThan(560);
  await configure(app.sw, { migrated: null });
  await popup.close();
  await page.close();
  // A short name fits, whole.
  const short = await open('dailyherald.test', 'news.html');
  const p2 = await popupFor(short.tabId);
  await expect(p2.locator('#site-rule')).toHaveText('Uses default mode');
  await expect(p2.locator('#host')).toHaveText('dailyherald.test');
  await p2.close();
  await short.page.close();
});

// ---------------------------------------------------------------- N10: one count per page

test('N10: the same page gives the same count on every load, also on a slow machine; badge and tooltip agree', async () => {
  const u = url('dailyherald.test', 'news.html');
  const page = await app.context.newPage();
  await page.setViewportSize({ width: 1360, height: 900 });
  // A busy machine: answers come in more, smaller batches (r7w then merged a widget on some
  // loads and counted its six items on others).
  const cdp = await app.context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 8 });
  const counts: string[] = [];
  for (let i = 0; i < 4; i++) {
    await page.goto(u, { waitUntil: 'load' });
    const tabId = await tabIdFor(app.sw, u);
    await run(tabId);
    await waitForQuiet(app.sw, tabId, { quietMs: 2000, timeoutMs: 60000 });
    const s = await getState(tabId);
    const badge = await app.sw.evaluate(async (t) => [await chrome.action.getBadgeText({ tabId: t }), await chrome.action.getTitle({ tabId: t })], tabId);
    counts.push(`${s.hidden} hidden / ${s.judged} checked`);
    expect(badge[0]).toBe(String(s.hidden));
    expect(badge[1]).toContain(`${s.hidden} ad`);
  }
  expect(new Set(counts).size, counts.join(', ')).toBe(1);
  await page.close();
});

// ---------------------------------------------------------------- N12: failed saves

test('N12: with the browser’s storage full, a pick, the popup’s site switch and Settings say the change was not saved', async () => {
  // Fill chrome.storage.local to its quota.
  await app.sw.evaluate(async () => {
    const used = await chrome.storage.local.getBytesInUse(null);
    const room = chrome.storage.local.QUOTA_BYTES - used;
    let n = room - 64;
    for (; n > 0; n -= 4096) {
      try {
        await chrome.storage.local.set({ zzFiller: 'x'.repeat(n) });
        break;
      } catch {
        /* a little less */
      }
    }
    // Then the last few kilobytes, halving, so that not even a short site name fits.
    for (let k = 0, size = 4096; size >= 1; ) {
      try {
        await chrome.storage.local.set({ [`zzTop${k++}`]: 'x'.repeat(size) });
      } catch {
        size = Math.floor(size / 2);
      }
    }
  });
  try {
    const { page, tabId } = await open('dailyherald.test', 'news.html');
    expect((await pick(tabId))?.ok).toBe(true);
    const h = (await page.locator('h1, h2').first().boundingBox())!;
    await page.mouse.move(h.x + 10, h.y + h.height / 2);
    await page.mouse.click(h.x + 10, h.y + h.height / 2);
    await expect.poll(() => notice(page)).toMatch(/could not save|not saved/i);
    expect(await notice(page)).not.toMatch(/from now on/);

    const popup = await popupFor(tabId);
    // A change that needs room: "Run automatically here" adds the site to a list.
    await popup.click('#always-line .switch');
    await expect(popup.locator('#status')).toContainText(/Not saved/);
    await expect(popup.locator('#always')).not.toBeChecked();
    await popup.close();

    const opts = await app.context.newPage();
    await opts.goto(`chrome-extension://${app.extensionId}/options.html`);
    const input = opts.locator('form input[type=text], form input:not([type])').first();
    await input.fill('bank.example');
    await input.press('Enter');
    await expect(opts.locator('body')).toContainText(/Not (added|saved)/);
    await expect(opts.locator('body')).not.toContainText('Added bank.example');
    await opts.close();
    await page.close();
  } finally {
    await app.sw.evaluate(async () => chrome.storage.local.remove(Object.keys(await chrome.storage.local.get(null)).filter((k) => k.startsWith('zz'))));
  }
});

// ---------------------------------------------------------------- N13: a silent model server

test('N13: a model server that never answers is reported after about one deadline, and a scan can be stopped', async () => {
  const silent = http.createServer(() => {
    /* accepts, never answers */
  });
  await new Promise<void>((r) => silent.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(silent.address() as { port: number }).port}/v1`;
  try {
    await configure(app.sw, { ...BASE, backend: { kind: 'server', hybrid: false, server: { baseUrl: base, model: 'mock-small', timeoutMs: 2000 } } }, '');
    const { page, tabId } = await open('dailyherald.test', 'news.html');
    const popup = await popupFor(tabId);
    // Stop while scanning.
    await popup.click('#run');
    await expect(popup.locator('#run')).toHaveText('Stop', { timeout: 1500 });
    await expect(popup.locator('#run')).toBeEnabled();
    await popup.click('#run');
    await expect(popup.locator('#headline')).toHaveText(/Stopped/, { timeout: 3000 });
    // Again, left to run: the silence is reported after about one 2 s deadline (r7w: 17 s).
    const t0 = Date.now();
    await popup.click('#run');
    await expect(popup.locator('#status')).toHaveClass(/bad/, { timeout: 6000 });
    expect(Date.now() - t0).toBeLessThan(6000);
    await popup.close();
    await page.close();
  } finally {
    silent.closeAllConnections();
    silent.close();
  }
});

// ---------------------------------------------------------------- N14: a page still loading

test('N14: while a page is still loading the popup does not advise a reload, and Hide ads does not flash "Ready"', async () => {
  await configure(app.sw, { ...BASE, mode: 'auto' }, '');
  const u = url('dailyherald.test', 'slowpage?stall=8000');
  const page = await app.context.newPage();
  await page.goto(u, { waitUntil: 'commit' });
  await page.waitForTimeout(500);
  const tabId = await tabIdFor(app.sw, u);
  const popup = await popupFor(tabId);
  // Read once, as the reader sees it on opening (a retrying assertion would wait the advice out).
  expect(await popup.locator('#status').innerText()).not.toMatch(/Reload/i);
  await popup.close();
  await page.close();

  await configure(app.sw, BASE, '');
  const page2 = await app.context.newPage();
  await page2.goto(u, { waitUntil: 'commit' });
  await page2.waitForTimeout(500);
  const tab2 = await tabIdFor(app.sw, u);
  const p2 = await popupFor(tab2);
  await p2.evaluate(() => {
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
    const h = document.querySelector('#headline')!;
    new MutationObserver(() => seen.push(h.textContent ?? '')).observe(h, { childList: true, characterData: true, subtree: true });
  });
  await p2.click('#run');
  // To the end of the scan, which comes only after the page finishes loading.
  await expect(p2.locator('#headline')).toHaveText(/hidden|No ads/, { timeout: 20000 });
  const seen = await p2.evaluate(() => (window as unknown as { seen: string[] }).seen);
  const after = seen.slice(Math.max(0, seen.findIndex((x) => /Waiting/.test(x))));
  expect(after.filter((x) => x === 'Ready'), seen.join(' → ')).toEqual([]);
  await p2.close();
  await page2.close();
});

// ---------------------------------------------------------------- L1: reveal chips

test('L1: no reveal chip covers a link of the page or an advert’s own caption, and none is wider than a 320 px window', async () => {
  for (const [w, h] of [[1360, 900], [320, 640]] as const) {
    const { page, tabId } = await open('dailyherald.test', 'news.html', w, h);
    await run(tabId);
    await waitForQuiet(app.sw, tabId, { quietMs: 1500, timeoutMs: 30000 });
    await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'reveal', on: true }, { frameId: 0 }), tabId);
    await page.waitForTimeout(400);
    for (const y of [0, 600, 1200, 1800]) {
      await page.evaluate((y) => scrollTo(0, y), y);
      await page.waitForTimeout(300);
      const bad = await page.evaluate(() => {
        const host = [...document.querySelectorAll('winnow-overlay')].find((h) => h.shadowRoot?.querySelector('.tag'));
        const out: string[] = [];
        const CAPTION = /^(advertisement|sponsored|ad|advert|promoted)$/i;
        for (const t of host?.shadowRoot?.querySelectorAll<HTMLElement>('.tag') ?? []) {
          if (t.closest<HTMLElement>('.box')!.style.display === 'none') continue;
          const r = t.getBoundingClientRect();
          if (!r.width || r.bottom < 0 || r.top > innerHeight) continue;
          if (r.width > innerWidth - 4 || r.right > innerWidth + 1 || r.left < -1) out.push(`chip ${Math.round(r.width)} px wide at ${Math.round(r.left)} in a ${innerWidth} px window`);
          for (const [x, yy] of [[r.left + 4, r.top + 4], [r.right - 4, r.top + 4], [r.left + r.width / 2, r.top + r.height / 2], [r.left + 4, r.bottom - 4], [r.right - 4, r.bottom - 4]]) {
            const under = document.elementsFromPoint(x, yy).find((e) => e.tagName !== 'WINNOW-OVERLAY');
            if (!under) continue;
            const link = under.closest('a[href], button');
            const hiddenItem = under.closest('[data-winnow]');
            if (link && !hiddenItem) out.push(`chip “${t.textContent}” over link “${link.textContent?.trim().slice(0, 30)}”`);
            if (CAPTION.test((under.textContent ?? '').trim()) && under.childElementCount === 0) out.push(`chip “${t.textContent}” over caption “${under.textContent?.trim()}”`);
          }
        }
        return [...new Set(out)];
      });
      expect(bad, `${w}px at scroll ${y}`).toEqual([]);
    }
    await page.close();
  }
});

// ---------------------------------------------------------------- decision 8: early pass

// decision 8 (hidden before first paint): replaced in round 9 by
// `ui-interim7c-c.spec.ts` "decision 8 (Element Timing)". This test compared the time of the
// hide with `first-paint`, which passes when the advert was painted in that first frame
// (fable-interim7c, F3); Element Timing on the advert itself is the honest measure.
