// Round 7, last Dia items from the tester (reviews/astra-dia-night-5, "Restored build"):
//  1. picker: a click acts on what is under the pointer at that moment; a click on the page
//     background or a blank margin does nothing and leaves the picker open; a click on the
//     picker's own bar never hides anything;
//  2. reveal chips stay inside the window with both buttons, and do not cover the unit's heading;
//  3. the popup fits its content without scrolling in its longest state, long hostnames included;
//  4. manual hides are listed with recognisable descriptions.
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

const run = (tabId: number) => app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'run' }, { frameId: 0 }), tabId);
const pick = (tabId: number) => app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'pick' }, { frameId: 0 }), tabId);

async function popupFor(tabId: number, width: number): Promise<Page> {
  const popup = await app.context.newPage();
  await popup.setViewportSize({ width, height: 600 });
  await popup.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  return popup;
}
const measure = (popup: Page) => popup.evaluate(() => {
  const h = document.getElementById('host')!;
  return { doc: Math.ceil(Math.max(document.body.getBoundingClientRect().height, document.querySelector("main")!.getBoundingClientRect().bottom)), host: h.textContent, title: h.title, hostOver: (() => { const r = document.createRange(); r.selectNodeContents(h); return r.getBoundingClientRect().width - h.clientWidth; })(), head: document.getElementById('headline')!.textContent };
});

test('popup: every ordinary state fits in 560 px at 300 and 340 px wide; a long hostname is shortened with its full name in a tooltip', async () => {
  const host = 'www.the-extremely-long-regional-edition-hostname-of-a-newspaper.courier-popup.test';
  const u = `http://${host}:${port}/regress7/partner-rows.html`;
  const page = await app.context.newPage();
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  const seen: string[] = [];
  const check = async (label: string, ready: (p: Page) => Promise<void>) => {
    for (const width of [300, 340]) {
      const popup = await popupFor(tabId, width);
      await ready(popup);
      const m = await measure(popup);
      seen.push(`${label} @${width}: ${m.doc} px`);
      if (process.env.SHOT) await popup.screenshot({ path: `${process.env.SHOT}-${label}-${width}.png`, fullPage: true });
      expect(m.doc, `${label} at ${width} px: ${m.head}`).toBeLessThanOrEqual(560);
      expect(m.hostOver, "hostname fits its line").toBeLessThanOrEqual(0);
      expect(m.title).toContain('the-extremely-long-regional-edition');
      await popup.close();
    }
  };
  // Ready, manual mode, no rule.
  await check('ready', (p) => expect(p.locator('#headline')).toHaveText('Ready'));
  // Results, with an "Always run on" rule for the long name (rule line present) and unsure regions.
  await configure(app.sw, { ...BASE, alwaysRun: [host.replace(/^www\./, '')] }, '');
  await page.reload({ waitUntil: 'load' });
  await waitForQuiet(app.sw, tabId, { quietMs: 800, timeoutMs: 20000 });
  await check('results', async (p) => {
    await expect(p.locator('#headline')).toHaveText(/\d+ ads? hidden/, { timeout: 20000 });
    await expect(p.locator('#site-rule')).toHaveText(/^Rule: /);
  });
  // Error: a model server that is not there.
  await configure(app.sw, { ...BASE, alwaysRun: [], backend: { kind: 'server', hybrid: false, server: { baseUrl: 'http://127.0.0.1:9/v1', model: 'mock-small', timeoutMs: 5000 } } }, '');
  await page.reload({ waitUntil: 'load' });
  const tab2 = await tabIdFor(app.sw, u);
  await run(tab2);
  await waitForQuiet(app.sw, tab2, { quietMs: 800, timeoutMs: 30000 }).catch(() => {});
  await check('error', (p) => expect(p.locator('#headline')).toHaveText(/unreachable|Model problem/, { timeout: 30000 }));
  console.log(seen.join('\n'));
  await page.close();
  await configure(app.sw, BASE, '');
});

