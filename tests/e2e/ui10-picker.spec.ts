// Round 10: the outline is the promise (G2); keys while the picker or its notice is open (G7, G9);
// a saved rule on a pop-up the site has rebuilt (G3); the ways out of a hidden pop-up.
import { test, expect, type Page } from '@playwright/test';
// @ts-expect-error plain JS module without types
import { pageFor } from '../../fixtures/ui10/layouts.mjs';
import { hideRules, open, pick, rect, reset10, setup10, sleep, ui, wrongs, type App } from './ui10-helpers.ts';

const TEXT = Array.from({ length: 40 }, (_, i) => `<p>The slipway was mended in time for the regatta, says note ${i}.</p>`).join('');
const PANEL = `<!doctype html><meta charset=utf-8><title>Panel</title><style>body{margin:0;font:16px sans-serif}dialog{width:560px;padding:20px}.card{border:1px solid #bbb;border-radius:6px;padding:14px;margin:12px 0;min-height:80px}</style>
<div id="story"><h1>Regatta week</h1>${TEXT}</div>
<dialog id="panel"><h2>Your shelf</h2><div class="card" id="paid"><small>Sponsored</small><p>Larkspur Kettles: ten per cent off</p></div><div class="card" id="kept"><h3>Saved reading</h3><p>Three pieces about the old harbour.</p></div><button id="done">Close</button></dialog>
<script>document.getElementById('panel').showModal()</script>`;
const FRAMED = `<!doctype html><meta charset=utf-8><title>Framed</title><h1>Two windows</h1><p id="first" style="width:500px;height:70px">A paragraph that can be picked.</p><iframe id="fr" src="/inner" width="400" height="160"></iframe>${TEXT}
<script>window.__keys=[];for(const t of ['keydown','keyup','keypress'])for(const o of [window,document])o.addEventListener(t,e=>window.__keys.push(t+':'+e.key),true)</script>`;
const INNER = `<!doctype html><meta charset=utf-8><input id="q"><script>window.__keys=[];for(const t of ['keydown','keyup','keypress'])addEventListener(t,e=>window.__keys.push(t+':'+e.key),true)</script>`;

let app: App;
let port = 0;
let close: () => Promise<void>;
let pages: Record<string, string>;
test.beforeAll(async () => {
  pages = { '/panel': PANEL, '/framed': FRAMED, '/inner': INNER };
  ({ app, port, close } = await setup10('manual', pages));
});
test.afterAll(async () => close?.());
test.beforeEach(() => reset10(app));
const at = (host: string, path: string) => `http://${host}.test:${port}${path}`;
const over = async (page: Page, sel: string, dx = 30, dy = 12) => {
  const b = (await rect(page, sel))!;
  await page.mouse.move(b.x + dx, b.y + dy, { steps: 4 });
  await sleep(150);
  return { x: b.x + dx, y: b.y + dy };
};
const size = (label: string) => (/(\d+) × (\d+)/.exec(label) ?? []).slice(1).map(Number);

test('G2: pointing at any part of a simple pop-up outlines and names the whole; the click hides it', async () => {
  const { page, tabId, cdp } = await open(app, at('gullcove', '/layout/veil-beside-sheet'));
  const box = (await rect(page, '#sheet'))!;
  await pick(app, tabId);
  for (const part of ['#sheet h2', '#sheet p', '#sheet input']) {
    await over(page, part);
    const l = (await ui(cdp)).picker!.label;
    expect(l, part).toMatch(/^Pop-up/);
    expect(size(l)).toEqual([Math.round(box.w), Math.round(box.h)]);
  }
  const p = await over(page, '#sheet h2');
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await ui(cdp)).toast).toMatch(/hide this pop-up/);
  expect(await rect(page, '#sheet')).toBeNull();
  await page.close();
});

