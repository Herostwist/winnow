// A deliberate pick on a floating player should include its close bar.
// Site controls outside the media are never part of that implicit pick.
import { test, expect } from '@playwright/test';
import { hideRules, open, pick, reset10, setup10, ui, type App } from './ui10-helpers.ts';

let app: App, port: number, close: () => Promise<void>;
const url = (page: string) => `http://quay.test:${port}/${page}`;
const frame = '<iframe src="/media" title="Video player"></iframe>';
const dismiss = '<button id="x">Close</button>';

function story(children: string, css = '') {
  return `<!doctype html><meta charset=utf-8><title>Harbour report</title>
    <style>body{margin:0;font:16px/1.5 Georgia}
    #grain{position:fixed;inset:0;pointer-events:none;z-index:9999;opacity:.06;
      background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='4'%3E%3Crect width='1' height='1'/%3E%3C/svg%3E")}
    #box{position:fixed;right:16px;bottom:16px;width:340px;height:210px;background:black;z-index:900}
    iframe,video{width:100%;height:180px;border:0;background:#222} ${css}</style>
    <main style="max-width:760px;margin:auto"><h1>Harbour works</h1><input placeholder="Search">
    <p>The sea wall has reopened to the public. A new path along the north side of the bay offers views
    of the lighthouse and the islands. <a href="#map">Plan your visit</a> before you set out.</p>
    <p>At high tide the lower path can still be slippery. The upper path is open at all times and has
    step-free access from the car park. Follow the signs to the harbour.</p>
    <p style="height:2000px">Local news</p></main>
    <div id="grain"></div><div id="box">${children}</div>`;
}

const mixed = {
  'extra': dismiss + '<button>Forecast</button>',
  'toggle': '<button aria-pressed="false">Close</button>',
  'menu': '<button aria-expanded="true">Close</button>',
  'other': '<button aria-label="Close">Weather</button>',
  'detached': '<button style="position:fixed;top:8px;left:8px">Close</button>',
  'hidden': dismiss + '<a href="#today" hidden>Today</a>',
  'text': 'Shipping forecast' + dismiss,
};
test.beforeAll(async () => {
  const pages: Record<string, string> = {
    '/media': '<body style="background:#333;color:white">Video player',
    '/corner': story(frame + dismiss),
    '/video': story('<video></video><button aria-label="Dismiss video">×</button>', '#box{left:8px;right:auto}'),
    '/strip': story(`<small>Advertisement</small><br>
      <a href="https://shop.test/sale"><img width="728" height="70" alt="Sale"
       src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='728' height='70'%3E%3Crect width='728' height='70'/%3E%3C/svg%3E"></a>
      ${dismiss}`, '#box{width:100%;right:0;bottom:0;height:100px;background:white;text-align:center}'),
  };
  for (const [key, buttons] of Object.entries(mixed)) pages['/' + key] = story(frame + buttons);
  ({ app, port, close } = await setup10('manual', pages));
});
test.afterAll(async () => close?.());
test.beforeEach(async () => reset10(app));

async function aim(name: string) {
  const tab = await open(app, url(name));
  const {page, tabId, cdp} = tab;
  const box = page.locator('#box');
  const b = (await box.boundingBox())!;
  const x = b.x + b.width / 2, y = b.y + Math.min(34, b.height / 2);
  expect((await pick(app, tabId)).ok).toBe(true);
  await page.mouse.move(x, y);
  await expect.poll(async () => (await ui(cdp)).picker?.label).toContain(
    name in mixed ? 'Embedded frame · 340 × 180' : name === 'strip' ? '1360 × 100' : 'Floating player · 340 × 210');
  return { ...tab, box, click: () => page.mouse.click(x, y) };
}

for (const name of ['corner', 'video']) test('centre pick hides just the floating player, including on reload — ' + name, async () => {
  const { page, box, click } = await aim(name);
  try {
    await click();
    await expect(box).toBeHidden();
    await expect.poll(() => hideRules(app)).toMatchObject([{path:'div#box', player:true}]);
    await page.reload();
    await expect(box).toBeHidden();
    await expect(page.locator('#grain')).toBeVisible();
    await page.getByPlaceholder('Search').fill('ships');
    await expect(page.getByPlaceholder('Search')).toHaveValue('ships');
  } finally { await page.close(); }
});

