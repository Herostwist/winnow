// The keyboard outline must stay on the visible dialog, even when that dialog
// is the last thing on a long page and the preceding article is inert.
import { test, expect } from '@playwright/test';
import { hideRules, open, pick, reset10, setup10, ui, type App } from './ui10-helpers.ts';

let app: App, port: number, close: () => Promise<void>;
const url = (name: string) => `http://pier.test:${port}/${name}`;

function sheet(kind: 'veil' | 'native' | 'fixed' | 'single' | 'aria'): string {
  const tag = kind === 'native' ? 'dialog' : 'aside';
  const veil = kind === 'veil' || kind === 'single';
  return `<!DOCTYPE html><meta charset="utf-8"><title>Ferry times</title>
    <style>
      body { margin:0; font:16px/1.4 sans-serif }
      main { width:95%; margin:auto }
      main p { height:110px; margin:0 }
      #veil { position:fixed; inset:0; background:#1238 }
      #panel { position:fixed; inset:0; margin:auto; box-sizing:border-box; width:min(466px,94vw); height:251px; background:white; border:1px solid; padding:20px }
      h2,h3,#message { margin:0 0 8px }
      h2 { height:36px } h3 { height:29px } #message { height:52px }
      #mail { width:120px }
    </style>
    <main ${veil ? 'inert aria-hidden="true"' : ''}>
      <p id="route">Departure timetable</p>
      ${Array.from({ length: 32 }, (_, i) => `<p>Crossing ${i} leaves from the north pier.</p>`).join('')}
    </main>
    ${veil ? '<div id="veil"></div>' : ''}
    <${tag} id="panel" role="dialog" aria-label="Weekly crossings" ${kind === 'aria' ? 'aria-modal="true"' : ''}>
      ${kind === 'single' ? 'All services running' : `
        <h2>Island letters</h2><h3>Every Friday</h3>
        <p id="message">Harbour news and ferry times</p>
        <input aria-label="Email" id="mail" type="email"><button>Join</button>`}
    </${tag}>
    ${kind === 'native' ? '<script>document.querySelector("dialog").showModal()</script>' : ''}`;
}

function edgePage(side: 'top' | 'app' | 'bottom' | 'mixed'): string {
  const footer = side === 'bottom' || side === 'mixed';
  return `<!doctype html><meta charset="utf-8"><title>Tide tables</title>
    <style>body{width:810px;max-width:95%;margin:90px auto;font:16px Georgia}
      #edge{position:fixed;left:0;right:0;${footer ? 'bottom:0;height:100px' : 'top:0;height:52px;padding:14px'};
      box-sizing:border-box;text-align:center;background:#cde;z-index:81}
      #bodycopy{height:2100px;margin-top:135px;background:#eee} img{max-width:80%;height:70px}</style>
    <h1>Harbour wall repairs</h1><p>Ferries run at ten and twelve.</p>
    <article><section id="bodycopy">Long article</section></article>
    <div id="edge">${footer ? `<small>Advertisement</small><br>
      <a href="https://shop.test/sale"><img width="728" height="70" alt="Sale"
         src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='728' height='70'%3E%3Crect width='728' height='70'/%3E%3C/svg%3E"></a>
      <button>${side === 'mixed' ? 'Weather' : 'Close'}</button>` :
      side === 'app' ? '<b>Pier app</b> Faster in the app. <a href="#">Open</a> <button>Not now</button>' :
      'Winter sale, 20% off. <a href="#">Shop now</a> <button>Close</button>'}</div>`;
}

test.beforeAll(async () => {
  ({ app, port, close } = await setup10('manual', {
    '/veil': sheet('veil'), '/native': sheet('native'), '/fixed': sheet('fixed'),
    '/single': sheet('single'), '/aria': sheet('aria'),
    '/controls': '<!doctype html><meta charset=utf-8><main><h1>Capital news</h1><section id="pair"><img alt="Shoes" width="300" height="200" style="display:block;background:green"><button>Listen to the story</button></section><p>Reading column</p></main>',
    '/opening': edgePage('bottom')
      .replace('<h1>', '<style>@keyframes intro{from{opacity:0}to{opacity:1}}main{animation:intro 1.5s ease-in both}</style><main><h1>')
      .replace('</article>', '<p><a href="/news">Story link</a><input aria-label="Search"></p></article></main>'),
    '/top': edgePage('top'), '/app': edgePage('app'), '/bottom': edgePage('bottom'), '/mixed': edgePage('mixed'),
  }));
});
test.afterAll(async () => close?.());
test.beforeEach(async () => reset10(app));