test('G2: Smaller goes inside the pop-up; the part picked goes alone, also on the next visit', async () => {
  const u = at('gullcove2', '/layout/veil-beside-sheet');
  const { page, tabId, cdp } = await open(app, u);
  await pick(app, tabId);
  await over(page, '#sheet p');
  await page.keyboard.press('ArrowDown');
  await sleep(100);
  expect((await ui(cdp)).picker!.label).not.toMatch(/^Pop-up/);
  const p = await over(page, '#sheet p');
  const l = (await ui(cdp)).picker!.label;
  expect(l).toMatch(/in this pop-up/);
  expect(size(l)[1]).toBeLessThan(80);
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await ui(cdp)).toast).toMatch(/Winnow will hide this on/);
  const left = async () => [await rect(page, '#sheet p'), !!(await rect(page, '#sheet')), !!(await rect(page, '#veil'))];
  expect(await left()).toEqual([null, true, true]);
  await expect.poll(async () => (await hideRules(app)).length).toBe(1);
  await page.goto('about:blank');
  await page.goto(u);
  await sleep(1500);
  expect(await left()).toEqual([null, true, true]);
  await page.close();
});

test('G2: one card of the site’s own dialog goes alone; the dialog stays open and is not closed next time', async () => {
  const u = at('gullcove3', '/panel');
  const { page, tabId, cdp } = await open(app, u);
  await pick(app, tabId);
  const card = (await rect(page, '#paid'))!;
  const p = await over(page, '#paid', 6, 6);
  expect(size((await ui(cdp)).picker!.label)).toEqual([Math.round(card.w), Math.round(card.h)]);
  await page.mouse.click(p.x, p.y);
  await sleep(600);
  const now = () => page.evaluate(() => [document.querySelector<HTMLDialogElement>('#panel')!.open, document.querySelector('#kept')!.checkVisibility(), document.querySelector('#paid')!.checkVisibility()]);
  expect(await now()).toEqual([true, true, false]);
  await expect.poll(async () => (await hideRules(app)).length).toBe(1);
  expect((await hideRules(app))[0]!.path).toContain('paid');
  await page.goto('about:blank');
  await page.goto(u);
  await sleep(1000);
  expect(await now()).toEqual([true, true, false]);
  await page.close();
});

test('G3: a rule saved on a simple pop-up, then the site rebuilds it: it goes and the page works, or it stays and the user is told', async () => {
  test.setTimeout(150_000);
  const host = 'gullcove4';
  pages['/same'] = pageFor('veil-beside-sheet');
  const { page, tabId, cdp } = await open(app, at(host, '/same'));
  await pick(app, tabId);
  const p = await over(page, '#sheet h2');
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await hideRules(app)).length).toBe(1);
  const bad: string[] = [];
  for (const l of ['story-inert', 'story-pinned', 'story-blurred', 'click-through-dimmer', 'story-window-high', 'wheel-swallowed', 'lock-defended']) {
    pages['/same'] = pageFor(l);
    await app.sw.evaluate(() => chrome.storage.local.set({ toldRules: [] }));
    await page.goto('about:blank');
    await page.goto(at(host, '/same'));
    if (l === 'wheel-swallowed') {
      await sleep(800);
      await page.mouse.move(520, 400);
      await page.mouse.wheel(0, 240);
    }
    await sleep(2800);
    if (await rect(page, '#sheet')) {
      if (!/was not applied/.test((await ui(cdp)).toast)) bad.push(`${l}: kept, nothing said`);
    } else for (const w of await wrongs(page)) bad.push(`${l}: ${w}`);
  }
  expect(bad).toEqual([]);
  await page.close();
});

test('G7: a site that keeps pulling the focus into its own field gets no letters while the picker is open', async () => {
  const { page, tabId, cdp } = await open(app, at('gullcove5', '/layout/veil-beside-sheet'));
  await page.evaluate(() => {
    const s = document.getElementById('sheet')!;
    const f = s.querySelector('input')!;
    const w = window as unknown as { __in: number };
    w.__in = 0;
    f.addEventListener('input', () => w.__in++);
    document.addEventListener('focusin', (e) => { if (!s.contains(e.target as Node)) f.focus(); });
    setInterval(() => { if (document.activeElement !== f) f.focus(); }, 40);
    f.focus();
  });
  await pick(app, tabId);
  await sleep(300);
  for (const k of 'sea wall') { await page.keyboard.type(k); await sleep(30); }
  expect(await page.evaluate(() => [document.querySelector<HTMLInputElement>('#sheet input')!.value, (window as unknown as { __in: number }).__in])).toEqual(['', 0]);
  expect((await ui(cdp)).picker).not.toBeNull();
  await page.keyboard.press('Escape');
  await sleep(200);
  expect((await ui(cdp)).picker).toBeNull();
  await page.keyboard.type('ok');
  expect(await page.evaluate(() => document.querySelector<HTMLInputElement>('#sheet input')!.value)).toBe('ok');
  await page.close();
});