// ---------------------------------------------------------------- picker (H1–H3, M5, L7)

const hiddenCount = (page: Page) => page.evaluate(() => document.querySelectorAll('[data-winnow="hide"],[data-winnow="hold"]').length);
const barState = (page: Page) =>
  page.evaluate(() => {
    for (const h of document.querySelectorAll('winnow-overlay')) {
      // The picker's shadow root is closed: its presence shows as a winnow-overlay that is not the toast.
      if (!h.hasAttribute('data-winnow-toast') && !h.hasAttribute('data-winnow-chips')) return true;
    }
    return false;
  });
const hideRules = () => app.sw.evaluate(async () => ((await chrome.storage.local.get('userRules')).userRules ?? []).filter((r: { action: string }) => r.action === 'hide').length);
const clearRules = () => app.sw.evaluate(() => chrome.storage.local.set({ userRules: [] }));

async function openShop(): Promise<{ page: Page; tabId: number }> {
  const u = `http://marketsquare.test:${port}/shop.html`;
  const page = await app.context.newPage();
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto(u, { waitUntil: 'load' });
  await page.bringToFront();
  return { page, tabId: await tabIdFor(app.sw, u) };
}

test('picker: a click on the blank margin does nothing and the picker stays open; a click acts on what is under the pointer', async () => {
  await clearRules();
  const { page, tabId } = await openShop();
  expect((await pick(tabId))?.ok).toBe(true);
  const product = page.locator('.product[gt-name="product-2"]');
  const pb = (await product.boundingBox())!;
  // Over a product, then out across the content wrapper to the blank left margin, and click.
  await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2);
  await page.mouse.move(pb.x - 20, pb.y + pb.height / 2, { steps: 5 });
  await page.mouse.move(3, pb.y + pb.height / 2, { steps: 5 });
  await page.mouse.click(3, pb.y + pb.height / 2);
  await page.waitForTimeout(300);
  expect(await hiddenCount(page)).toBe(0);
  expect(await hideRules()).toBe(0);
  expect(await barState(page)).toBe(true);
  // Outline one product by hovering it, then click a different product without moving there
  // first: the clicked product is hidden, not the outlined one.
  const other = page.locator('.product[gt-name="product-1"]');
  const ob = (await other.boundingBox())!;
  await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2);
  await page.evaluate(([x, y]) => {
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) document.elementFromPoint(x, y)!.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y }));
  }, [ob.x + ob.width / 2, ob.y + ob.height / 2]);
  await expect.poll(() => hiddenCount(page)).toBe(1);
  const touched = (e: Element) => !!e.closest('[data-winnow="hide"],[data-winnow="hold"]') || !!e.querySelector('[data-winnow="hide"],[data-winnow="hold"]');
  expect(await other.evaluate(touched)).toBe(true);
  expect(await product.evaluate(touched)).toBe(false);
  await page.close();
  await clearRules();
});

test('picker: the wheel scrolls the page; a block covering most of the page is refused with the reason in the bar', async () => {
  await clearRules();
  const { page, tabId } = await openShop();
  expect((await pick(tabId))?.ok).toBe(true);
  const pb = (await page.locator('.product[gt-name="product-2"]').boundingBox())!;
  await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 120);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  // Up to the outermost block with the keyboard, then Enter: refused, nothing hidden, still open.
  await page.evaluate(() => scrollTo(0, 0));
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  expect(await hiddenCount(page)).toBe(0);
  expect(await hideRules()).toBe(0);
  expect(await barState(page)).toBe(true);
  await page.keyboard.press('Escape');
  await page.close();
});