for (const [kind, width, height, rtl] of [
  ['veil', 300, 560, false], ['native', 480, 442, false],
  ['veil', 520, 305, false], ['aria', 306, 480, true],
] as const) test(`modal peers in both directions — ${kind} ${width}px`, async ({}, info) => {
  const { page, tabId, cdp } = await open(app, url(kind), width, height);
  if (rtl) await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
  await page.emulateMedia({ forcedColors: width <= 480 ? 'active' : 'none', reducedMotion: 'reduce' });
  await page.locator('#mail').focus();
  expect((await pick(app, tabId)).ok).toBe(true);
  const label = async () => (await ui(cdp)).picker?.label;
  const press = async (key: string) => { await page.keyboard.press(key); return label(); };
  const start = await label();
  expect(start).toMatch(/^Pop-up.* × 251$/);
  expect(await press('ArrowRight')).toMatch(/^Heading in this pop-up .* × 36$/);
  await page.screenshot({ path: info.outputPath('first-peer.png') });
  expect(await press('ArrowRight')).toMatch(/^Heading in this pop-up .* × 29$/);
  expect(await press('ArrowLeft')).toMatch(/^Heading in this pop-up .* × 36$/);
  expect(await press('ArrowLeft')).toMatch(/^Section in this pop-up .* × 52$/);
  expect(await press('ArrowUp')).toBe(start);
  expect(await press('ArrowDown')).toMatch(/^Section in this pop-up .* × 52$/);
  expect(await press('ArrowRight')).toMatch(/^Heading in this pop-up .* × 36$/);
  expect(await press('ArrowUp')).toBe(start);
  expect(await press('ArrowLeft')).toMatch(/^Section in this pop-up .* × 52$/);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#mail')).toBeFocused();
  expect(await hideRules(app)).toEqual([]);
  await page.close();
});

test('a modal without another block stays outlined on either arrow', async () => {
  const { page, tabId, cdp } = await open(app, url('single'), 300, 560);
  expect((await pick(app, tabId)).ok).toBe(true);
  const start = (await ui(cdp)).picker?.label;
  expect(start).toMatch(/^Pop-up/);
  for (const key of ['ArrowLeft', 'ArrowRight']) {
    await page.keyboard.press(key);
    expect((await ui(cdp)).picker?.label).toBe(start);
  }
  await page.keyboard.press('Escape');
  await page.close();
});

test('a non-modal floating panel still allows keyboard selection of the page', async () => {
  const { page, tabId, cdp } = await open(app, url('fixed'), 800, 600);
  expect((await pick(app, tabId)).ok).toBe(true);
  expect((await ui(cdp)).picker?.label).toMatch(/^Pop-up/);
  await page.keyboard.press('ArrowRight');
  expect((await ui(cdp)).picker?.label).toBe('Section · 760 × 110');
  await page.keyboard.press('Escape');
  await page.close();
});

test('a keyboard pick hides only the outlined part and Undo returns to the email field', async () => {
  const { page, tabId, cdp } = await open(app, url('native'), 480, 442);
  await page.locator('#mail').focus();
  expect((await pick(app, tabId)).ok).toBe(true);
  await page.keyboard.press('ArrowRight');
  expect((await ui(cdp)).picker?.label).toMatch(/^Heading in this pop-up .* × 36$/);
  await page.keyboard.press('Enter');
  await expect(page.locator('h2')).toBeHidden();
  await expect(page.locator('dialog:modal')).toBeVisible();
  await expect(page.locator('h3')).toBeVisible();
  await expect(page.locator('#route')).toBeVisible();
  await expect.poll(async () => (await hideRules(app)).length).toBe(1);
  await expect.poll(async () => (await ui(cdp)).toast).toContain('Undo');
  await page.keyboard.press('Enter');
  await expect(page.locator('h2')).toBeVisible();
  await expect(page.locator('#mail')).toBeFocused();
  await expect.poll(async () => hideRules(app)).toEqual([]);
  await page.close();
});

test('using arrows does not change the default whole-dialog pointer selection', async () => {
  const { page, tabId, cdp } = await open(app, url('veil'), 480, 600);
  expect((await pick(app, tabId)).ok).toBe(true);
  await page.keyboard.press('ArrowRight');
  expect((await ui(cdp)).picker?.label).toMatch(/^Heading in this pop-up/);
  const message = (await page.locator('#message').boundingBox())!;
  await page.mouse.move(message.x + 20, message.y + 12, { steps: 4 });
  await expect.poll(async () => (await ui(cdp)).picker?.label).toMatch(/^Pop-up/);
  await page.keyboard.press('Escape');
  await page.close();
});

test('a site dismissing its dialog releases keyboard navigation back to the page', async () => {
  const { page, tabId, cdp } = await open(app, url('veil'), 800, 600);
  expect((await pick(app, tabId)).ok).toBe(true);
  await page.keyboard.press('ArrowRight');
  expect((await ui(cdp)).picker?.label).toMatch(/^Heading in this pop-up/);
  await page.evaluate(() => {
    document.querySelector('aside')!.hidden = true;
    document.querySelector('#veil')!.remove();
    document.querySelector('main')!.inert = false;
    document.querySelector('main')!.removeAttribute('aria-hidden');
  });
  await page.keyboard.press('ArrowRight');
  expect((await ui(cdp)).picker?.label).toBe('Section · 760 × 110');
  await page.keyboard.press('Escape');
  await page.close();
});

