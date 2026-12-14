// Round 9, third interim review (reviews/fable-interim7c/report.md), decision B: while the
// picker is open no event reaches the page, a tap picks, a page popover is picked rather than
// dismissed, the picker enters open shadow roots, and Esc closes it from a frame with focus.
// Each test fails on .build-r8d and passes on .build-r9a (reviews/r9a-interface-notes.md).
import { test, expect, type Page } from '@playwright/test';
import { clearRules, hideRules, open, pick, setup, shown, sleep, ui, type App } from './interim7c-helpers.ts';

let app: App;
let port = 0;
let close: () => Promise<void>;
test.beforeAll(async () => {
  ({ app, port, close } = await setup('manual'));
});
test.afterAll(async () => close?.());

const page7 = (host: string, file: string) => `http://${host}:${port}/${file}`;
const events = (page: Page) => page.evaluate(() => (window as unknown as { __ev: { t: string; ph: string }[] }).__ev.splice(0).filter((e) => e.t !== 'focusin'));
/** The element, or something inside it, was hidden by Winnow (a pick takes the topmost element under the pointer). */
const pickedIn = (page: Page, sel: string) => page.evaluate((sel) => {
  const e = document.querySelector(sel);
  return !!e && (e.matches('[data-winnow=hide]') || !!e.querySelector('[data-winnow=hide]'));
}, sel);

test('F4: a click in the picker reaches no listener of the page, capture phase on window included; a pop-under script opens nothing', async () => {
  await clearRules(app);
  const { page, tabId } = await open(app, page7('streams.test', 'popunder.html'));
  const tabs = app.context.pages().length;
  expect((await pick(app, tabId))?.ok).toBe(true);
  const b = (await page.locator('#banner').boundingBox())!;
  await page.mouse.move(b.x + 40, b.y + 40, { steps: 3 });
  await page.mouse.click(b.x + 40, b.y + 40);
  await sleep(600);
  expect(await page.evaluate(() => (window as unknown as { __opens: number }).__opens)).toBe(0);
  expect(app.context.pages().length).toBe(tabs);
  expect(await pickedIn(page, '#banner')).toBe(true);
  // Esc cancels the picker without the page hearing the key (its own dialog would close on keyup).
  expect((await pick(app, tabId))?.ok).toBe(true);
  await page.keyboard.press('Escape');
  await sleep(200);
  expect(await page.evaluate(() => (window as unknown as { __keys: string[] }).__keys)).toEqual([]);
  await page.close();
});

test('F4 (related): with the picker open the page’s window capture listeners hear no pointer, mouse, click or key event; the rest of a double-click after a pick is swallowed', async () => {
  await clearRules(app);
  const { page, tabId } = await open(app, page7('brook.test', 'picker.html'));
  await events(page);
  expect((await pick(app, tabId))?.ok).toBe(true);
  const h = (await page.locator('#p2').boundingBox())!;
  await page.mouse.move(h.x + 20, h.y + 5, { steps: 4 });
  await page.mouse.click(h.x + 20, h.y + 5, { button: 'right' });
  await page.mouse.click(h.x + 20, h.y + 5, { button: 'middle' });
  await page.keyboard.press('x');
  await page.keyboard.press('ArrowRight');
  await sleep(150);
  expect(await events(page)).toEqual([]);
  // A double-click: the first click picks, the second must not land on what is now under the pointer.
  await page.mouse.wheel(0, 400);
  await sleep(200);
  const c = (await page.locator('#c1').boundingBox())!;
  await page.mouse.move(c.x + 30, c.y + 30, { steps: 3 });
  await page.mouse.dblclick(c.x + 30, c.y + 30);
  await sleep(500);
  expect(await pickedIn(page, '#grid')).toBe(true);
  const after = (await events(page)).filter((e) => /click|down|up/.test(e.t));
  expect(after).toEqual([]);
  await page.close();
});

test('F15: a tap on a touch screen picks', async () => {
  await clearRules(app);
  const { page, tabId, cdp } = await open(app, page7('streams-touch.test', 'popunder.html'));
  expect((await pick(app, tabId))?.ok).toBe(true);
  const b = (await page.locator('#banner').boundingBox())!;
  const x = b.x + 40;
  const y = b.y + 40;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => pickedIn(page, '#banner')).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { __opens: number }).__opens)).toBe(0);
  expect((await ui(cdp)).picker).toBeNull();
  await page.close();
});

