// Second interim review of r7w (Fable, reviews/fable-interim7b/report.md) and the owner's
// decisions for round 8. One test (or more) per item; each fails on .build-r7w and passes on
// .build-r8a (reviews/dev-round7.md, 8.11). Headless, throwaway profiles. Run against another
// build with WINNOW_DIST=<dir>.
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

const url = (host: string, file: string) => `http://${host}:${port}/${file}`;
const pick = (tabId: number) => app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'pick' }, { frameId: 0 }), tabId);
const run = (tabId: number) => app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'run' }, { frameId: 0 }), tabId);
const getState = (tabId: number) => app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }), tabId) as Promise<{ phase: string; hidden: number; byYou?: number; judged: number; candidates: number; scanned?: boolean }>;
const hideRules = () => app.sw.evaluate(async () => ((await chrome.storage.local.get('userRules')).userRules ?? []).filter((r: { action: string }) => r.action === 'hide'));
const clearRules = () => app.sw.evaluate(() => chrome.storage.local.set({ userRules: [] }));
const hiddenCount = (page: Page) => page.evaluate(() => document.querySelectorAll('[data-winnow="hide"],[data-winnow="hold"]').length);
const isShown = (page: Page, sel: string) => page.locator(sel).evaluate((e) => {
  for (let a: Element | null = e; a; a = a.parentElement) {
    const cs = getComputedStyle(a);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
  }
  return e.getClientRects().length > 0;
});
const notice = (page: Page) => page.evaluate(() => {
  const t = document.querySelector('winnow-overlay[data-winnow-toast]')?.shadowRoot?.querySelector('.t');
  return t?.classList.contains('on') ? t.textContent : null;
});
const focusOnUndo = (page: Page) => page.evaluate(() => {
  const h = document.querySelector('winnow-overlay[data-winnow-toast]');
  return document.activeElement === h && h?.shadowRoot?.activeElement?.textContent === 'Undo';
});
/** The page can be scrolled by the reader: neither <html> nor <body> switches scrolling off. */
const scrollable = (page: Page) => page.evaluate(() => {
  const off = (e: Element) => ['hidden', 'clip'].includes(getComputedStyle(e).overflowY);
  return !off(document.documentElement) && !off(document.body) && getComputedStyle(document.body).position !== 'fixed';
});
/** Points across the window whose topmost element is a fixed layer over the whole window. */
const coveredPoints = (page: Page) => page.evaluate(() => {
  let n = 0;
  for (const fx of [0.15, 0.5, 0.85]) for (const fy of [0.15, 0.5, 0.85]) {
    const top = document.elementsFromPoint(innerWidth * fx, innerHeight * fy).find((e) => e.tagName !== 'WINNOW-OVERLAY');
    for (let a: Element | null = top ?? null; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      const r = a.getBoundingClientRect();
      if (cs.position === 'fixed' && r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.85) {
        n++;
        break;
      }
    }
  }
  return n;
});

async function open(host: string, file: string, width = 1360, height = 900): Promise<{ page: Page; tabId: number }> {
  const u = url(host, file);
  const page = await app.context.newPage();
  await page.setViewportSize({ width, height });
  await page.goto(u, { waitUntil: 'load' });
  await page.bringToFront();
  return { page, tabId: await tabIdFor(app.sw, u) };
}

// ---------------------------------------------------------------- decision 1, N2: frames