test('picker: Tab reaches the bar’s buttons; focus returns on Esc; after a pick, Undo has focus', async () => {
  await clearRules();
  const { page, tabId } = await openShop();
  await page.locator('nav.cats a').first().focus();
  expect((await pick(tabId))?.ok).toBe(true);
  await page.keyboard.press('Tab');
  // The focused element is inside the picker's (closed) shadow root: the page sees its host.
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('WINNOW-OVERLAY');
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe('Home');
  // Pick by keyboard: Undo takes focus; Enter on it undoes.
  expect((await pick(tabId))?.ok).toBe(true);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect.poll(() => hiddenCount(page)).toBe(1);
  await expect.poll(() => page.evaluate(() => {
    const h = document.querySelector('winnow-overlay[data-winnow-toast]');
    return document.activeElement === h && h?.shadowRoot?.activeElement?.textContent;
  })).toBe('Undo');
  await page.keyboard.press('Enter');
  await expect.poll(() => hiddenCount(page)).toBe(0);
  await expect.poll(hideRules).toBe(0);
  await page.close();
});

test('picker over a site’s modal dialog: Cancel works; picking the dialog closes it and the page still takes clicks', async () => {
  await clearRules();
  const u = `http://pebbleblog.test:${port}/blog.html`;
  const page = await app.context.newPage();
  await page.goto(u, { waitUntil: 'load' });
  await page.bringToFront();
  const tabId = await tabIdFor(app.sw, u);
  await page.evaluate(() => {
    const d = document.createElement('dialog');
    d.id = 'rv-modal';
    d.innerHTML = '<h2>Join our newsletter</h2><p>Recipes every Friday.</p><form method="dialog"><input placeholder="Email"><button>Sign up</button></form>';
    d.style.cssText = 'width:420px;padding:24px';
    document.body.append(d);
    d.showModal();
    (window as unknown as { clicks: number }).clicks = 0;
    document.querySelector('nav a')!.addEventListener('click', (e) => { e.preventDefault(); (window as unknown as { clicks: number }).clicks++; });
  });
  // Cancel, clicked on the bar: nothing hidden, the dialog still open and shown.
  expect((await pick(tabId))?.ok).toBe(true);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab'); // the last button: Cancel
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  expect(await hiddenCount(page)).toBe(0);
  expect(await page.evaluate(() => (document.getElementById('rv-modal') as HTMLDialogElement).open)).toBe(true);
  // Pick the dialog with the pointer: hidden, closed, the page takes clicks again.
  expect((await pick(tabId))?.ok).toBe(true);
  const db = (await page.locator('#rv-modal h2').boundingBox())!;
  await page.mouse.move(db.x + 5, db.y + 5);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
  await page.mouse.click(db.x + 5, db.y + 5);
  await expect.poll(() => page.evaluate(() => (document.getElementById('rv-modal') as HTMLDialogElement).open)).toBe(false);
  await page.locator('nav a').first().click({ timeout: 3000 });
  expect(await page.evaluate(() => (window as unknown as { clicks: number }).clicks)).toBe(1);
  await page.close();
  await clearRules();
});