test('F13: a site’s own popover is picked (hidden, rule saved), not dismissed by the click', async () => {
  await clearRules(app);
  const { page, tabId } = await open(app, page7('brook-pop.test', 'picker.html'));
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.id = 'pop';
    d.setAttribute('popover', 'auto');
    d.innerHTML = '<b>Sponsored</b><p>Site popover advert: buy boots</p>';
    d.style.cssText = 'width:300px;height:160px;padding:10px';
    document.body.append(d);
    d.showPopover();
  });
  expect((await pick(app, tabId))?.ok).toBe(true);
  const b = (await page.locator('#pop').boundingBox())!;
  await page.mouse.move(b.x + 60, b.y + 60, { steps: 3 });
  await sleep(100);
  await page.mouse.click(b.x + 60, b.y + 60);
  await sleep(600);
  expect(await pickedIn(page, '#pop')).toBe(true);
  expect((await hideRules(app)).length).toBe(1);
  await page.close();
});

test('F11: the picker enters open shadow roots: one part of a component is outlined and hidden, a page made of one component can be picked, and the rule finds it on the next visit', async () => {
  await clearRules(app);
  const { page, tabId, cdp } = await open(app, page7('brook-sh.test', 'picker.html'));
  await page.evaluate(() => document.getElementById('sc')!.scrollIntoView({ block: 'center' }));
  const inB = await page.evaluate(() => {
    const r = document.getElementById('sc')!.shadowRoot!.getElementById('inB')!.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
  });
  expect((await pick(app, tabId))?.ok).toBe(true);
  await page.mouse.move(inB.x, inB.y, { steps: 3 });
  await sleep(150);
  const label = (await ui(cdp)).picker?.label ?? '';
  expect(Number(/· (\d+) ×/.exec(label)?.[1] ?? 0)).toBeLessThan(inB.w + 30);
  await page.mouse.click(inB.x, inB.y);
  await sleep(500);
  const st = await page.evaluate(() => {
    const r = document.getElementById('sc')!.shadowRoot!;
    const vis = (id: string) => getComputedStyle(r.getElementById(id)!).display !== 'none';
    return { a: vis('inA'), b: vis('inB') };
  });
  expect(st).toEqual({ a: true, b: false });
  await page.close();

  // The whole page in one open shadow root.
  await clearRules(app);
  const u = page7('shadowapp.test', 'shadowapp.html');
  const s = await open(app, u);
  const ad = async () => s.page.evaluate(() => {
    const e = document.querySelector('app-root')!.shadowRoot!.getElementById('ad1')!;
    const r = e.getBoundingClientRect();
    const img = e.querySelector('img')!.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + 30, shown: img.height > 0 };
  });
  const a = await ad();
  expect((await pick(app, s.tabId))?.ok).toBe(true);
  await s.page.mouse.move(a.x, a.y, { steps: 3 });
  await sleep(150);
  expect((await ui(s.cdp)).picker?.label ?? '').not.toBe('');
  await s.page.mouse.click(a.x, a.y);
  await sleep(500);
  expect((await ad()).shown).toBe(false);
  await expect.poll(async () => (await hideRules(app)).length).toBe(1);
  expect((await hideRules(app))[0]!.path).toContain('>>>');
  await s.page.reload({ waitUntil: 'load' });
  await sleep(1000);
  expect((await ad()).shown).toBe(false);
  await s.page.close();
});

test('Esc closes the picker from a frame that has focus; the bar’s controls are exposed to assistive technology with names and real boxes', async () => {
  const { page, tabId, cdp } = await open(app, page7('forum.test', 'escframe.html'));
  await page.frameLocator('#comments').locator('#i').waitFor();
  expect((await pick(app, tabId))?.ok).toBe(true);
  await sleep(200);
  // The accessibility tree (what VoiceOver reads): Bigger, Smaller and Cancel as buttons with names and boxes.
  await cdp.send('Accessibility.enable');
  const ax = (await cdp.send('Accessibility.getFullAXTree')) as { nodes: { role?: { value: string }; name?: { value: string }; backendDOMNodeId?: number; ignored?: boolean }[] };
  for (const name of ['Bigger', 'Smaller', 'Cancel']) {
    const n = ax.nodes.find((x) => x.role?.value === 'button' && x.name?.value === name && !x.ignored);
    expect(n, `${name} in the accessibility tree`).toBeTruthy();
    const box = (await cdp.send('DOM.getBoxModel', { backendNodeId: n!.backendDOMNodeId! })) as { model: { width: number; height: number } };
    expect(box.model.width).toBeGreaterThan(10);
    expect(box.model.height).toBeGreaterThan(10);
  }
  // Focus moves into the frame (a page script can do that); Esc there still closes the picker.
  await page.frameLocator('#comments').locator('#i').focus();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await ui(cdp)).picker).toBeNull();
  await page.close();
});
