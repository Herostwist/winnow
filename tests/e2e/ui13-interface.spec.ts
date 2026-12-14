// Picker navigation and the extension pages in their own throwaway Chromium profile.
import { test, expect } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure } from '../harness.mjs';
import { createServer } from 'node:http';
import { BASE, setup10, open, pick, ui, type App } from './ui10-helpers.ts';

let app: App, port: number, close: () => Promise<void>;
const article = `<!doctype html><style>
  body { margin: 0 auto; width: min(800px, 100%); padding-top: 420px; }
  p { height: 62px; margin: 0; }
  #author { height: 31px; }
  figure { margin: 0; height: 421px; background: #eee; }
  aside { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); width: min(420px, 90%); background: white; box-shadow: 0 8px 40px #0003; }
</style><p>Community garden opens on Saturday</p><div id="author">By Anna Green</div>
<figure><figcaption>Our new greenhouse</figcaption></figure>`;
test.beforeAll(async () => {
  ({ app, port, close } = await setup10('manual', {
    '/news': article,
    '/join': article + '<aside role="dialog"><h2>Join our newsletter</h2><h3>Every Friday</h3><input type="email"><button>Subscribe</button></aside>',
  }));
});
test.afterAll(async () => close?.());
const url = (path: string) => `http://garden.test:${port}/${path}`;

test('short bylines are reachable in order between the introduction and picture', async () => {
  const { page, tabId, cdp } = await open(app, url('news'));
  expect((await pick(app, tabId)).ok).toBe(true);
  const label = async () => (await ui(cdp)).picker?.label;
  expect(await label()).toContain('800 × 62');
  await page.keyboard.press('ArrowRight');
  expect(await label()).toContain('800 × 31');
  await page.keyboard.press('ArrowRight');
  expect(await label()).toContain('800 × 421');
  await page.keyboard.press('ArrowLeft');
  expect(await label()).toContain('800 × 31');
  await page.keyboard.press('Escape');
  await page.close();
});

test('keyboard traversal includes the news byline before the hero figure', async ({}, info) => {
  const server = await startFixtureServer(0);
  try {
    const port = (server.address() as { port: number }).port;
    const { page, tabId, cdp } = await open(app, `http://dailyherald.test:${port}/news.html`);
    await page.locator('a').first().focus();
    expect((await pick(app, tabId)).ok).toBe(true);
    await page.keyboard.press('ArrowRight');
    const byline = (await page.locator('.byline').boundingBox())!;
    const label = (await ui(cdp)).picker?.label;
    expect(label).toContain(`${Math.round(byline.width)} × ${Math.round(byline.height)}`);
    await page.screenshot({ path: info.outputPath('keyboard.png') });
    await page.keyboard.press('Escape');
    await page.close();
  } finally {
    server.close();
  }
});

test('a newsletter with two headings starts whole and Smaller still reaches the heading', async ({}, info) => {
  const { page, tabId, cdp } = await open(app, url('join'), 320, 600);
  const box = (await page.locator('h2').boundingBox())!;
  expect((await pick(app, tabId)).ok).toBe(true);
  await page.mouse.move(box.x + 20, box.y + 12, { steps: 4 });
  await expect.poll(async () => (await ui(cdp)).picker?.label).toMatch(/^Pop-up/);
  await page.screenshot({ path: info.outputPath('picker.png') });
  await page.keyboard.press('ArrowDown');
  expect((await ui(cdp)).picker?.label).toMatch(/^Heading in this pop-up/);
  await page.keyboard.press('ArrowUp');
  expect((await ui(cdp)).picker?.label).toMatch(/^Pop-up/);
  await page.keyboard.press('Escape');
  await page.close();
});

