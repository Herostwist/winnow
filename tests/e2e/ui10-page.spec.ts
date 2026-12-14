// Round 10: adverts drawn by web components are not "empty ad slots" and a later look at the page
// is no scan (G5); held spaces in a side column (G10); the welcome page opens once (G12); a tab
// whose extension went away (G14); a merged block and its parts (G15).
import { chmod, cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';
import { DIST } from '../harness.mjs';
// @ts-expect-error plain JS module without types
import { serve as serve7c } from '../../fixtures/interim7c/server.mjs';
import { getState, open, setup10, sleep, type App } from './ui10-helpers.ts';

const PIC = (n: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='300' height='150'><rect width='300' height='150' fill='#8ab'/><text x='20' y='80'>${n}</text></svg>`)}`;
const HEAD = (t: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${t}</title><style>body{margin:0;font:16px/1.5 sans-serif}html,body{overflow-anchor:none}.unit{border:1px solid #ddd;padding:8px}.lbl{display:block;font-size:11px;color:#777}</style>`;
const P = (n: number, id = 'p') => Array.from({ length: n }, (_, i) => `<p id="${id}${i}">Paragraph ${i}. The weir gates were opened on Tuesday after a long debate about the level of the river and the cost of the works, which begin again in the spring.</p>`).join('');
const COLUMNS = `${HEAD('Two columns')}<style>#w{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:30px;width:1100px;margin:auto}aside div.note{height:150px;border:1px solid #ccc;margin-bottom:16px}</style><div id="w"><main><h1>High water</h1>${P(70)}</main><aside>${Array.from({ length: 24 }, (_, i) => `<div class="note" id="n${i}"><h3>Most read ${i}</h3><p>Ferry times for the winter.</p></div>`).join('')}</aside></div>`;
const WIDGET = `${HEAD('Widget')}<main><h1>High water</h1>${P(40)}<section id="more"><h3>You may also like</h3><div id="row">${Array.from({ length: 5 }, (_, i) => `<div class="unit tile" style="height:{{H}}px;overflow:hidden"><a href="http://www.larkspur.test:{{PORT}}/offer?id=${i}"><img src="${PIC('k')}" width="180" height="100" alt=""><br>A kettle for every kitchen, number ${i}</a><span class="lbl">Sponsored</span></div>`).join('')}</div></section>${P(20, 'q')}</main>
<script>window.__back=0;const was=new Set();const look=()=>{for(const t of document.querySelectorAll('.tile')){if(!t.getClientRects().length)was.add(t);else if(was.has(t))window.__back++}requestAnimationFrame(look)};requestAnimationFrame(look)</script>`;
const OFFERS = `${HEAD('Offers')}<main><h1>High water</h1><div class="unit" id="one"><span class="lbl">Advertisement</span><a href="http://www.larkspur.test:{{PORT}}/offer?id=1"><img src="${PIC('a')}" width="600" height="150" alt=""></a></div>${P(12)}</main>`;

let app: App;
let port = 0;
let close: () => Promise<void>;
test.beforeAll(async () => void ({ app, port, close } = await setup10('auto', { '/columns': COLUMNS, '/widget': WIDGET.replaceAll('{{H}}', '96'), '/latewidget': WIDGET.replaceAll('{{H}}', '96').replace('</div></section>', '<p id="spare" style="height:96px">The next part of this row is on its way; it takes a little longer than the others, so here is a line about the weir to read meanwhile.</p></div></section>'), '/tallwidget': WIDGET.replaceAll('{{H}}', '420').replace('</div></section>', '<p id="spare" style="height:190px">The next part of this row is on its way; it takes a little longer than the others, so here is a line about the weir to read meanwhile.</p></div></section>'), '/offers': OFFERS })));
test.afterAll(async () => close?.());
const at = (host: string, p: string) => `http://${host}.test:${port}${p}`;
const badge = (tabId: number) => app.sw.evaluate((tabId) => chrome.action.getBadgeText({ tabId }), tabId);
async function popup(tabId: number): Promise<Page> {
  const p = await app.context.newPage();
  await p.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await expect(p.locator('#headline')).not.toHaveText('Loading…');
  return p;
}

test('G5: adverts with a picture and words inside web components are counted as adverts, not empty ad slots', async () => {
  // The page of nested components already used for F12 (fixtures/interim7c), on its own server.
  const sv = (await serve7c()) as { port: number; close: () => void };
  const { page, tabId } = await open(app, `http://riverdesk.test:${sv.port}/deep.html`);
  await expect.poll(async () => (await getState(app, tabId)).hidden, { timeout: 12_000 }).toBeGreaterThan(0);
  await sleep(2000);
  const s = (await getState(app, tabId)) as unknown as { hidden: number; empty: number };
  expect(s.empty).toBe(0);
  const p = await popup(tabId);
  await expect(p.locator('#headline')).toHaveText(new RegExp(`^${s.hidden} ads? hidden$`));
  await p.close();
  await page.close();
  sv.close();
});

test('G5: on a page that keeps adding parts, the badge and the popup do not say "scanning" after the scan is done', async () => {
  const { page, tabId } = await open(app, at('busydesk', '/widget'));
  await expect.poll(async () => (await getState(app, tabId)).phase, { timeout: 12_000 }).toBe('done');
  await sleep(1000);
  // A slow computer: each look at the new parts takes long enough for a report to go out meanwhile.
  const cdp = await app.context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 12 });
  await page.evaluate(() => {
    let n = 0;
    setInterval(() => {
      const d = document.createElement('section');
      d.innerHTML = Array.from({ length: 120 }, () => `<div style="width:300px;height:80px"><h3><a href="/read/${++n}">River story ${n}</a></h3><p>The weir gates were opened on Tuesday.</p></div>`).join('');
      document.querySelector('main')!.append(d);
    }, 360);
  });
  await app.sw.evaluate(() => {
    const g = globalThis as unknown as { __badges?: string[] };
    g.__badges = [];
    const set = chrome.action.setBadgeText.bind(chrome.action);
    chrome.action.setBadgeText = ((d: { text?: string }) => {
      g.__badges!.push(d.text ?? '');
      return set(d);
    }) as typeof chrome.action.setBadgeText;
  });
  const p = await popup(tabId);
  const heads = p.evaluate(async () => {
    const out = new Set<string>();
    const h = document.getElementById('headline')!;
    new MutationObserver(() => out.add(h.textContent ?? '')).observe(h, { childList: true, subtree: true, characterData: true });
    await new Promise((r) => setTimeout(r, 7000));
    return [...out];
  });
  const seen = [...await heads, ...await app.sw.evaluate(() => (globalThis as unknown as { __badges: string[] }).__badges)];
  expect(seen.filter((x) => /…/.test(x))).toEqual([]);
  await p.close();
  await page.close();
});

test('G10: a held space in a side column closes once the reader has scrolled past it, and the text does not move', async () => {
  const { page, tabId } = await open(app, at('sidecol', '/columns'));
  await expect.poll(async () => (await getState(app, tabId)).phase, { timeout: 12_000 }).toBe('done');
  await page.mouse.move(400, 400);
  await page.mouse.wheel(0, 400);
  await sleep(900);
  await page.evaluate((port) => {
    const n = [...document.querySelectorAll('.note')].find((e) => e.getBoundingClientRect().top > 250)!;
    n.insertAdjacentHTML('beforebegin', `<div class="unit" id="late" style="height:220px;box-sizing:border-box"><span class="lbl">Advertisement</span><a href="http://www.larkspur.test:${port}/offer?id=9">A kettle for the boat, ten per cent off this week</a></div>`);
  }, port);
  await expect.poll(() => page.locator('#late').getAttribute('data-winnow'), { timeout: 10_000 }).toBe('hold');
  await sleep(800);
  expect(await page.locator('#late').getAttribute('data-winnow')).toBe('hold');
  // Every frame from here: the text moves by the scroll and by nothing else.
  await page.evaluate(() => {
    const w = window as unknown as { __odd: number };
    w.__odd = 0;
    const off = () => document.getElementById('p40')!.getBoundingClientRect().top + scrollY;
    const base = off();
    const f = () => { if (Math.abs(off() - base) > 1) w.__odd++; requestAnimationFrame(f); };
    f();
  });
  await page.mouse.wheel(0, 1100);
  await sleep(1200);
  await page.mouse.wheel(0, 300);
  await sleep(1200);
  expect(await page.locator('#late').getAttribute('data-winnow')).toBe('hide');
  expect(await page.evaluate(() => (window as unknown as { __odd: number }).__odd)).toBe(0);
  await page.close();
});

test('G15: parts hidden one by one are never drawn again while their whole block is hidden', async () => {
  test.setTimeout(120_000);
  let back = 0;
  for (let i = 0; i < 3; i++) {
    const { page, tabId } = await open(app, at(`blocks${i}`, '/latewidget'));
    await expect.poll(async () => (await getState(app, tabId)).hidden, { timeout: 12_000 }).toBeGreaterThan(0);
    await sleep(900);
    expect(await page.evaluate(() => [...document.querySelectorAll('.tile')].filter((t) => t.getClientRects().length).length)).toBe(0);
    // Now the row holds nothing else, and the next answer makes one block of it.
    await page.evaluate((port) => {
      document.getElementById('spare')!.remove();
      document.querySelector('main')!.insertAdjacentHTML('beforeend', `<div class="unit" id="next"><span class="lbl">Advertisement</span><a href="http://www.larkspur.test:${port}/offer?id=77">A kettle for the boat, ten per cent off this week</a></div>`);
    }, port);
    await expect.poll(() => page.evaluate(() => !!document.querySelector('#more[data-winnow=hide], #row[data-winnow=hide]')), { timeout: 8000 }).toBe(true);
    await sleep(600);
    back += await page.evaluate(() => (window as unknown as { __back: number }).__back);
    expect(await page.locator('.tile').first().isVisible()).toBe(false);
    await page.close();
  }
  expect(back, 'frames with a once-hidden part in view of the page').toBe(0);
});

test('G15: a block too large to hide as one keeps its parts hidden, and they are what is counted', async () => {
  const { page, tabId } = await open(app, at('tallblocks', '/tallwidget'));
  const drawn = () => page.evaluate(() => [...document.querySelectorAll('.tile')].filter((t) => t.checkVisibility({ visibilityProperty: true })).length);
  await expect.poll(async () => (await getState(app, tabId)).hidden, { timeout: 12_000 }).toBe(5);
  await sleep(900);
  expect(await drawn()).toBe(0);
  // The row now holds nothing else: the next answer would make one block of it, which is too large.
  await page.evaluate((port) => {
    document.getElementById('spare')!.remove();
    document.querySelector('main')!.insertAdjacentHTML('beforeend', `<div class="unit" id="next"><span class="lbl">Advertisement</span><a href="http://www.larkspur.test:${port}/offer?id=77">A kettle for the boat, ten per cent off this week</a></div>`);
  }, port);
  await sleep(3500);
  expect(await drawn(), 'adverts back in view').toBe(0);
  expect((await getState(app, tabId)).hidden).toBe(5);
  await page.close();
});

test('G14: when the extension goes away, an open tab keeps its hides, also when the page changes later', async () => {
  const own = await setup10('auto', { '/offers': OFFERS });
  try {
    const { page, tabId } = await open(own.app, `http://orphan.test:${own.port}/offers`);
    await expect.poll(async () => (await getState(own.app, tabId)).hidden, { timeout: 12_000 }).toBe(1);
    await own.app.sw.evaluate(() => void chrome.runtime.reload()).catch(() => undefined);
    await sleep(1500);
    for (let i = 0; i < 3; i++) {
      await page.evaluate((i) => document.querySelector('main')!.insertAdjacentHTML('beforeend', `<section><h2>Late news ${i}</h2><p>The ferry is running again after the storm.</p><div class="unit"><span class="lbl">Advertisement</span><a href="http://www.larkspur.test/offer?id=${i}">A kettle for the boat, ten per cent off this week</a></div></section>`), i);
      await sleep(900);
      expect(await page.locator('#one').isVisible(), `after change ${i + 1}`).toBe(false);
    }
  } finally {
    await own.close().catch(() => undefined);
  }
});

test('G12: the welcome page opens on the first install, and not again after an update when Finish was never pressed', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'winnow-upd-'));
  const ext = path.join(dir, 'Winnow');
  await cp(DIST, ext, { recursive: true });
  for (const f of ['', ...((await readdir(ext, { recursive: true })) as string[])]) await chmod(path.join(ext, f), 0o755); // a frozen build is read-only
  const start = () => chromium.launchPersistentContext(path.join(dir, 'profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-first-run', '--disable-gpu'] });
  const welcomes = async (c: Awaited<ReturnType<typeof start>>) => {
    await sleep(2500);
    return c.pages().filter((p) => p.url().includes('onboarding.html')).length;
  };
  try {
    let c = await start();
    expect(await welcomes(c)).toBe(1);
    for (const p of c.pages()) if (p.url().includes('onboarding.html')) await p.close();
    await c.close();
    const mf = path.join(ext, 'manifest.json');
    const m = JSON.parse(await readFile(mf, 'utf8')) as { version: string };
    await writeFile(mf, JSON.stringify({ ...m, version: '0.2.99' }, null, 2));
    c = await start();
    expect(await welcomes(c)).toBe(0);
    await c.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