test('a saved "Hide this" rule that would cover most of the page is not applied on load; the notice offers to remove it', async () => {
  await app.sw.evaluate(() => chrome.storage.local.set({ userRules: [{ id: 'bigrule01', site: 'marketsquare.test', action: 'hide', sig: '', shape: 'div|page.wrap||30x30', path: 'div.wrap.page', text: 'Price Under £20', created: Date.now(), expires: Date.now() + 86400000 }] }));
  const { page } = await openShop();
  await page.waitForTimeout(800);
  expect(await page.locator('div.wrap.page').evaluate((e) => getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden')).toBe(true);
  await expect.poll(() => page.evaluate(() => {
    const t = document.querySelector('winnow-overlay[data-winnow-toast]')?.shadowRoot?.querySelector('.t');
    return t?.classList.contains('on') ? t.textContent : null;
  })).toMatch(/would hide most of the page.*Remove rule/);
  await page.close();
  await clearRules();
});

// ---------------------------------------------------------------- H4: no flash-back

test('Automatic mode: a hidden advert never comes back while it is judged again (news, shop, video): zero hide → show → hide', async () => {
  test.setTimeout(90_000);
  await configure(app.sw, { ...BASE, mode: 'auto' }, '');
  const pages = [
    ['dailyherald.test', 'news.html'],
    ['marketsquare.test', 'shop.html'],
    ['streamline.test', 'video.html'],
  ];
  const flashes: string[] = [];
  for (const [host, file] of pages) {
    const page = await app.context.newPage();
    await page.addInitScript(() => {
      const log: [number, string, string | null][] = [];
      (window as unknown as { __wlog: typeof log }).__wlog = log;
      // Frames drawn so far: shown and hidden again before the next frame is never painted (a list
      // taking over from its items does both in one task), so only a change that a frame saw counts.
      let frame = 0;
      const tick = () => { frame++; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      const frames: number[] = ((window as unknown as { __wframes: number[] }).__wframes = []);
      const ids = new WeakMap<Element, string>();
      let n = 0;
      new MutationObserver((recs) => {
        for (const r of recs) {
          const el = r.target as Element;
          if (!ids.has(el)) ids.set(el, `e${n++}`);
          log.push([Math.round(performance.now()), ids.get(el)!, el.getAttribute('data-winnow')]);
          frames.push(frame);
        }
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-winnow'] });
    });
    await page.goto(`http://${host}:${port}/${file}`, { waitUntil: 'load' });
    await page.waitForTimeout(4500); // frames report at 0, 1.2 and 3.5 s
    const log = await page.evaluate(() => (window as unknown as { __wlog: [number, string, string | null][] }).__wlog);
    const frames = await page.evaluate(() => (window as unknown as { __wframes: number[] }).__wframes);
    const state = new Map<string, string>();
    const shownAt = new Map<string, number>();
    for (const [i, [t, id, v]] of log.entries()) {
      const was = state.get(id);
      const hidden = v === 'hide' || v === 'hold';
      if (was === 'hidden' && !hidden) shownAt.set(id, frames[i]!);
      if (was === 'shown-after-hide' && hidden && frames[i] !== shownAt.get(id)) flashes.push(`${file} ${id} at ${t} ms: ${log.filter((r) => r[1] === id).map((r) => `${r[0]} ${r[2]}`).join(', ')}`);
      if (hidden) state.set(id, 'hidden');
      else if (was === 'hidden') state.set(id, 'shown-after-hide');
    }
    await page.close();
  }
  await configure(app.sw, BASE, '');
  expect(flashes).toEqual([]);
});

// ---------------------------------------------------------------- M1: never hold for long

// Round 9 (interim 7c, F18; revises decision 7): a held space never closes in view, on a timer
// or on a scroll (either moves the text under a reader's eyes); it closes out of the window.
test('a space held under a reader stays while it is in view and closes once it has left the window', async () => {
  await configure(app.sw, { ...BASE, mode: 'auto' }, '');
  const page = await app.context.newPage();
  await page.setViewportSize({ width: 1920, height: 1080 });
  const u = `http://courier-holes2.test:${port}/regress7/holes.html?late=1`;
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  await waitForQuiet(app.sw, tabId, { quietMs: 1200, timeoutMs: 30000 });
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(300);
  await page.evaluate((p) => {
    const d = document.createElement('div');
    d.className = 'ad-container';
    d.id = 'late-slot';
    d.innerHTML = `<div class="ad-label">Advertisement</div><div id="div-gpt-ad-late"><iframe src="http://adserve-one.test:${p}/ads/creative.html?w=300&h=250&brand=Late&text=Late%20offer&cta=Go&host=late.test&c=333333" width="300" height="250" scrolling="no" title="Advertisement"></iframe></div>`;
    document.querySelector('#story p')!.after(d);
  }, port);
  const height = () => page.evaluate(() => {
    const s = document.querySelector('#late-slot')!;
    let h = s.getBoundingClientRect().height;
    for (let p = s.parentElement; p && p !== document.body; p = p.parentElement) if (p.getAttribute('data-winnow-group') === 'hide') h = 0;
    return Math.round(h);
  });
  // Held (or already collapsed if it landed out of view): no movement without input…
  await expect.poll(async () => (await page.locator('#late-slot').getAttribute('data-winnow')) ?? '', { timeout: 15000 }).toMatch(/hide|hold/);
  const h0 = await height();
  await page.waitForTimeout(3000);
  expect(await height(), 'no collapse on a timer while the reader is still').toBe(h0);
  // …nor by a small scroll; once it is out of the window no blank space is left behind.
  await page.mouse.wheel(0, 60);
  await page.waitForTimeout(1000);
  expect(await height(), 'no collapse on a scroll while it is in view').toBe(h0);
  await page.evaluate(() => {
    // The fixture is shorter than the window: give the reader something to scroll on to.
    for (let i = 0; i < 40; i++) document.querySelector('#story')!.append(Object.assign(document.createElement('p'), { textContent: `Further report ${i}: engineers will return to the harbour wall in the spring to finish the last section of the work.` }));
  });
  await page.mouse.wheel(0, 1400);
  await expect.poll(height, { timeout: 8000, intervals: [250] }).toBeLessThan(40);
  await page.close();
  await configure(app.sw, BASE, '');
});

// ---------------------------------------------------------------- M6: frames silent in Manual mode

test('Manual mode: child frames describe themselves only after "Hide ads" is pressed', async () => {
  await configure(app.sw, BASE, '');
  await app.sw.evaluate(() => {
    const g = self as unknown as { __frameMsgs?: number; __counting?: boolean };
    g.__frameMsgs = 0;
    if (!g.__counting) {
      g.__counting = true;
      chrome.runtime.onMessage.addListener((m: { type?: string }) => {
        if (m?.type === 'frameSelf') g.__frameMsgs = (g.__frameMsgs ?? 0) + 1;
        return false;
      });
    }
  });
  const count = () => app.sw.evaluate(() => (self as unknown as { __frameMsgs: number }).__frameMsgs);
  const u = `http://dailyherald-m6.test:${port}/news.html`;
  const page = await app.context.newPage();
  await page.goto(u, { waitUntil: 'load' });
  expect(await page.locator('iframe').count()).toBeGreaterThan(0);
  await page.waitForTimeout(2500);
  expect(await count()).toBe(0);
  await run(await tabIdFor(app.sw, u));
  await expect.poll(count, { timeout: 8000 }).toBeGreaterThan(0);
  await page.close();
});

// ---------------------------------------------------------------- tester item 2 / L1: chips

test('reveal chips: every chip and both its buttons inside the window; none covers a unit’s heading', async () => {
  await configure(app.sw, BASE, '');
  const u = `http://www.riverline-market.test:${port}/real7/shop-results.html`;
  const page = await app.context.newPage();
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  await run(tabId);
  await waitForQuiet(app.sw, tabId, { quietMs: 800, timeoutMs: 20000 });
  await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'reveal', on: true }, { frameId: 0 }), tabId);
  const problems: string[] = [];
  for (const y of [0, 700, 1400, 2100, 2800]) {
    await page.evaluate((v) => scrollTo(0, v), y);
    await page.waitForTimeout(250);
    problems.push(...(await page.evaluate(() => {
      const out: string[] = [];
      const host = [...document.querySelectorAll('winnow-overlay')].find((h) => h.shadowRoot?.querySelector('.layer'));
      if (!host) return ['no chip layer'];
      const W = document.documentElement.clientWidth, H = innerHeight;
      const headings = [...document.querySelectorAll('h1,h2,h3,[role=heading]')].map((h) => h.getBoundingClientRect()).filter((r) => r.width > 0 && r.bottom > 0 && r.top < H);
      for (const tag of host.shadowRoot!.querySelectorAll<HTMLElement>('.tag')) {
        if (tag.closest<HTMLElement>('.box')!.style.display === 'none') continue;
        const r = tag.getBoundingClientRect();
        if (r.bottom < 0 || r.top > H) continue;
        for (const b of tag.querySelectorAll('button')) {
          const br = b.getBoundingClientRect();
          if (br.left < 0 || br.right > W) out.push(`button "${b.textContent}" off screen (${Math.round(br.left)}–${Math.round(br.right)} of ${W})`);
        }
        for (const h of headings) {
          const ix = Math.min(r.right, h.right) - Math.max(r.left, h.left), iy = Math.min(r.bottom, h.bottom) - Math.max(r.top, h.top);
          if (ix > 4 && iy > 4) out.push(`chip "${tag.textContent?.slice(0, 30)}" covers a heading`);
        }
      }
      return out;
    })));
  }
  await page.close();
  expect([...new Set(problems)]).toEqual([]);
});

test('L2: highlight-only and reveal labels are plain words: no percentages, no model or layer names', async () => {
  const u = `http://www.marketsquare.test:${port}/shop.html`;
  await configure(app.sw, { ...BASE, mode: 'auto', highlightOnly: true }, '');
  const page = await app.context.newPage();
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  await waitForQuiet(app.sw, tabId, { quietMs: 800, timeoutMs: 20000 });
  const texts = async () => page.evaluate(() => [...document.querySelectorAll('winnow-overlay')].flatMap((h) => [...(h.shadowRoot?.querySelectorAll('.tag') ?? [])].map((t) => (t.firstChild?.textContent ?? t.textContent ?? '').trim())));
  const hl = await texts();
  expect(hl.length).toBeGreaterThan(0);
  expect(hl.some((t) => /^Would hide: labelled “Sponsored”/.test(t))).toBe(true);
  for (const t of hl) expect(t, t).not.toMatch(/\d%|model|built-in|disclosure|\bL\d\b/i);
  await page.close();
  await configure(app.sw, BASE, '');
  const page2 = await app.context.newPage();
  await page2.goto(u, { waitUntil: 'load' });
  const tab2 = await tabIdFor(app.sw, u);
  await run(tab2);
  await waitForQuiet(app.sw, tab2, { quietMs: 800, timeoutMs: 20000 });
  await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'reveal', on: true }, { frameId: 0 }), tab2);
  await page2.waitForTimeout(300);
  const rv = await page2.evaluate(() => [...document.querySelectorAll('winnow-overlay')].flatMap((h) => [...(h.shadowRoot?.querySelectorAll('.tag') ?? [])].map((t) => (t.firstChild?.textContent ?? '').trim())));
  expect(rv.length).toBeGreaterThan(0);
  for (const t of rv) expect(t, t).not.toMatch(/\d%|model|built-in/i);
  await page2.close();
});