for (const [kind, width] of [['top', 1360], ['app', 390], ['bottom', 1360], ['mixed', 1360]] as const) {
  test('picker allows a centre click on a fixed strip — ' + kind, async () => {
    const {page, tabId, cdp} = await open(app, url(kind), width, 900);
    try {
      expect((await pick(app, tabId)).ok).toBe(true);
      const edge = page.locator('#edge');
      const bounds = (await edge.boundingBox())!;
      const x = width / 2, y = bounds.y + Math.min(34, bounds.height / 2);
      await page.mouse.move(x, y);
      await page.waitForTimeout(120);
      await page.mouse.click(x, y);
      await expect.poll(async () => !!(await ui(cdp)).picker, {timeout:2500}).toBe(false);
      const check = async () => {
        if (kind === 'mixed') {
          await expect(edge.locator('img')).toBeHidden({timeout:2800});
          await expect(edge.getByRole('button', {name:'Weather'})).toBeVisible();
        } else await expect(edge).toBeHidden({timeout:2800});
        await expect(page.locator('#bodycopy')).toBeVisible();
      };
      await check();
      await expect.poll(async () => (await hideRules(app)).length).toBe(1);
      await page.reload();
      await check();
    } finally { await page.close(); }
  });
}

for (const scenario of ['arrival', 'reload']) test('saved strip does not own a replacement site control — ' + scenario, async () => {
  const {page, tabId} = await open(app, url('bottom'), 1360, 900);
  try {
    expect((await pick(app, tabId)).ok).toBe(true);
    await page.mouse.move(680, 834);
    await page.waitForTimeout(100);
    await page.mouse.click(680, 834);
    await expect(page.locator('#edge')).toBeHidden({timeout:2500});
    await expect.poll(async () => (await hideRules(app)).length).toBe(1);
    if (scenario === 'arrival') {
      await page.locator('#edge button').evaluate(b => { b.textContent = 'Weather'; });
    } else {
      await page.goto(url('mixed'));
      await page.waitForTimeout(900);
    }
    const action = page.getByRole('button', {name:'Weather'});
    await expect(action).toBeVisible({timeout:2500});
    await action.click({timeout:2000});
  } finally { await page.close(); }
});


test('a button or link beside a picked image is never its caption', async () => {
  for (const tag of ['button', 'a', 'summary']) {
    const {page, tabId} = await open(app, url('controls'), 1150, 800);
    try {
      await page.locator('#pair button').evaluate((b, tag) => {
        b.outerHTML = '<' + tag + (tag === 'a' ? ' href="/article"' : '') + ' id="listen">Listen to the story</' + tag + '>';
      }, tag);
      expect((await pick(app, tabId)).ok).toBe(true);
      const r = (await page.locator('#pair img').boundingBox())!;
      await page.mouse.move(r.x + 110, r.y + 80);
      await page.waitForTimeout(100);
      await page.mouse.click(r.x + 110, r.y + 80);
      await expect(page.locator('#pair img')).toBeHidden({timeout:2100});
      await expect(page.locator('#listen')).toBeVisible({timeout:2100});
    } finally { await page.close(); await reset10(app); }
  }
});

for (const change of ['same', 'new control', 'stays dimmed']) test('fixed banner after a first-screen fade — ' + change, async () => {
  const {page, tabId} = await open(app, url('opening'), 1360, 900);
  try {
    await page.waitForTimeout(1700);
    expect((await pick(app, tabId)).ok).toBe(true);
    await page.mouse.move(680,834);
    await page.waitForTimeout(130);
    await page.mouse.click(680,834);
    const banner = page.locator('#edge');
    await expect(banner).toBeHidden({timeout:2500});
    await expect.poll(async () => (await hideRules(app)).length).toBe(1);
    if (change !== 'same') {
      await page.addInitScript(variant => {
        document.addEventListener('DOMContentLoaded', () => {
          if (variant === 'new control') setTimeout(() => {
            document.querySelector('button')!.textContent = 'Ferry times';
          }, 450);
          else document.querySelector('main')!.style.cssText = 'animation:none;opacity:.3';
        });
      },change);
    }
    await page.reload();
    await page.waitForTimeout(2800);
    if (change !== 'same') {
      await expect(banner).toBeVisible();
      await expect(banner.getByRole('button', { name:change === 'new control' ? 'Ferry times' : 'Close' })).toBeVisible();
      return;
    }
    await expect(banner).toBeHidden({timeout:1300});
    await page.getByRole('textbox').fill('boats');
    await expect(page.getByRole('textbox')).toHaveValue('boats');
  } finally {await page.close()}
});