test('Smaller limits the pick to the embedded frame', async () => {
  const { page, box, cdp } = await aim('corner');
  try {
    await page.keyboard.press('ArrowDown');
    expect((await ui(cdp)).picker?.label).toContain('Embedded frame');
    await page.keyboard.press('Enter');
    await expect(box.locator('iframe')).toBeHidden();
    await expect(box.locator('button')).toBeVisible();
    await expect.poll(() => hideRules(app)).toMatchObject([{path:'div#box > iframe'}]);
    await page.reload();
    await expect(box.locator('iframe')).toBeHidden();
    await expect(box.locator('button')).toBeVisible();
  } finally { await page.close(); }
});

test('keyboard-only navigation can narrow a player without a pointer over the frame', async () => {
  const { page, tabId, cdp } = await open(app, url('corner'));
  try {
    expect((await pick(app, tabId)).ok).toBe(true);
    for (let i = 0; i < 8 && !(await ui(cdp)).picker?.label.includes('Floating player'); i++) {
      await page.keyboard.press('ArrowRight');
    }
    expect((await ui(cdp)).picker?.label).toContain('Floating player');
    await page.keyboard.press('ArrowDown');
    expect((await ui(cdp)).picker?.label).toContain('Embedded frame');
    await page.keyboard.press('Escape');
    expect(await hideRules(app)).toEqual([]);
  } finally { await page.close(); }
});

test('Bigger restores the player outline and Undo brings back the whole player', async () => {
  const { page, box, cdp } = await aim('corner');
  try {
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    expect((await ui(cdp)).picker?.label).toContain('Floating player');
    await page.keyboard.press('Enter');
    await expect(box).toBeHidden();
    await page.locator('[data-winnow-toast]').getByRole('button', {name:'Undo'}).click();
    await expect(box.locator('iframe')).toBeVisible();
    await expect(box.locator('button')).toBeVisible();
    await expect.poll(() => hideRules(app)).toEqual([]);
  } finally { await page.close(); }
});

for (const name of Object.keys(mixed)) test('independent player neighbour stays — ' + name, async () => {
  const {page, box, click} = await aim(name);
  try {
    await click();
    await expect(box.locator('iframe')).toBeHidden();
    await expect(box.getByRole('button').last()).toBeVisible();
  } finally { await page.close(); }
});

test('a control added after hover invalidates the player outline', async () => {
  const {page, box, cdp} = await aim('corner');
  try {
    await box.evaluate(e => e.insertAdjacentHTML('beforeend', '<button>Weather</button>'));
    await page.keyboard.press('Enter');
    await expect(box.getByText('Weather')).toBeVisible();
    expect((await ui(cdp)).picker?.note).toContain('changed');
    expect(await hideRules(app)).toEqual([]);
  } finally { await page.close(); }
});

for (const change of ['new action','toggle','replacement','player to strip','strip to player']) {
  test('a saved pick releases changed content — ' + change, async () => {
    const { page, box, click } = await aim(change === 'strip to player' ? 'strip' : 'corner');
    try {
      await click();
      await expect(box).toBeHidden();
      await expect.poll(async () => (await hideRules(app)).length).toBe(1);
      if (change === 'new action') await box.evaluate(e => e.insertAdjacentHTML('beforeend', '<button>Weather</button>'));
      else if (change === 'toggle') await box.locator('button').evaluate(e => e.setAttribute('aria-pressed', 'true'));
      else {
        await page.goto(url(change === 'replacement' ? 'extra' : change === 'player to strip' ? 'strip' : 'corner'));
        await page.waitForTimeout(900);
      }
      await expect(box.getByRole('button').last()).toBeVisible({timeout:3000});
      await expect(box.locator('img,iframe')).toBeVisible({timeout:3000});
    } finally { await page.close(); }
  });
}