test('G9: the Esc that closes the notice reaches nobody; the next one is the page’s', async () => {
  const { page, tabId, cdp } = await open(app, at('gullcove6', '/framed'));
  await pick(app, tabId);
  const p = await over(page, '#first');
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await ui(cdp)).toast).toMatch(/Hidden/);
  const keys = () => page.evaluate(() => (window as unknown as { __keys: string[] }).__keys.splice(0));
  await keys();
  await page.keyboard.press('Escape', { delay: 60 });
  await sleep(300);
  expect((await ui(cdp)).toast).toBe('');
  expect(await keys()).toEqual([]);
  await page.keyboard.press('Escape');
  expect(await keys()).toContain('keydown:Escape');
  await page.close();
});

test('G9: a frame that had the focus does not hear the Esc that closes the picker, and gets the focus back', async () => {
  const { page, tabId, cdp } = await open(app, at('gullcove7', '/framed'));
  const fr = page.frame({ url: /inner/ })!;
  await fr.locator('#q').click();
  await pick(app, tabId);
  await sleep(300);
  await page.keyboard.press('Escape', { delay: 80 });
  await sleep(300);
  expect((await ui(cdp)).picker).toBeNull();
  expect(await fr.evaluate(() => (window as unknown as { __keys: string[] }).__keys)).toEqual([]);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('fr');
  await page.close();
});

test('a saved pop-up rule says so on the first three visits, with Undo, and then stays quiet', async () => {
  const u = at('gullcove8', '/layout/veil-holds-sheet');
  const { page, tabId, cdp } = await open(app, u);
  await pick(app, tabId);
  const p = await over(page, '#sheet h2');
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await hideRules(app)).length).toBe(1);
  const said: boolean[] = [];
  for (let i = 0; i < 4; i++) {
    await page.goto('about:blank');
    await page.goto(u);
    await sleep(1500);
    expect(await rect(page, '#sheet')).toBeNull();
    const status = (await ui(cdp)).toast;
    if (i < 3) {
      expect(status).toMatch(/Checking the page.*Undo/);
      await expect.poll(async () => (await ui(cdp)).toast).toContain('Page not working?');
    } else {
      expect(status).toBeFalsy();
      await sleep(1400);
    }
    said.push(/Winnow hid a pop-up you chose to hide here\. Page not working\?/.test((await ui(cdp)).toast));
  }
  expect(said).toEqual([true, true, true, false]);
  await page.close();
});

test('the toolbar popup names a pop-up rule at work, shows the pop-up again, and removes the rule', async () => {
  const u = at('gullcove9', '/layout/body-pinned');
  const { page, tabId } = await open(app, u);
  await pick(app, tabId);
  const p = await over(page, '#sheet h2');
  await page.mouse.click(p.x, p.y);
  await expect.poll(async () => (await hideRules(app)).length).toBe(1);
  await page.goto('about:blank');
  await page.goto(u);
  await sleep(1500);
  const pop = await app.context.newPage();
  await pop.setViewportSize({ width: 340, height: 560 });
  await pop.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  const card = pop.locator('#popup-rule');
  await expect(card).toContainText('You hid a pop-up on this site');
  expect(await pop.evaluate(() => document.body.scrollHeight)).toBeLessThanOrEqual(560);
  await pop.locator('#popup-show').click();
  await expect(card).toContainText('shown again for this visit');
  expect(await rect(page, '#sheet')).not.toBeNull();
  expect(await page.evaluate(() => document.body.style.position), 'the page is as the site made it').toBe('fixed');
  expect(await hideRules(app)).toHaveLength(1);
  await pop.locator('#popup-remove').click();
  await expect(card).toBeHidden();
  expect(await hideRules(app)).toHaveLength(0);
  await pop.close();
  await page.close();
});
