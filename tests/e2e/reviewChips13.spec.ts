// Review controls remain usable across popup polls and across different grid widths.
import { test, expect, type Page } from '@playwright/test';
import { getState, msg, open, reset10, setup10, type App } from './ui10-helpers.ts';

let app: App, port: number, close: () => Promise<void>;
const paper = `<!doctype html><title>Birds</title><style>
  body{font:16px/1.4 Georgia;margin:10px;width:calc(100% - 20px);max-width:950px}
  small{font:12px Arial;color:#505251;display:block}h1{font-size:25px}
  main{display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:8px}
  .slot{border:1px solid #938c82;padding:2px}img{display:block;max-width:100%}
  button{min-height:30px;font-size:16px}
  </style><h1>Channel Review</h1><button>Start reading</button>
  <main>${[1,2,3].map(i => `<div class="slot"><small>Advertisement</small>
    <a href="http://bikes.test/offer-${i}"><img src="/img" width="247" height="95" alt="New winter bikes"></a></div>`).join('')}</main>
  <button id="next">Next story</button><p>Harbour volunteers protect migrating birds this week.
  Read about new viewing areas and winter weather advice.</p>`;

test.beforeAll(async () => {
  ({ app, port, close } = await setup10('auto', {'/birds':paper}));
  await app.context.route('**/img', route => route.fulfill({contentType:'image/svg+xml',
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="247" height="95"><rect width="247" height="95" fill="#57b"/></svg>'}));
});
test.afterAll(async () => close?.());
test.beforeEach(async () => reset10(app));

async function visit(width: number) {
  const tab = await open(app, `http://quay.test:${port}/birds`, width, 630);
  await expect.poll(async () => (await getState(app, tab.tabId)).hidden).toBe(3);
  return tab;
}
const photos = (page: Page) => page.locator('main img:visible');
const buttons = (page: Page) => page.locator('winnow-overlay .tag button');
const focused = (page: Page) => page.locator('winnow-overlay .tag button:focus');
async function review(page: Page, tabId: number) {
  await msg(app, tabId, {type:'reveal', on:true});
  await expect(photos(page)).toHaveCount(3);
  await expect(buttons(page)).toHaveCount(6);
  // The chip first in visual order can differ from the first DOM item.
  await expect(focused(page)).toHaveText('Not an ad');
}

for (const width of [300,340]) test('popup focus survives a reading pause on both review actions at ' + width, async () => {
  const {page,tabId} = await visit(320);
  const panel = await app.context.newPage();
  try {
    await panel.setViewportSize({width,height:520});
    await panel.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
    const toggle = panel.locator('#reveal');
    await expect(panel.locator('#run')).toBeFocused();
    await panel.keyboard.press('Tab');
    for (const opening of [true,false]) {
      await expect(toggle).toBeFocused();
      await expect(toggle).toHaveText(opening ? 'Show hidden items (3)' : 'Hide them again');
      await panel.waitForTimeout(1450);
      await expect(toggle).toBeFocused();
      await panel.keyboard.press('Enter');
      await expect(photos(page)).toHaveCount(opening ? 3 : 0);
      await expect(toggle).toHaveAttribute('aria-pressed', String(opening));
    }
  } finally { await panel.close(); await page.close(); }
});

for (const width of [300,320,340,600,800,1080]) {
  test('chip labels fit and Hide again affects only one item at ' + width, async () => {
    const {page,tabId} = await visit(width);
    try {
      if (width === 320) await page.emulateMedia({forcedColors:'active'});
      await review(page,tabId);
      const boxes = await buttons(page).evaluateAll(nodes => nodes.map(node => {
        const box = node.getBoundingClientRect(), range = document.createRange();
        range.selectNodeContents(node);
        const text = range.getBoundingClientRect();
        return {left:text.left - box.left, right:box.right - text.right, height:box.height,
          onscreen:box.left >= 0 && box.right <= innerWidth};
      }));
      for (const box of boxes) {
        expect(box.onscreen).toBe(true);
        expect(Math.min(box.left, box.right)).toBeGreaterThanOrEqual(2);
        expect(box.height).toBeGreaterThanOrEqual(24);
      }
      if (width === 600) await buttons(page).nth(1).click();
      else {
        await page.keyboard.press('Tab');
        await expect(focused(page)).toHaveText('Hide again');
        await page.keyboard.press('Enter');
      }
      await expect(photos(page)).toHaveCount(2);
      await expect(buttons(page)).toHaveCount(4);
      if (width !== 600) await expect(focused(page)).toHaveText('Not an ad');
      await expect(buttons(page).first()).toHaveAccessibleName(/1 of 2/);
      await page.waitForTimeout(850);
      await expect(photos(page)).toHaveCount(2);
      await msg(app, tabId, {type:'reveal',on:false});
      await expect(photos(page)).toHaveCount(0);
      await review(page,tabId);
    } finally { await page.close(); }
  });
}

test('dismissing every chip ends the review and keeps the original hides', async () => {
  const {page,tabId} = await visit(340);
  try {
    await review(page,tabId);
    for (const remaining of [2,1,0]) {
      await buttons(page).nth(1).click();
      await expect(photos(page)).toHaveCount(remaining);
    }
    await expect(buttons(page)).toHaveCount(0);
    await expect.poll(async () => (await msg(app, tabId, {type:'getState'})).revealed).toBe(false);
    await review(page,tabId);
  } finally { await page.close(); }
});

test('Undo restores the outlined item and describes its actual visibility', async () => {
  const {page,tabId} = await visit(320);
  try {
    await review(page,tabId);
    const name = await focused(page).getAttribute('aria-label');
    expect(name).toBeTruthy();
    await page.keyboard.press('Enter');
    const status = page.locator('[data-winnow-toast] [role=status]');
    await expect(status.getByRole('button', {name:'Undo'})).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(status).toContainText('visible during review');
    await expect(photos(page)).toHaveCount(3);
    await expect(focused(page)).toHaveAttribute('aria-label', name!);
    await msg(app, tabId, {type:'reveal',on:false});
    await expect(photos(page)).toHaveCount(0);
  } finally { await page.close(); }
});

test('a delayed shortcut lookup cannot take focus from Review', async () => {
  const {page,tabId} = await visit(320);
  const panel = await app.context.newPage();
  try {
    // Avoid testing a disabled "Scanning…" button that cannot receive
    // focus in the first place. Wait for the worker's finished report.
    await expect.poll(() => app.sw.evaluate(async id => {
      const state = await chrome.tabs.sendMessage(id, {type:'getState'}, {frameId:0});
      return state.phase;
    }, tabId)).toBe('done');
    await panel.addInitScript(() => {
      // Only delay the lookup in this disposable panel. Release it after
      // the user reaches Review, leaving the actual shortcut unchanged.
      const lookup = chrome.commands.getAll.bind(chrome.commands);
      const pending = new Promise<void>(resolve => {
        window.addEventListener('finish-shortcut', () => resolve(), {once:true});
      });
      Object.defineProperty(chrome.commands, 'getAll', { value: async () => {
        document.documentElement.dataset.waiting = 'yes';
        await pending;
        const result = await lookup();
        requestAnimationFrame(() => { document.documentElement.dataset.done = 'yes'; });
        return result;
      }});
    });
    await panel.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
    await expect(panel.locator('html')).toHaveAttribute('data-waiting','yes');
    await expect(panel.locator('#run')).toBeEnabled();
    const review = panel.locator('#reveal');
    await expect(review).toBeVisible();
    await review.focus();
    await panel.evaluate(() => window.dispatchEvent(new Event('finish-shortcut')));
    await expect(panel.locator('html')).toHaveAttribute('data-done','yes');
    await expect(review).toBeFocused();
    await panel.keyboard.press('Enter');
    await expect(photos(page)).toHaveCount(3);
  } finally { await panel.close(); await page.close(); }
});

test('the popup distinguishes items under review from items still hidden', async () => {
  const {page,tabId} = await visit(600);
  const panel = await app.context.newPage();
  try {
    await panel.setViewportSize({width:300,height:520});
    await panel.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
    const toggle = panel.locator('#reveal');
    const headline = panel.locator('#headline');
    await toggle.click();
    await expect(headline).toContainText('3 items shown for review');
    await buttons(page).nth(1).click();
    await expect(photos(page)).toHaveCount(2);
    await expect(headline).toContainText('2 items shown for review · 1 hidden');
    await toggle.click();
    await expect(headline).toContainText('3 ads hidden');
    await expect(photos(page)).toHaveCount(0);
  } finally { await panel.close(); await page.close(); }
});

test('search filters survive review and the field owns Escape after a correction', async () => {
  const {page,tabId} = await visit(600);
  const panel = await app.context.newPage();
  try {
    await page.evaluate(() => {
      const input = document.createElement('input');
      input.type = 'search';
      document.body.prepend(input);
      input.oninput = () => {
        for (const item of document.querySelectorAll<HTMLElement>('.slot:not(:first-child)')) {
          item.hidden = !!input.value;
        }
      };
    });
    const search = page.getByRole('searchbox');
    await search.fill('first');
    await panel.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
    await panel.locator('#reveal').click();
    const headline = panel.locator('#headline');
    await expect(photos(page)).toHaveCount(1);
    await expect(headline).toContainText('1 item shown for review · 2 hidden');
    await page.bringToFront();
    await buttons(page).filter({hasText:'Not an ad'}).first().click();
    await expect(headline).toContainText('0 items shown for review · 2 hidden');
    await msg(app,tabId,{type:'reveal',on:false});
    await search.focus();
    await expect(page.getByRole('button',{name:'Undo'})).toBeVisible();
    await search.press('Escape');
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await expect(photos(page)).toHaveCount(1);
  } finally { await panel.close(); await page.close(); }
});
