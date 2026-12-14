// Independently captioned pictures in a mergeable container. The links
// share a host and the caption is identical, so neither identifies a card.
import { test, expect, type Page } from '@playwright/test';
import { configure } from '../harness.mjs';
import { getState, open, reset10, setup10, type App } from './ui10-helpers.ts';

const names = ['Orchard tours', 'Print classes', 'City walks'];
const keys = ['orchard', 'print', 'walk'];
const board = (order: number[]) => `<!doctype html><html lang="en"><title>Arts diary</title>
  <style>
    body{font:16px/1.4 system-ui;margin:16px} h1{font:26px Georgia;margin:0}
    .offers{display:flex;flex-wrap:wrap;gap:12px} section{border:1px solid;padding:5px}
    small,img,a{display:block} button{margin-top:20px;font:inherit}
  </style>
  <main><h1>Arts diary</h1><p>Explore the local programme.</p>
  <div class="offers">${order.map(i => `<section id="${keys[i]}"><small>Advertisement</small>
    <a href="http://studio.test/${keys[i]}"><img width="260" height="104"
      src="/${keys[i]}.svg" alt="${names[i]}"></a></section>`).join('')}</div>
  <button>Open diary</button><output></output></main>
  <script>
    document.addEventListener('click', e => {
      if (e.target.closest('a')) { e.preventDefault(); document.body.dataset.outbound = 'yes'; }
      if (e.target.closest('button') && e.isTrusted) document.querySelector('output').textContent += 'Opened';
    });
  </script>`;

let app: App, port: number, close: () => Promise<void>;
test.beforeAll(async () => {
  ({ app, port, close } = await setup10('auto', { '/diary': board([0, 1, 2]), '/sorted': board([2, 0, 1]) }));
  await app.context.route('**/*.svg', route => {
    const key = new URL(route.request().url()).pathname.slice(1, -4);
    return route.fulfill({ contentType: 'image/svg+xml', body:
      `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="104">
        <rect width="260" height="104" fill="#245"/><text x="10" y="56" fill="white">${names[keys.indexOf(key)]}</text></svg>` });
  });
});
test.afterAll(async () => close?.());
test.beforeEach(async () => reset10(app));

const rules = () => app.sw.evaluate(async () => (await chrome.storage.local.get('userRules')).userRules);
async function visible(page: Page, ids: number[]) {
  await expect.poll(() => page.locator('section').evaluateAll(cards => cards.flatMap(card =>
    [...card.querySelectorAll('small,a,img')].filter(el => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map(el => card.id + '/' + el.localName)))).toEqual(ids.flatMap(i => ['small', 'a', 'img'].map(tag => keys[i] + '/' + tag)));
  await expect(page.locator('body')).not.toHaveAttribute('data-outbound', 'yes');
}

// Tie the visible controls to the actual card, independently of discovery
// order. An ordinal or accessible name alone would miss a misplaced chip.
async function chips(page: Page, ids: number[]) {
  const tags = page.locator('winnow-overlay .box.revealed .tag:visible');
  await expect(tags).toHaveCount(ids.length);
  await expect.poll(() => tags.evaluateAll(nodes => nodes.map(node => {
    const box = node.getBoundingClientRect();
    const card = [...document.querySelectorAll('section')].find(el => {
      const area = el.getBoundingClientRect();
      return box.left >= area.left - 1 && box.right <= area.right + 1 &&
        box.top >= el.querySelector('small')!.getBoundingClientRect().bottom && box.bottom <= area.bottom + 1;
    });
    const alt = card?.querySelector('img')?.alt;
    const buttons = [...node.querySelectorAll('button')];
    return alt && box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
      buttons.length === 2 && buttons.every(b => b.getAttribute('aria-label')?.includes(alt) && b.scrollWidth <= b.clientWidth)
      ? alt : null;
  }).sort())).toEqual(ids.map(i => names[i]).sort());
}

async function focus(page: Page, action: string, i?: number) {
  const button = page.locator('winnow-overlay button:focus-visible');
  await expect(button).toHaveText(action);
  await expect(button).toHaveCSS('outline-style', 'solid');
  if (i !== undefined) await expect(button).toHaveAccessibleName(new RegExp(names[i]!));
}

async function useDiary(page: Page) {
  const diary = page.getByRole('button', { name: 'Open diary' });
  for (let i = 0; i < 8 && !await diary.evaluate(el => el.matches(':focus')); i++) await page.keyboard.press('Tab');
  await expect(diary).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('output')).toHaveText('Opened');
  await expect(page.locator('body')).not.toHaveAttribute('data-outbound', 'yes');
}

