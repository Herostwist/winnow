// Third interim review (reviews/fable-interim7c), words and small things: F20 (names cut though
// they fit), F22 (what the picker calls a badge, one name for scanning again), F23 (no request to
// a model server nobody chose), F25 (old messages in Settings), and what to do about "unsure".
import http from 'node:http';
import { expect, test, type Page } from '@playwright/test';
import { configure, waitForQuiet } from '../harness.mjs';
import { BASE, getState, open, pick, setup, sleep, ui, type App } from './interim7c-helpers';

let app: App;
let port: number;
let close: () => Promise<void>;
test.beforeAll(async () => ({ app, port, close } = await setup('manual')));
test.afterAll(() => close());

async function popup(tabId: number, width = 340): Promise<Page> {
  const p = await app.context.newPage();
  await p.setViewportSize({ width, height: 900 });
  await p.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await expect(p.locator('#headline')).not.toHaveText('Loading…');
  return p;
}

test('F20: the site line names the site whole when two lines hold it, at 300 to 340 px, with and without a rule', async () => {
  const out: string[] = [];
  for (const [host, rules] of [['marketsquare.test', []], ['www.harbour-islands-group.test', ['www.harbour-islands-group.test']]] as [string, string[]][]) {
    await configure(app.sw, { ...BASE, alwaysRun: rules }, '');
    const { page, tabId } = await open(app, `http://${host}:${port}/unsure.html`);
    for (const w of [300, 320, 340]) {
      const p = await popup(tabId, w);
      await sleep(900); // the popup draws itself again every 700 ms
      // The host is in the header. The rule line names a matching rule,
      // or says that the site uses the default mode.
      const t = await p.evaluate(() => ({ host: document.querySelector('#host')!.textContent!, rule: document.querySelector('#site-rule')!.textContent!, over: document.documentElement.scrollWidth - document.documentElement.clientWidth, h: document.body.getBoundingClientRect().height }));
      const name = rules[0] ?? 'marketsquare.test';
      const text = rules.length ? t.rule : t.host;
      if (!rules.length) expect(t.rule).toBe('Uses default mode');
      if (!text.includes(name) || t.over > 0 || t.h > 600) out.push(`${w}px: "${text}" over=${t.over} h=${t.h}`);
      await p.close();
    }
    await page.close();
  }
  await configure(app.sw, BASE, '');
  expect(out).toEqual([]);
});

test('F23: looking into the model server box with the built-in model chosen asks nobody; Refresh and choosing the server do', async () => {
  const asked: string[] = [];
  const server = http.createServer((req, res) => {
    asked.push(`${req.method} ${req.url}`);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ object: 'list', data: [{ id: 'tiny-1b' }] }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
  const settings = { ...BASE, backend: { kind: 'builtin', hybrid: false, server: { baseUrl, model: '' } } };
  await configure(app.sw, settings, '');
  const p = await app.context.newPage();
  await p.goto(`chrome-extension://${app.extensionId}/options.html#model`);
  await p.locator('#server-box > summary').click();
  await sleep(1200);
  expect(asked).toEqual([]);
  await p.locator('#model-refresh').click();
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await expect(p.locator('#model-select')).toContainText('tiny-1b');
  asked.length = 0;
  await p.reload();
  await sleep(600);
  expect(asked).toEqual([]);
  await p.evaluate(() => (document.querySelector('input[name=backend][value=server]') as HTMLInputElement).click());
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await p.close();
  server.close();
  await configure(app.sw, BASE, '');
});

test('F25: Settings shows one answer at a time under the site lists, and the address tester names a rule as the user typed it', async () => {
  await configure(app.sw, { ...BASE, neverRun: ['xn--mnchen-3ya.de'] }, '');
  const p = await app.context.newPage();
  await p.goto(`chrome-extension://${app.extensionId}/options.html#sites`);
  p.on('dialog', (d) => void d.dismiss());
  const add = async (list: 'always' | 'never', v: string) => {
    await p.fill(`#${list}-input`, v);
    await p.press(`#${list}-input`, 'Enter');
    await sleep(300);
  };
  await add('never', '*');
  await expect(p.locator('#never-err')).toContainText('“*” was not added');
  await add('always', 'example.test');
  await expect(p.locator('#always-err')).toContainText('Added example.test');
  await expect(p.locator('#never-err')).toHaveText('');
  await p.fill('#tester-input', 'münchen.de');
  await expect(p.locator('#tester-out')).toContainText('matches “münchen.de”');
  await expect(p.locator('#tester-out')).not.toContainText('xn--');
  await p.close();
  await configure(app.sw, BASE, '');
});

test('when Winnow was unsure, the popup says what the user can do; an error offers "Scan again" like every other scan', async () => {
  await configure(app.sw, { ...BASE, mode: 'auto' }, '');
  const { page, tabId } = await open(app, `http://quaygazette.test:${port}/unsure.html`);
  await waitForQuiet(app.sw, tabId, { quietMs: 900, timeoutMs: 20000 });
  expect((await getState(app, tabId)).unsure).toBeGreaterThan(0);
  const p = await popup(tabId);
  await expect(p.locator('#detail')).toContainText('unsure, left visible');
  await expect(p.locator('#fix-text')).toContainText('Hide something Winnow missed');
  await expect(p.locator('#pick')).toBeVisible();
  await p.close();
  // A server that is not there.
  await configure(app.sw, { ...BASE, backend: { kind: 'server', hybrid: false, server: { baseUrl: 'http://127.0.0.1:9/v1', model: 'none' } } }, '');
  const second = await open(app, `http://quaygazette2.test:${port}/unsure.html`);
  const q = await popup(second.tabId);
  await q.locator('#run').click();
  await expect(q.locator('#headline')).toContainText('unreachable', { timeout: 15000 });
  await expect(q.locator('#run')).toHaveText('Scan again');
  await expect(q.locator('#fix-text')).toContainText('Scan again');
  await q.close();
  await second.page.close();
  await page.close();
  await configure(app.sw, BASE, '');
});

test('F22: the picker does not call a 12 px mark or a badge a section', async () => {
  const { page, tabId, cdp } = await open(app, `http://quaygazette.test:${port}/unsure.html`);
  await pick(app, tabId);
  await sleep(200);
  const b = (await page.locator('#dot').boundingBox())!;
  await page.mouse.move(b.x + 6, b.y + 6);
  await sleep(200);
  expect((await ui(cdp)).picker?.label).toMatch(/^Small item/);
  await page.keyboard.press('Escape');
  await page.close();
});