test('N2: with the picker open, a click on an advert frame never reaches the advert; the frame is outlined and hidden as a whole', async () => {
  await clearRules();
  const { page, tabId } = await open('harbourherald.test', 'interim7b/ad-frame.html');
  const frame = page.locator('#adframe');
  await frame.scrollIntoViewIfNeeded();
  const fb = (await frame.boundingBox())!;
  const pagesBefore = app.context.pages().length;
  expect((await pick(tabId))?.ok).toBe(true);
  // Into the frame from the article above, then click the advert's own link.
  await page.mouse.move(fb.x + fb.width / 2, fb.y - 40);
  await page.mouse.move(fb.x + 60, fb.y + fb.height / 2, { steps: 6 });
  await page.mouse.click(fb.x + 60, fb.y + fb.height / 2);
  await page.waitForTimeout(800);
  // No landing page opened, the frame (and nothing else) is hidden.
  expect(app.context.pages().length).toBe(pagesBefore);
  expect(await isShown(page, '#adframe')).toBe(false);
  expect(await isShown(page, '#s2')).toBe(true);
  expect(await isShown(page, '#s3')).toBe(true);
  const rules = await hideRules();
  expect(rules.length).toBe(1);
  expect(rules[0].text).toMatch(/^Embedded frame/);
  await page.close();
  await clearRules();
});

test('decision 1: while the picker is open no mouse event reaches the page (links, buttons) and the wheel still scrolls', async () => {
  const { page, tabId } = await open('harbourherald.test', 'interim7b/ad-frame.html');
  await page.evaluate(() => {
    (window as unknown as { seen: string[] }).seen = [];
    for (const t of ['pointerover', 'pointerenter', 'mouseover', 'mousemove', 'pointerdown', 'mousedown', 'mouseup', 'click', 'auxclick', 'contextmenu', 'dblclick']) document.querySelector('header a')!.addEventListener(t, () => (window as unknown as { seen: string[] }).seen.push(t));
  });
  expect((await pick(tabId))?.ok).toBe(true);
  const lb = (await page.locator('header a').first().boundingBox())!;
  await page.mouse.move(lb.x + 2, lb.y + 2);
  await page.mouse.move(lb.x + 5, lb.y + 5, { steps: 3 });
  // The page sees no hover either: its menus and hover cards stay shut while the picker is open.
  expect(await page.evaluate(() => document.querySelector('header a')!.matches(':hover'))).toBe(false);
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.click(lb.x + 5, lb.y + 5, { button: 'right' });
  await page.mouse.dblclick(lb.x + 5, lb.y + 5);
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
  // The wheel still scrolls the page under the cover.
  const y0 = await page.evaluate(() => scrollY);
  await page.mouse.move(400, 400);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y0 + 200);
  await page.keyboard.press('Escape');
  await page.close();
});

// ---------------------------------------------------------------- decision 2, N1, N5: pop-ups

for (const variant of ['b1', 'b2'] as const) {
  test(`N1 (${variant.toUpperCase()}): picking a pop-up removes it with its backdrop and scroll lock; on the next visit the rule does the same`, async () => {
    await clearRules();
    const { page, tabId } = await open('harbourherald.test', `interim7b/popup-${variant}.html`);
    await page.waitForSelector('#ovbox');
    await page.waitForTimeout(200);
    expect(await scrollable(page)).toBe(false);
    expect((await pick(tabId))?.ok).toBe(true);
    const bb = (await page.locator('#ovbox h2').boundingBox())!;
    await page.mouse.move(bb.x + 10, bb.y + 5);
    await page.mouse.click(bb.x + 10, bb.y + 5);
    await expect.poll(() => isShown(page, '#ovbox')).toBe(false);
    // The whole pop-up is gone and the page works: it scrolls, nothing covers it, links work.
    expect(await scrollable(page)).toBe(true);
    expect(await coveredPoints(page)).toBe(0);
    await page.mouse.wheel(0, 600);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await page.locator('#s2 a.more').click();
    expect(await page.evaluate(() => (window as unknown as { clicks: number }).clicks)).toBe(1);
    await expect.poll(async () => (await hideRules()).length).toBe(1);
    // Next visit: the rule removes the pop-up as the pick did.
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(600);
    expect(await page.locator('#ovbox').count()).toBe(1);
    expect(await isShown(page, '#ovbox')).toBe(false);
    expect(await scrollable(page)).toBe(true);
    expect(await coveredPoints(page)).toBe(0);
    await page.locator('#s1 a.more').click();
    expect(await page.evaluate(() => (window as unknown as { clicks: number }).clicks)).toBe(1);
    await page.close();
    await clearRules();
  });
}