for (const width of [960, 340]) {
  const media = { forcedColors: width === 340 ? 'active' : 'none', reducedMotion: 'reduce' } as const;
  const url = () => `http://diary.test:${port}/diary`;

  test(`Manual keeps all pictures and native keyboard access at ${width}`, async () => {
    await configure(app.sw, { mode: 'manual' });
    const { page, tabId } = await open(app, url(), width, 725);
    try {
      await page.emulateMedia(media);
      await expect.poll(() => getState(app, tabId)).toMatchObject({ phase: 'idle', hidden: 0 });
      await visible(page, [0, 1, 2]);
      await useDiary(page);
    } finally { await page.close(); }
  });

  test(`Hide again, keep, Undo and keep follow one picture through sorting at ${width}`, async () => {
    await configure(app.sw, { mode: 'auto' });
    const { page, tabId } = await open(app, url(), width, 725);
    const panel = await app.context.newPage();
    try {
      await page.emulateMedia(media);
      await panel.emulateMedia(media);
      await panel.setViewportSize({ width: 320, height: 490 });
      await expect.poll(() => getState(app, tabId)).toMatchObject({ phase: 'done', hidden: 3 });
      await visible(page, []);
      await panel.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
      const toggle = panel.locator('#reveal'), headline = panel.locator('#headline');
      await expect(toggle).toHaveText('Show hidden items (3)');
      await expect(panel.locator('#run')).toBeFocused();
      await panel.keyboard.press('Tab');
      await expect(toggle).toBeFocused();
      await panel.keyboard.press('Enter');
      await expect(headline).toContainText('3 items shown for review');
      await page.bringToFront();
      await visible(page, [0, 1, 2]);
      await chips(page, [0, 1, 2]);
      await focus(page, 'Not an ad', 0);
      await page.keyboard.press('Tab');
      await focus(page, 'Hide again', 0);
      await page.keyboard.press('Enter');
      await visible(page, [1, 2]);
      await chips(page, [1, 2]);
      await expect(headline).toContainText('2 items shown for review · 1 hidden');
      await focus(page, 'Not an ad', 1);
      expect(await rules()).toEqual([]);

      for (const undo of [true, false]) {
        await page.keyboard.press('Enter');
        await focus(page, 'Undo');
        await chips(page, [2]);
        await visible(page, [1, 2]);
        await expect.poll(rules).toEqual([expect.objectContaining({ action: 'keep', sig: '', path: 'section#print' })]);
        if (undo) {
          await page.keyboard.press('Enter');
          await expect.poll(rules).toEqual([]);
          await chips(page, [1, 2]);
          await focus(page, 'Not an ad', 1);
        }
      }
      await panel.bringToFront();
      await expect(headline).toContainText('1 item shown for review · 1 hidden');
      await expect(toggle).toHaveText('Hide them again');
      await expect(toggle).toBeFocused();
      await panel.keyboard.press('Enter');
      await expect(toggle).toHaveText('Show hidden items (2)');
      await page.bringToFront();
      await chips(page, []);
      await visible(page, [1]);
      await useDiary(page);
      for (const path of ['/sorted', '/diary']) {
        await page.goto(new URL(path, url()).href);
        await expect.poll(() => getState(app, tabId)).toMatchObject({ phase: 'done', hidden: 2 });
        await visible(page, [1]);
        await expect(page.getByRole('link')).toHaveAccessibleName(names[1]!);
        await useDiary(page);
      }
    } finally { await panel.close(); await page.close(); }
  });
}