test('light and dark extension pages fit narrow and regular windows', async ({}, info) => {
  const { page: site, tabId } = await open(app, url('news'));
  const page = await app.context.newPage();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const view of ['onboarding', 'options', 'popup']) {
      const popup = view === 'popup';
      for (const width of [300, popup ? 340 : 1024]) {
        await page.setViewportSize({ width, height: popup ? 560 : 800 });
        await page.goto(`chrome-extension://${app.extensionId}/${view}.html${popup ? '?tab=' + tabId : ''}`);
        if (popup) await expect(page.locator('#headline')).toHaveText('Ready');
        else await expect(page.locator('input[value=manual]')).toBeChecked();
        if (popup) {
          const thumb = page.locator('.switch span').first();
          await expect(thumb).toBeVisible();
          expect(await thumb.evaluate(e => getComputedStyle(e, '::after').transitionDuration)).toBe('0s');
        }
        await page.screenshot({ path: info.outputPath(`${view}-${colorScheme}-${width}.png`), fullPage: true });
        expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), view).toBeLessThanOrEqual(width);
        if (popup) expect.soft(await page.evaluate(() => document.body.scrollHeight)).toBeLessThanOrEqual(560);
        else {
          await page.locator(view === 'options' ? '#server-box summary' : '#ob-advanced > summary').click();
          expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), view + ' expanded').toBeLessThanOrEqual(width);
          const clipped = await page.locator('button:visible').evaluateAll(buttons =>
            buttons.filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent));
          expect.soft(clipped, view).toEqual([]);
        }
      }
    }
  }
  await page.close();
  await site.close();
});

test('a pending pop-up check leads to a named rule, and Show it again clears Undo', async ({}, info) => {
  const { page, tabId } = await open(app, url('layout/body-pinned'), 800, 600);
  const sheet = page.locator('#sheet');
  await expect(sheet).toBeVisible();
  const box = (await sheet.locator('h2').boundingBox())!;
  expect((await pick(app, tabId)).ok).toBe(true);
  // Record a rendered frame even when a fast machine finishes the check before
  // Playwright makes its first assertion.
  await page.evaluate(() => {
    const sample = () => {
      const notice = document.querySelector('[data-winnow-toast]')?.shadowRoot?.querySelector('[role=status]');
      if (!notice || !notice.getClientRects().length || !Number(getComputedStyle(notice).opacity)) requestAnimationFrame(sample);
      else document.documentElement.dataset.firstMessage = notice.textContent ?? '';
    };
    requestAnimationFrame(sample);
  });
  await page.mouse.click(box.x + 20, box.y + 10);
  const message = page.locator('[data-winnow-toast] [role=status]');
  await expect(page.locator('html')).toHaveAttribute('data-first-message', /Checking that the page still works/);
  await expect(message).toBeVisible();
  const undo = message.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeVisible();
  await undo.focus();
  await page.waitForTimeout(550);
  await expect(message).toContainText('Checking that the page still works');
  await expect(message).not.toContainText('180 days');
  await expect(message).toContainText('Hidden. Winnow will hide this pop-up');
  await expect(undo).toBeFocused();
  await expect(message.getByRole('button', { name: 'Undo' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('hidden.png') });

  const panel = await app.context.newPage();
  await panel.setViewportSize({ width: 300, height: 560 });
  await panel.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await expect(panel.locator('#popup-show')).toBeVisible();
  await panel.screenshot({ path: info.outputPath('popup-rule.png'), fullPage: true });
  expect.soft(await panel.evaluate(() => document.body.scrollHeight)).toBeLessThanOrEqual(560);
  await panel.locator('#popup-show').click();
  await expect(sheet).toBeVisible();
  await expect(message).toBeHidden();
  await expect(panel.locator('#popup-rule')).toContainText('shown again for this visit');
  await panel.goto(`chrome-extension://${app.extensionId}/options.html#corrections`);
  await expect(panel.locator('#rules-list')).toContainText('Pop-up: Letters from the estuary');
  await panel.screenshot({ path: info.outputPath('correction.png') });
  await panel.close();
  await page.close();
});

test('the welcome page leaves a saved server idle when the built-in model is in use', async () => {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(req.url ?? '');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'example-model' }] }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
  try {
    await configure(app.sw, { ...BASE, backend: { ...BASE.backend, server: { baseUrl, model: 'example-model' } } }, '');
    const page = await app.context.newPage();
    await page.goto(`chrome-extension://${app.extensionId}/onboarding.html#server`);
    await expect(page.locator('#ob-url')).toHaveValue(baseUrl);
    await page.waitForTimeout(500);
    expect(requests).toEqual([]);
    await page.locator('#ob-detect').click();
    await expect(page.locator('#ob-model')).toHaveValue('example-model');
    expect(requests).toContain('/v1/models');
    await page.close();
  } finally {
    server.close();
    await configure(app.sw, BASE, '');
  }
});