test('L8: Undo after "Not an ad" in reveal mode returns the item to its revealed, outlined state', async () => {
  await configure(app.sw, BASE, '');
  const u = `http://www.marketsquare.test:${port}/shop.html`;
  const page = await app.context.newPage();
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  await run(tabId);
  await waitForQuiet(app.sw, tabId, { quietMs: 800, timeoutMs: 20000 });
  await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'reveal', on: true }, { frameId: 0 }), tabId);
  await page.waitForTimeout(300);
  const revealed = page.locator('[data-winnow="reveal"]');
  const before = await revealed.count();
  expect(before).toBeGreaterThan(0);
  await page.locator('winnow-overlay').getByRole('button', { name: 'Not an ad' }).first().click();
  await expect(revealed).toHaveCount(before - 1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(revealed).toHaveCount(before);
  // Shown and outlined, not collapsed.
  const sizes = await revealed.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  expect(sizes.every((h) => h > 0)).toBe(true);
  await page.close();
});

test('L9: after a scan, a page with a ticker does not keep sending reports to the service worker', async () => {
  await configure(app.sw, BASE, '');
  const u = `http://www.ticker-news.test:${port}/l9-ticker.html`;
  const page = await app.context.newPage();
  await page.route(u, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>Ticker</title><div id="t" style="position:sticky;top:0;background:#ffe">Markets: <b>0</b></div>
<main style="max-width:700px;margin:auto"><h1>Harbour bridge reopens</h1>${'<p>The bridge reopened this morning after six weeks of repairs, and traffic returned to normal by noon. Councillors thanked residents for their patience.</p>'.repeat(12)}
<div class="ad-slot" style="width:300px;height:250px;background:#eee"><span>Advertisement</span><a href="https://shop.example/x"><img alt="" width="300" height="230"></a></div></main>
<script>let n=0;setInterval(()=>{document.querySelector('#t b').textContent=String(++n);const s=document.createElement('span');s.textContent=' ·';document.getElementById('t').append(s);if(document.getElementById('t').children.length>20)document.getElementById('t').children[1].remove();},150)</script>` }));
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  await run(tabId);
  await waitForQuiet(app.sw, tabId, { quietMs: 800, timeoutMs: 20000 });
  await page.waitForTimeout(1500);
  await app.sw.evaluate((t) => {
    (globalThis as unknown as { __l9: number }).__l9 = 0;
    chrome.runtime.onMessage.addListener((m: { type?: string }, s) => {
      if (m?.type === 'report' && s.tab?.id === t) (globalThis as unknown as { __l9: number }).__l9++;
    });
  }, tabId);
  await page.waitForTimeout(6000);
  const n = await app.sw.evaluate(() => (globalThis as unknown as { __l9: number }).__l9);
  await page.close();
  expect(n, `${n} reports in 6 s`).toBeLessThanOrEqual(2);
});

test('M5: after "Not an ad" by keyboard, Undo has focus at once', async () => {
  await configure(app.sw, BASE, '');
  const u = `http://www.marketsquare.test:${port}/shop.html`;
  const page = await app.context.newPage();
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  await run(tabId);
  await waitForQuiet(app.sw, tabId, { quietMs: 800, timeoutMs: 20000 });
  await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'reveal', on: true }, { frameId: 0 }), tabId);
  await page.waitForTimeout(300);
  await page.locator('winnow-overlay').getByRole('button', { name: 'Not an ad' }).first().focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  const active = await page.evaluate(() => {
    let a: Element | null = document.activeElement;
    while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    return a?.textContent?.trim() ?? null;
  });
  expect(active).toBe('Undo');
  await page.close();
});

