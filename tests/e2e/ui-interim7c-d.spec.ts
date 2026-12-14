// Third interim review (reviews/fable-interim7c): F5 (what is hidden is always counted, listed
// and reversible, also after quick in-page navigations) and F18 (a held space never closes in
// view, closes out of view without moving anything, and does not follow the reader to a new page).
import { expect, test, type Page } from '@playwright/test';
import { configure } from '../harness.mjs';
import { BASE, getState, msg, open, setup, sleep, type App } from './interim7c-helpers';

let app: App;
let port: number;
let close: () => Promise<void>;
test.beforeAll(async () => ({ app, port, close } = await setup('auto')));
test.afterAll(() => close());

const HOST = 'tidetimes.test';
const home = () => `http://${HOST}:${port}/app/home`;
const marks = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll('[data-winnow]')].filter((e) => ['none', 'hidden'].includes(getComputedStyle(e).display === 'none' ? 'none' : getComputedStyle(e).visibility)).map((e) => e.id || e.className));
const badge = (tabId: number) => app.sw.evaluate((tabId) => chrome.action.getBadgeText({ tabId }), tabId);
async function popup(tabId: number) {
  const p = await app.context.newPage();
  await p.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await expect(p.locator('#headline')).not.toHaveText('Loading…');
  return p;
}

test('F5: after two route changes within half a second the count, the badge and the popup match what is hidden, and it can be shown', async () => {
  test.setTimeout(150_000);
  const wrong: string[] = [];
  let last: { page: Page; tabId: number } | null = null;
  for (const gap of [20, 60, 120, 180, 260, 400]) {
    if (last) await last.page.close(); // one tab with this address at a time (tabs are found by it)
    const { page, tabId } = await open(app, home());
    await expect.poll(async () => (await getState(app, tabId)).hidden, { timeout: 15000 }).toBe(2);
    await page.click('#go-sport');
    await sleep(gap);
    await page.click('#go-home');
    await sleep(3200);
    const m = await marks(page);
    const st = await getState(app, tabId);
    const b = await badge(tabId);
    if (m.length !== 2 || st.hidden !== m.length || b !== String(m.length)) wrong.push(`gap ${gap}: hidden on the page ${m.join(',')}; state ${st.hidden}; badge "${b}"`);
    last = { page, tabId };
  }
  expect(wrong).toEqual([]);
  const p = await popup(last!.tabId);
  await expect(p.locator('#headline')).toContainText('2');
  await p.close();
  await msg(app, last!.tabId, { type: 'reveal', on: true });
  expect(await marks(last!.page)).toEqual([]);
  await msg(app, last!.tabId, { type: 'reveal', on: false });
  await sleep(400);
  expect((await marks(last!.page)).length).toBe(2);
  await last!.page.close();
});

test('F5: a site that puts a kept copy of a page back does not bring back something hidden that nothing lists', async () => {
  const { page, tabId } = await open(app, home());
  await expect.poll(async () => (await getState(app, tabId)).hidden, { timeout: 15000 }).toBe(2);
  // A router that keeps the HTML of a view, markers of other scripts included: here of a card
  // that is not an advert (as if its content had changed since), and of the two adverts.
  await page.evaluate(() => {
    const v = document.getElementById('view')!;
    document.getElementById('home-p1')!.setAttribute('data-winnow', 'hide');
    const kept = v.innerHTML;
    history.pushState({}, '', '/app/travel');
    v.innerHTML = '<h1>Travel</h1><p>Nothing here.</p>';
    setTimeout(() => {
      history.pushState({}, '', '/app/home');
      v.innerHTML = kept;
    }, 700);
  });
  await sleep(4000);
  const m = await marks(page);
  expect(m.sort()).toEqual(['adA', 'adA2']);
  expect((await getState(app, tabId)).hidden).toBe(2);
  await msg(app, tabId, { type: 'reveal', on: true });
  expect(await marks(page)).toEqual([]);
  await page.close();
});