test('N1: a pop-up whose removal would leave the page dimmed is refused with the close-button message; a saved rule that would do so is not applied and the user is told once, with Remove rule', async () => {
  await clearRules();
  const { page, tabId } = await open('harbourherald.test', 'interim7b/popup-b2.html');
  await page.waitForSelector('#ovbox');
  // A second dimming layer drawn by <body>'s own pseudo-element: Winnow cannot remove that.
  await page.evaluate(() => {
    const st = document.createElement('style');
    st.textContent = 'body.dim::after { content: ""; position: fixed; inset: 0; background: rgba(0,0,0,.4); z-index: 9000; }';
    document.head.append(st);
    document.body.classList.add('dim');
  });
  expect((await pick(tabId))?.ok).toBe(true);
  const bb = (await page.locator('#ovbox h2').boundingBox())!;
  await page.mouse.move(bb.x + 10, bb.y + 5);
  await page.mouse.click(bb.x + 10, bb.y + 5);
  await expect.poll(() => notice(page)).toMatch(/Use the site’s own close button/);
  expect(await isShown(page, '#ovbox')).toBe(true);
  expect(await isShown(page, '#ovback')).toBe(true);
  expect(await scrollable(page)).toBe(false);
  expect((await hideRules()).length).toBe(0);
  // Without the second layer the pick works and the rule is saved; on a later visit where the
  // page would be left dimmed, the rule is not applied.
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#ovbox');
  await page.waitForTimeout(200);
  expect((await pick(tabId))?.ok).toBe(true);
  const bb2 = (await page.locator('#ovbox h2').boundingBox())!;
  await page.mouse.move(bb2.x + 10, bb2.y + 5);
  await page.mouse.click(bb2.x + 10, bb2.y + 5);
  await expect.poll(async () => (await hideRules()).length).toBe(1);
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = 'body.dim::after { content: ""; position: fixed; inset: 0; background: rgba(0,0,0,.4); z-index: 9000; }';
      document.head.append(st);
      document.body.classList.add('dim');
    });
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(800);
  expect(await isShown(page, '#ovbox')).toBe(true);
  await expect.poll(() => notice(page)).toMatch(/would make this page hard to use, so it was not applied.*Remove rule/);
  await page.close();
  await clearRules();
});

test('N5: a native dialog hidden with the picker is closed on the next visit as the pick did; no "most of the page" message for a small dialog', async () => {
  await clearRules();
  const { page, tabId } = await open('harbourherald.test', 'interim7b/dialog.html');
  await expect.poll(() => page.evaluate(() => (document.getElementById('nl') as HTMLDialogElement).open)).toBe(true);
  expect((await pick(tabId))?.ok).toBe(true);
  const db = (await page.locator('#nl h2').boundingBox())!;
  await page.mouse.move(db.x + 5, db.y + 5);
  await page.mouse.click(db.x + 5, db.y + 5);
  await expect.poll(() => page.evaluate(() => (document.getElementById('nl') as HTMLDialogElement).open)).toBe(false);
  await expect.poll(async () => (await hideRules()).length).toBe(1);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => (document.getElementById('nl') as HTMLDialogElement).open)).toBe(false);
  expect(await isShown(page, '#nl')).toBe(false);
  expect((await notice(page)) ?? '').not.toMatch(/most of the page/);
  // The page is not inert: its links take clicks.
  await page.locator('#s1 a.more').click({ timeout: 3000 });
  expect(await page.evaluate(() => (window as unknown as { clicks: number }).clicks)).toBe(1);
  await page.close();
  await clearRules();
});

// ---------------------------------------------------------------- decision 3, N6: gaps

