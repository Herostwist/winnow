// Third interim review (reviews/fable-interim7c), detection: F9 (the same answer for the
// seventeenth labelled unit as for the ninth, on every load).
import { expect, test } from '@playwright/test';
import { waitForQuiet } from '../harness.mjs';
import { getState, open, setup, type App } from './interim7c-helpers';

let app: App;
let port: number;
let close: () => Promise<void>;
test.beforeAll(async () => ({ app, port, close } = await setup('auto')));
test.afterAll(() => close());

test('F9: every unit with its own "Advertisement" label over an off-site link is hidden, whatever their number, on every load; the story cards stay', async () => {
  test.setTimeout(180_000);
  for (const ads of [9, 16, 60, 60]) {
    const { page, tabId } = await open(app, `http://longread.test:${port}/long.html?n=300&ads=${ads}`);
    await waitForQuiet(app.sw, tabId, { quietMs: 1000, timeoutMs: 40000 });
    const r = await page.evaluate(() => {
      const hidden = (e: Element) => !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden';
      const u = [...document.querySelectorAll('.adunit')];
      return { units: u.length, hidden: u.filter(hidden).length, cards: [...document.querySelectorAll('.card')].filter(hidden).length };
    });
    expect(r.units).toBeGreaterThanOrEqual(9);
    expect(r.hidden, `${ads} units`).toBe(r.units);
    expect(r.cards).toBe(0);
    expect((await getState(app, tabId)).hidden).toBe(r.units);
    await page.close();
  }
});

for (const late of [0, 1500]) test(`F12: labelled adverts three and five open shadow roots deep are hidden, the stories beside them stay (${late ? 'drawn after load' : 'drawn at once'})`, async () => {
  const url = `http://portal.test:${port}/deep.html${late ? `?late=${late}` : ''}`;
  const { page, tabId } = await open(app, url);
  const look = () => page.evaluate(() => {
    const out: { ads: Record<string, boolean>; stories: Record<string, boolean> } = { ads: {}, stories: {} };
    const walk = (r: Document | ShadowRoot) => {
      for (const e of r.querySelectorAll('*')) {
        if (e.matches('.paid')) out.ads[e.id] = e.checkVisibility({ visibilityProperty: true });
        if (e.matches('.story')) out.stories[e.id] = e.checkVisibility({ visibilityProperty: true });
        if (e.shadowRoot) walk(e.shadowRoot);
      }
    };
    walk(document);
    return out;
  });
  await page.waitForTimeout(late);
  await expect.poll(look, { timeout: 12000 }).toEqual({
    ads: { ad3: false, ad5: false, ad5b: false },
    stories: { s0: true, s1: true, s2: true, s3: true, s4: true, s5: true },
  });
  await waitForQuiet(app.sw, tabId, { quietMs: 900, timeoutMs: 20000 });
  expect(Object.values((await look()).stories)).toEqual(Array(6).fill(true));
  expect((await getState(app, tabId)).hidden).toBe(3);
  await page.close();
});