test('F5: a site that keeps the nodes of a page and puts them back: what is hidden then is counted and can be shown', async () => {
  const { page, tabId } = await open(app, home());
  await expect.poll(async () => (await getState(app, tabId)).hidden, { timeout: 15000 }).toBe(2);
  await page.evaluate(() => {
    const v = document.getElementById('view')!;
    const kept = [...v.childNodes];
    history.pushState({}, '', '/app/travel');
    v.innerHTML = '<h1>Travel</h1><p>Nothing here.</p>';
    setTimeout(() => {
      history.pushState({}, '', '/app/home');
      v.replaceChildren(...kept);
    }, 1500);
  });
  await sleep(1100);
  expect((await getState(app, tabId)).hidden).toBe(0);
  await sleep(3500);
  expect((await marks(page)).sort()).toEqual(['adA', 'adA2']);
  expect((await getState(app, tabId)).hidden).toBe(2);
  expect(await badge(tabId)).toBe('2');
  await page.close();
});

/** A long page, the reader scrolling, a late advert in view. Without scroll anchoring the browser cannot hide a jump. */
async function lateHold(anchoring = false): Promise<{ page: Page; tabId: number }> {
  const { page, tabId } = await open(app, home());
  await expect.poll(async () => (await getState(app, tabId)).hidden, { timeout: 15000 }).toBe(2);
  await page.evaluate((anchoring) => {
    if (!anchoring) for (const e of [document.documentElement, document.body]) e.style.setProperty('overflow-anchor', 'none');
    const v = document.getElementById('view')!;
    for (let i = 0; i < 60; i++) {
      const p = document.createElement('p');
      p.id = `more-${i}`;
      p.textContent = `More story paragraph ${i}. The council approved the plan on Tuesday after a long debate about the route and the cost of the new road.`;
      v.append(p);
    }
  }, anchoring);
  await page.mouse.move(600, 500);
  await page.mouse.wheel(0, 500);
  await sleep(700);
  await page.evaluate((port) => {
    const ps = [...document.querySelectorAll<HTMLElement>('#view p')];
    const at = ps.find((p) => p.getBoundingClientRect().top > 250)!;
    at.insertAdjacentHTML('beforebegin', `<div class="adunit" id="late"><span class="lbl">Advertisement</span><a href="http://www.brandshop.test:${port}/landing?c=late"><img src="/img/600x180/Late.svg" width="600" height="180" alt=""></a></div>`);
  }, port);
  await expect.poll(() => page.locator('#late').getAttribute('data-winnow'), { timeout: 10000 }).toBe('hold');
  await sleep(500);
  return { page, tabId };
}

for (const anchoring of [false, true]) test(`F18: a held space stays while it is in view, and closes out of view without moving what the reader sees (scroll anchoring ${anchoring ? 'on' : 'off'})`, async () => {
  const { page, tabId } = await lateHold(anchoring);
  const top = (sel: string) => page.evaluate((sel) => document.querySelector(sel)!.getBoundingClientRect().top, sel);
  const follow = await page.evaluate(() => `#${document.querySelector('#late')!.nextElementSibling!.id}`);
  // Three wheel steps with the space in view: the text moves by the scroll and nothing else.
  for (let i = 0; i < 3; i++) {
    const y0 = await page.evaluate(() => scrollY);
    const t0 = await top(follow);
    await page.mouse.wheel(0, 60);
    await sleep(900);
    const dy = (await page.evaluate(() => scrollY)) - y0;
    expect(dy).toBeGreaterThan(0);
    expect(Math.abs((await top(follow)) - (t0 - dy))).toBeLessThan(1);
    expect(await page.locator('#late').getAttribute('data-winnow')).toBe('hold');
  }
  // Past it: every frame of the scroll and of the rest after it is recorded. In the frame where
  // the space closes (the scroll rests by then) a paragraph in view is where it was the frame before.
  const moved = page.evaluate(async () => {
    const late = document.querySelector('#late')!;
    const ps = [...document.querySelectorAll<HTMLElement>('#view p')];
    const start = performance.now();
    let prev: { tops: number[]; y: number } | null = null;
    while (performance.now() - start < 9000) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = { tops: ps.map((p) => p.getBoundingClientRect().top), y: scrollY };
      if (late.getAttribute('data-winnow') === 'hide') {
        const jumps = now.tops.map((t, i) => (t > 0 && t < innerHeight ? Math.abs(t - prev!.tops[i]!) : 0));
        await new Promise((r) => setTimeout(r, 1500));
        const later = ps.map((p) => p.getBoundingClientRect().top);
        return { closed: true, up: prev!.y - now.y, jump: Math.max(...jumps), after: Math.max(...later.map((t, i) => (t > 0 && t < innerHeight ? Math.abs(t - now.tops[i]!) : 0))) };
      }
      prev = now;
    }
    return { closed: false, up: 0, jump: 0, after: 0 };
  });
  await page.mouse.wheel(0, 1200);
  const m = await moved;
  expect(m.closed).toBe(true);
  expect(m.up).toBeGreaterThan(150); // the scroll position made up for the closed space
  expect(m.jump).toBeLessThan(1.5);
  expect(m.after).toBeLessThan(1.5);
  expect((await getState(app, tabId)).hidden).toBe(3);
  await page.close();
});