test('N6: a click in the gap between products is background (nothing hidden, picker stays open); Bigger still reaches the grid', async () => {
  await clearRules();
  const { page, tabId } = await open('marketsquare.test', 'shop.html');
  expect((await pick(tabId))?.ok).toBe(true);
  const a = (await page.locator('.product').nth(0).boundingBox())!;
  const b = (await page.locator('.product').nth(1).boundingBox())!;
  const gx = (a.x + a.width + b.x) / 2;
  const gy = a.y + a.height / 2;
  await page.mouse.move(gx, gy);
  await page.mouse.click(gx, gy);
  await page.waitForTimeout(300);
  expect(await hiddenCount(page)).toBe(0);
  expect((await hideRules()).length).toBe(0);
  // Deliberately: hover a product, Bigger (↑) up to its grid, Enter.
  const ups = await page.evaluate(([x, y]) => {
    let n = 0;
    const host = document.elementsFromPoint(x, y).find((e) => e.tagName !== 'WINNOW-OVERLAY')!;
    for (let e: Element | null = host; e && !e.classList.contains('grid'); e = e.parentElement) n++;
    return n;
  }, [a.x + a.width / 2, a.y + 30]);
  await page.mouse.move(a.x + a.width / 2, a.y + 30);
  for (let i = 0; i < ups; i++) await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect.poll(() => isShown(page, '.grid')).toBe(false);
  await page.close();
  await clearRules();
});

// ---------------------------------------------------------------- decision 4, N4, N7

test('N4: in Manual mode a pick hides the pick and nothing else; content added later is not scanned; the popup credits only the pick to the user', async () => {
  await clearRules();
  await configure(app.sw, BASE, '');
  const { page, tabId } = await open('dailyherald.test', 'news.html');
  expect((await pick(tabId))?.ok).toBe(true);
  const h = (await page.locator('h1, h2').first().boundingBox())!;
  await page.mouse.move(h.x + 10, h.y + h.height / 2);
  await page.mouse.click(h.x + 10, h.y + h.height / 2);
  await expect.poll(() => hiddenCount(page)).toBe(1);
  // The page adds adverts: in Manual mode nothing judges them.
  await page.evaluate(() => {
    for (let i = 0; i < 3; i++) {
      const d = document.createElement('div');
      d.className = 'late-ad';
      d.style.cssText = 'width:300px;padding:10px;border:1px solid #ccc;margin:10px';
      d.innerHTML = `<span>Advertisement</span><a href="http://www.brand${i}.test/go"><img src="/img/280x160/Brand.svg" width="280" height="160" alt=""></a><a href="http://www.brand${i}.test/go">Winter coats – 30% off</a>`;
      document.querySelector('main, body')!.append(d);
    }
  });
  await page.waitForTimeout(1500);
  expect(await hiddenCount(page)).toBe(1);
  const s = await getState(tabId);
  expect(s.judged).toBe(1); // the pick only
  expect(s.hidden).toBe(1);
  expect(s.byYou).toBe(1);
  const popup = await app.context.newPage();
  await popup.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await expect(popup.locator('#headline')).toHaveText('1 item hidden by you');
  await popup.close();
  await page.close();
  await clearRules();
});

