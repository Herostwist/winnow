// Round 10 (G1, G3, G6, G8, F19): a pop-up is hidden only when the page can be shown to work
// without it, now, a moment later and on the next visit; otherwise nothing changes.
import { test, expect } from '@playwright/test';
// @ts-expect-error plain JS module without types
import { LAYOUTS } from '../../fixtures/ui10/layouts.mjs';
import { hideRules, open, pick, rect, reset10, setup10, sleep, ui, wrongs, type App } from './ui10-helpers.ts';

let app: App;
let port = 0;
let close: () => Promise<void>;
test.beforeAll(async () => void ({ app, port, close } = await setup10()));
test.afterAll(async () => close?.());

interface Layout { ends: 'hidden' | 'refused' | 'plain'; pick?: string; keeps?: string }
for (const [i, [name, l]] of (Object.entries(LAYOUTS) as [string, Layout][]).entries()) {
  test(`layout ${name}: ${l.ends}`, async () => {
    await reset10(app);
    const u = `http://tide${i}.test:${port}/layout/${encodeURIComponent(name)}`;
    const { page, tabId, cdp } = await open(app, u);
    await sleep(250);
    const sel = l.pick ?? '#sheet';
    const look = () => page.evaluate(() => {
      const of = (root: Document | ShadowRoot): string[] => [...root.querySelectorAll('html, body, #story, #veil, #sheet, #lower, #lower-veil, #holder, #outer')].map((e) => `${e.id || e.tagName}|${e.getAttribute('style') ?? ''}|${e.className}|${e.hasAttribute('inert')}|${getComputedStyle(e).display}`);
      return JSON.stringify([...of(document), scrollY]);
    });
    const before = await look();
    expect((await pick(app, tabId))?.ok).toBe(true);
    const b = (await rect(page, sel))!;
    await page.mouse.move(b.x + 60, b.y + 14, { steps: 3 });
    await sleep(120);
    await page.mouse.click(b.x + 60, b.y + 14);
    if (name === 'wheel-swallowed') {
      // A script-only lock is observable when the reader tries to scroll.
      // No fabricated wheel or touch events may be sent to the page.
      await page.mouse.move(520, 400);
      await page.mouse.wheel(0, 240);
    }
    if (l.ends === 'refused') {
      await expect.poll(async () => (await ui(cdp)).toast, { timeout: 6000 }).toMatch(/Not hidden/);
      await sleep(400);
      expect(await rect(page, sel)).not.toBeNull();
      expect(await hideRules(app)).toHaveLength(0);
      expect(await look(), 'put back as it was').toBe(before);
      await page.close();
      return;
    }
    await expect.poll(async () => (await ui(cdp)).toast, { timeout: 6000 }).toMatch(l.ends === 'plain' ? /Winnow will hide this on/ : /Winnow will hide this pop-up on/);
    await sleep(2600);
    expect(await rect(page, sel)).toBeNull();
    expect(await wrongs(page), 'after the pick').toEqual([]);
    if (l.keeps) expect(await page.locator(l.keeps).evaluate((e) => getComputedStyle(e).display)).not.toBe('none');
    await expect.poll(async () => (await hideRules(app)).length).toBe(1);
    await page.goto('about:blank');
    await page.goto(u, { waitUntil: 'load' });
    await sleep(2600);
    expect(await rect(page, sel), 'next visit').toBeNull();
    expect(await wrongs(page), 'next visit').toEqual([]);
    if (l.keeps) expect(await page.locator(l.keeps).evaluate((e) => getComputedStyle(e).display)).not.toBe('none');
    await page.close();
  });
}