test('F18: with two columns in view of which one would move, the space stays held until it can close unseen', async () => {
  const { page } = await lateHold();
  await page.evaluate(() => {
    const aside = document.createElement('aside');
    aside.id = 'aside';
    aside.style.cssText = 'position:absolute;left:8px;top:0;width:240px;font:14px Arial';
    aside.innerHTML = Array.from({ length: 80 }, (_, i) => `<p style="margin:0;height:60px">Side note ${i}</p>`).join('');
    document.body.append(aside);
  });
  await page.mouse.wheel(0, 1200);
  await sleep(1800);
  const t = () => page.evaluate(() => [...document.querySelectorAll('#view p, #aside p')].filter((p) => p.getBoundingClientRect().top > 0 && p.getBoundingClientRect().top < innerHeight).map((p) => Math.round(p.getBoundingClientRect().top)));
  const a = await t();
  await sleep(1500);
  expect(await t()).toEqual(a);
  expect(await page.locator('#late').getAttribute('data-winnow')).toBe('hold');
  await page.evaluate(() => document.getElementById('aside')!.remove());
  await page.mouse.wheel(0, 120);
  await expect.poll(() => page.locator('#late').getAttribute('data-winnow'), { timeout: 5000 }).toBe('hide');
  await page.close();
});

test('F18: after an in-page navigation the new page starts without held boxes; an address change while scrolling leaves them alone', async () => {
  const { page } = await lateHold();
  // An endless article list: the address changes with the scroll, the page does not.
  await page.evaluate(() => history.replaceState({}, '', '/app/home/part-2'));
  await sleep(1500);
  expect(await page.locator('#late').getAttribute('data-winnow')).toBe('hold');
  // The reader goes to another page of the site.
  await page.evaluate(() => scrollTo(0, 0));
  await sleep(300);
  for (const id of ['#go-sport', '#go-home']) {
    await page.click(id);
    await sleep(2500);
    const s = await page.evaluate(() => [...document.querySelectorAll('.adunit')].map((e) => `${e.id}:${e.getAttribute('data-winnow')}`));
    expect(s.length).toBeGreaterThan(0);
    expect(s.filter((x) => !x.endsWith(':hide'))).toEqual([]);
  }
  await page.close();
  await configure(app.sw, { ...BASE, mode: 'auto' }, '');
});

test('F17: an advert with its own label inserted while the reader is on the page is blank within a few frames', async () => {
  const { page } = await lateHold();
  const frames = await page.evaluate(async (port) => {
    const at = [...document.querySelectorAll<HTMLElement>('#view p')].find((p) => p.getBoundingClientRect().top > 400)!;
    at.insertAdjacentHTML('beforebegin', `<div class="adunit" id="late2"><span class="lbl">Advertisement</span><a href="http://www.brandshop.test:${port}/landing?c=late2"><img src="/img/600x180/Second.svg" width="600" height="180" alt=""></a></div>`);
    const el = document.getElementById('late2')!;
    let n = 0; // frames drawn with the advert showing (a count, not a time: this machine is busy)
    const t = performance.now();
    while (performance.now() - t < 5000) {
      await new Promise((r) => requestAnimationFrame(r));
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') break;
      n++;
    }
    return n;
  }, port);
  expect(frames).toBeLessThanOrEqual(3);
  await page.close();
});

test('the badge survives a route change that leaves the same two ads on screen', async () => {
  const { page, tabId } = await open(app, home());
  try {
    await expect.poll(() => badge(tabId)).toBe('2');
    // No DOM changes and no new model replies to repair an erased summary.
    await page.evaluate(() => history.pushState({}, '', '?edition=evening'));
    await page.waitForTimeout(2200);
    expect((await marks(page)).length).toBe(2);
    expect((await getState(app, tabId)).hidden).toBe(2);
    expect(await badge(tabId)).toBe('2');
  } finally { await page.close(); }
});