test('L1: reveal chips on the news page stay off the site’s navigation row', async () => {
  await configure(app.sw, BASE, '');
  const u = `http://www.dailyherald.test:${port}/news.html`;
  const page = await app.context.newPage();
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(u, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, u);
  await run(tabId);
  await waitForQuiet(app.sw, tabId, { quietMs: 800, timeoutMs: 20000 });
  await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'reveal', on: true }, { frameId: 0 }), tabId);
  await page.waitForTimeout(400);
  const over = await page.evaluate(() => {
    const navs = [...document.querySelectorAll('nav, [role=navigation]')].map((n) => n.getBoundingClientRect()).filter((r) => r.width > 0);
    const out: string[] = [];
    for (const h of document.querySelectorAll('winnow-overlay')) for (const tag of h.shadowRoot?.querySelectorAll<HTMLElement>('.tag') ?? []) {
      if (tag.closest<HTMLElement>('.box')?.style.display === 'none') continue;
      const r = tag.getBoundingClientRect();
      for (const n of navs) if (Math.min(r.right, n.right) - Math.max(r.left, n.left) > 4 && Math.min(r.bottom, n.bottom) - Math.max(r.top, n.top) > 4) out.push(tag.textContent ?? '');
    }
    return { navs: navs.length, out };
  });
  expect(over.navs).toBeGreaterThan(0);
  expect(over.out).toEqual([]);
  await page.close();
});