test('N7: a hidden item the site redraws stays hidden at once (never painted), and the rule reaches the site’s other open tab', async () => {
  await clearRules();
  await configure(app.sw, { ...BASE, mode: 'auto' }, '');
  const { page, tabId } = await open('marketsquare.test', 'shop.html');
  const other = await open('marketsquare.test', 'shop.html?tab=2');
  await page.bringToFront();
  await waitForQuiet(app.sw, tabId, { quietMs: 600, timeoutMs: 20000 });
  expect((await pick(tabId))?.ok).toBe(true);
  const p = (await page.locator('.product[gt-name="product-3"]').boundingBox())!;
  await page.mouse.move(p.x + p.width / 2, p.y + 20);
  await page.mouse.click(p.x + p.width / 2, p.y + 20);
  // The pointer was on the product's picture: that is what is hidden.
  const IMG = '.product[gt-name="product-3"] img';
  await expect.poll(() => isShown(page, IMG)).toBe(false);
  expect(await isShown(page, '.product[gt-name="product-3"] a.title')).toBe(true);
  await expect.poll(async () => (await hideRules()).length).toBe(1);
  // The site redraws the grid with the same markup; is the product visible at the next frame?
  const seen = await page.evaluate(async () => {
    // As a framework does: render the grid again from the site's own template (the page's
    // original markup), three times.
    const src = await (await fetch(location.href)).text();
    const tpl = new DOMParser().parseFromString(src, 'text/html').querySelector('.grid')!.innerHTML;
    const g = document.querySelector('.grid')!;
    const shown = (e: Element) => {
      for (let a: Element | null = e; a; a = a.parentElement) if (getComputedStyle(a).display === 'none' || getComputedStyle(a).visibility === 'hidden') return false;
      return true;
    };
    const out: boolean[] = [];
    for (let n = 0; n < 3; n++) {
      g.innerHTML = tpl;
      // Checked at the next frame, before it is painted.
      out.push(await new Promise<boolean>((r) => requestAnimationFrame(() => r(shown(document.querySelector('.product[gt-name="product-3"] img')!)))));
      await new Promise((r) => setTimeout(r, 300));
    }
    return out;
  });
  expect(seen).toEqual([false, false, false]);
  // The other tab of the same site hides it too, without a reload.
  await expect.poll(() => isShown(other.page, IMG), { timeout: 5000 }).toBe(false);
  await other.page.close();
  await page.close();
  await clearRules();
  await configure(app.sw, BASE, '');
});

// ---------------------------------------------------------------- decision 5, N3, N17: focus and the notice

test('N3: after a mouse pick focus stays where it was, Space scrolls the page and does not undo, and the notice closes after 8 s', async () => {
  test.setTimeout(60_000);
  await clearRules();
  const { page, tabId } = await open('harbourherald.test', 'interim7b/ad-frame.html');
  expect((await pick(tabId))?.ok).toBe(true);
  const sb = (await page.locator('#s1 h2').boundingBox())!;
  await page.mouse.move(sb.x + 10, sb.y + 5);
  await page.mouse.click(sb.x + 10, sb.y + 5);
  await expect.poll(() => notice(page)).toMatch(/Hidden\. Winnow will hide this/);
  expect(await focusOnUndo(page)).toBe(false);
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  expect(await isShown(page, '#s1 h2')).toBe(false);
  await expect.poll(async () => (await hideRules()).length).toBe(1);
  // Closes on time, even with the pointer resting on it.
  await page.waitForTimeout(8600);
  expect(await notice(page)).toBeNull();
  await page.close();
  await clearRules();
});

test('N3 + N17: after a keyboard pick Undo has focus; Esc dismisses the notice; after Undo focus returns to where it was before the picker', async () => {
  await clearRules();
  const { page, tabId } = await open('harbourherald.test', 'interim7b/ad-frame.html');
  await page.locator('header a').first().focus();
  expect((await pick(tabId))?.ok).toBe(true);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect.poll(() => hiddenCount(page)).toBe(1);
  await expect.poll(() => focusOnUndo(page)).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => notice(page)).toBeNull();
  expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('Home');
  // Pick again with the keyboard and press Undo: focus goes back to the link.
  expect((await pick(tabId))?.ok).toBe(true);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect.poll(() => focusOnUndo(page)).toBe(true);
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe('Home');
  await page.close();
  await clearRules();
});

// ---------------------------------------------------------------- decision 6, N11, N15, N16

