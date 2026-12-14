// Round 9, third interim review (reviews/fable-interim7c/report.md), decision C: the early
// pass. Painting is judged by Element Timing on the advert itself (a hide stamped before
// `first-paint` can still be painted); the cost on pages with no label text is nothing.
// Each test fails on .build-r8d and passes on .build-r9a (reviews/r9a-interface-notes.md).
import { test, expect, type Page } from '@playwright/test';
import { configure } from '../harness.mjs';
import { BASE, setup, sleep, type App } from './interim7c-helpers.ts';

let app: App;
let port = 0;
let close: () => Promise<void>;
test.beforeAll(async () => {
  ({ app, port, close } = await setup('auto'));
  await configure(app.sw, { ...BASE, mode: 'auto', debug: true }, '');
});
test.afterAll(async () => close?.());

/** Element Timing (which advert parts were painted), layout shift and Winnow's mark changes, from before any page script. */
async function watch(page: Page) {
  await page.addInitScript(() => {
    const o = ((window as unknown as { __ep: unknown }).__ep = { el: {} as Record<string, number>, cls: 0, tr: [] as string[] });
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as (PerformanceEntry & { identifier: string; renderTime: number })[]) o.el[e.identifier] = Math.round(e.renderTime);
    }).observe({ type: 'element', buffered: true });
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) o.cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
    new MutationObserver((rs) => {
      for (const r of rs) o.tr.push(`${(r.target as Element).id}:${(r.target as Element).getAttribute('data-winnow') ?? '-'}`);
    }).observe(document, { attributes: true, attributeFilter: ['data-winnow'], subtree: true });
  });
}
const result = (page: Page) => page.evaluate(() => (window as unknown as { __ep: { el: Record<string, number>; cls: number; tr: string[] } }).__ep);

test('F3: on a page that arrives in parts, a labelled advert in the first part is hidden before the next part arrives', async () => {
  const page = await app.context.newPage();
  await page.setViewportSize({ width: 1360, height: 900 });
  const t0 = Date.now();
  await page.goto(`http://quaygazette.test:${port}/slow/early.html?stall=3000`, { waitUntil: 'commit' });
  await page.waitForSelector('#ad1', { state: 'attached' });
  // The second part comes 3 s after the first; the advert in the first must be hidden well before.
  await expect.poll(() => page.locator('#ad1').getAttribute('data-winnow'), { timeout: 2200 }).toBe('hide');
  expect(Date.now() - t0).toBeLessThan(2800);
  await page.close();
});

test('decision 8 (Element Timing): an advert that arrives with the last part of a stalled page and carries its own "Sponsored" is never painted; no layout shift, no hide → show → hide', async () => {
  for (let i = 0; i < 3; i++) {
    const page = await app.context.newPage();
    await page.setViewportSize({ width: 1360, height: 900 });
    await watch(page);
    await page.goto(`http://slowherald.test:${port}/slow/late-chunk.html?stall=2500`, { waitUntil: 'load' });
    await sleep(1500);
    const r = await result(page);
    expect(Object.keys(r.el).filter((k) => k.startsWith('ad')), JSON.stringify(r)).toEqual([]);
    expect(r.cls, JSON.stringify(r)).toBeLessThan(0.01);
    expect(r.tr.join(',')).not.toMatch(/ad:hide.*ad:-.*ad:hide/);
    await page.close();
  }
  // A whole news page: what the early pass hides is never shown again by the model's answer.
  const page = await app.context.newPage();
  await watch(page);
  await page.goto(`http://quaygazette.test:${port}/early.html`, { waitUntil: 'load' });
  await sleep(2500);
  const r = await result(page);
  for (const id of ['ad1', 'ad3']) expect(r.tr.join(','), id).not.toMatch(new RegExp(`${id}:hide.*${id}:-`));
  await page.close();
});

test('F10: on a page with no label text the early pass does no discovery; on a 3,000-paragraph page it looks only around the labels in view', async () => {
  const early = async (u: string) => {
    const page = await app.context.newPage();
    await page.setViewportSize({ width: 1360, height: 900 });
    await page.goto(u, { waitUntil: 'load' });
    await sleep(1500);
    const s = JSON.parse((await page.evaluate(() => document.documentElement.getAttribute('data-winnow-early'))) ?? '{}');
    await page.close();
    return s as { passes?: number; units?: number };
  };
  const none = await early(`http://longread.test:${port}/long.html?n=300&ads=0`);
  expect(none.passes ?? -1, JSON.stringify(none)).toBe(0);
  const long = await early(`http://longread.test:${port}/long.html?n=3000&ads=60`);
  // 60 labelled units on the page, one or two in the band: discovery runs around those only.
  expect(long.units ?? 99, JSON.stringify(long)).toBeLessThanOrEqual(4);
});

test('early-pass counts survive a delayed debug setting without repeating discovery', async () => {
  await configure(app.sw, { debug: false }, '');
  const page = await app.context.newPage();
  try {
    const url = `http://longread.test:${port}/long.html?n=300&ads=0`;
    await page.goto(url);
    await sleep(1500);
    const read = () => page.locator('html').getAttribute('data-winnow-early');
    expect(await read()).toBeNull();
    const before = await page.evaluate(() => performance.now());
    await configure(app.sw, { debug: true }, '');
    await expect.poll(read, { timeout: 3000 }).not.toBeNull();
    expect(JSON.parse((await read())!)).toMatchObject({ units: 0, passes: 0 });
    expect(JSON.parse((await read())!).startAt).toBeLessThan(before);
    await configure(app.sw, { debug: false }, '');
    await expect.poll(read, { timeout: 3000 }).toBeNull();
  } finally {
    await page.close();
    await configure(app.sw, { debug: true }, '');
  }
});