for (const phase of ['parser', 'later', 'later without landmark'] as const) {
  test('saved rule cannot own the page when a small wrapper grows — ' + phase, async () => {
    await configure(app.sw, BASE, '');
    const url = 'http://marketsquare.test/progressive';
    const id = ['parser','later','later without landmark'].indexOf(phase);
    await app.sw.evaluate(i => chrome.storage.local.set({ userRules: [{
      id: 'progressive' + i, site: 'marketsquare.test', action: 'hide', sig: '',
      shape: 'div|page.wrap||30x30', path: 'div.wrap.page', text: 'Offers',
      created: Date.now(), expires: Date.now() + 86400000,
    }] }), id);
    const page = await app.context.newPage();
    try {
      const tag = phase === 'later without landmark' ? 'section' : 'main';
      const content = `<${tag} style="height:1800px"><h1>Timetable</h1><button onclick="this.textContent='Done'">Save route</button></${tag}>`;
      const wait = '<script src="/next.js"></script>';
      await page.route('http://marketsquare.test/next.js', async route => {
        await new Promise(resolve=>setTimeout(resolve,900));
        await route.fulfill({contentType:'application/javascript',body:'void 0;'});
      });
      await page.route(url, route => route.fulfill({contentType:'text/html',body:
        '<!doctype html><body><header>Travel service</header>'+ (phase==='parser'?wait:'') +
        '<div class="wrap page"><aside>Offers</aside>'+(phase==='parser'?wait+content:'')+'</div>'}));
      await page.goto(url);
      const wrap=page.locator('.wrap.page');
      if(phase!=='parser'){
        await expect(wrap).toBeHidden({timeout:5000});
        await wrap.evaluate((el, markup) => el.insertAdjacentHTML('beforeend',markup),content);
      }
      const save = page.getByRole('button',{name:'Save route'});
      await expect(save).toBeVisible({timeout:3000});
      await save.click();
      await expect(page.getByText('Done',{exact:true})).toBeVisible();
      await expect(page.getByRole('button',{name:'Remove rule'})).toBeVisible();
    } finally {
      await page.close();
      await clearRules();
    }
  });
}