/** The picker's bar (inside a closed shadow root): found and measured through CDP. */
async function pickerBar(page: Page): Promise<{ x: number; y: number; w: number; h: number; lines: number } | null> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    type N = { nodeId: number; nodeName: string; attributes?: string[]; children?: N[]; shadowRoots?: N[] };
    let bar: N | null = null;
    const walk = (n: N) => {
      if (bar) return;
      const a = n.attributes ?? [];
      const ci = a.indexOf('class');
      if (n.nodeName === 'DIV' && ci >= 0 && /(^| )bar( |$)/.test(a[ci + 1]!) && a.includes('role') && a[a.indexOf('role') + 1] === 'dialog') bar = n;
      for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c);
    };
    walk(root as N);
    if (!bar) return null;
    const { model } = await cdp.send('DOM.getBoxModel', { nodeId: (bar as N).nodeId });
    const q = model.border;
    const x = Math.min(q[0]!, q[6]!);
    const y = Math.min(q[1]!, q[3]!);
    return { x, y, w: Math.max(q[2]!, q[4]!) - x, h: Math.max(q[5]!, q[7]!) - y, lines: Math.round((Math.max(q[5]!, q[7]!) - y - 16) / 26) };
  } finally {
    await cdp.detach();
  }
}

test('N11: the bar keeps to two lines at 320 px and sits at the window’s bottom edge inside a transformed dialog', async () => {
  const { page, tabId } = await open('harbourherald.test', 'interim7b/ad-frame.html', 320, 640);
  expect((await pick(tabId))?.ok).toBe(true);
  const narrow = (await pickerBar(page))!;
  expect(narrow).not.toBeNull();
  expect(narrow.h).toBeLessThanOrEqual(80); // two lines of text or buttons, with padding
  expect(narrow.x).toBeGreaterThanOrEqual(0);
  expect(narrow.x + narrow.w).toBeLessThanOrEqual(320);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.evaluate(() => {
    const d = document.createElement('dialog');
    d.id = 'tdlg';
    d.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);margin:0;width:420px;max-height:260px;overflow:auto;border:0;border-radius:12px;padding:24px';
    d.innerHTML = '<h2>Members only</h2><p>' + 'Sign in to read on. '.repeat(20) + '</p><button>Close</button>';
    document.body.append(d);
    d.showModal();
  });
  expect((await pick(tabId))?.ok).toBe(true);
  const inDialog = (await pickerBar(page))!;
  expect(inDialog.h).toBeLessThanOrEqual(60);
  expect(900 - (inDialog.y + inDialog.h)).toBeLessThanOrEqual(24); // at the window's bottom edge
  // The dialog gains no scrollbars from the bar.
  expect(await page.evaluate(() => { const d = document.getElementById('tdlg')!; return d.scrollWidth <= d.clientWidth; })).toBe(true);
  await page.keyboard.press('Escape');
  await page.close();
});

test('N16 + N15: Winnow’s own layers are left-to-right on a right-to-left page and are not printed', async () => {
  await clearRules();
  const { page, tabId } = await open('harbourherald.test', 'interim7b/ad-frame.html');
  await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
  expect((await pick(tabId))?.ok).toBe(true);
  const sb = (await page.locator('#s1 h2').boundingBox())!;
  await page.mouse.move(sb.x + 10, sb.y + 5);
  await page.mouse.click(sb.x + 10, sb.y + 5);
  await expect.poll(() => notice(page)).toMatch(/Hidden/);
  const dirs = await page.evaluate(() => [...document.querySelectorAll('winnow-overlay')].map((h) => getComputedStyle(h).direction));
  expect(dirs.length).toBeGreaterThan(0);
  expect(dirs.every((d) => d === 'ltr')).toBe(true);
  await page.emulateMedia({ media: 'print' });
  const printed = await page.evaluate(() => [...document.querySelectorAll('winnow-overlay')].map((h) => getComputedStyle(h).display));
  expect(printed.every((d) => d === 'none')).toBe(true);
  await page.emulateMedia({ media: 'screen' });
  await page.close();
  await clearRules();
});