for (const tall of [false, true]) for (const popup of [false, true]) test('a saved pop-up ' + (popup ? 'box' : 'part') + ' cannot hide a matching ordinary article ' + (tall ? 'page' : 'snippet'), async () => {
  await configure(app.sw, BASE, '');
  await app.sw.evaluate(({ whole, tall }) => chrome.storage.local.set({ userRules: [{
    id: 'oldOverlay' + Number(whole) + Number(tall), site: 'marketsquare.test', action: 'hide', sig: '', popup: whole,
    shape: 'div|panel||30x30', path: 'div.panel', text: 'Weekly offers', created: Date.now(), expires: Date.now() + 86400000,
  }] }), { whole: popup, tall });
  const page = await app.context.newPage();
  try {
    const url = 'http://marketsquare.test/offers';
    await page.route(url,route=>route.fulfill({contentType:'text/html',body:
      '<!doctype html><header><a href="/">Home</a></header><div class="panel"><main style="height:' + (tall ? 2000 : 120) + 'px"><h1>Market news</h1>' +
      '<button onclick="this.textContent=\'Saved\'">Bookmark article</button></main></div><footer>Contact us</footer>'}));
    await page.addInitScript(() => new MutationObserver(entries => {
      for (const entry of entries) {
        const el = entry.target as Element;
        if (el.matches('.panel') && (entry.oldValue || el.getAttribute('data-winnow')))
          document.documentElement.dataset.missing = 'yes';
      }
    }).observe(document,{subtree:true,attributeOldValue:true,attributeFilter:['data-winnow']}));
    await page.goto(url);
    await page.waitForTimeout(1200);
    expect(await page.locator('html').getAttribute('data-missing')).toBeNull();
    await page.getByRole('button',{name:'Bookmark article'}).click({timeout:3000});
    await expect(page.getByText('Saved',{exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Remove rule'})).toBeVisible();
  } finally { await page.close(); await clearRules(); }
});
