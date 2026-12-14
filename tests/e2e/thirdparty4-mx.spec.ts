// Round-6 fixes for the checker-5 player (M1) and repeated-undo (M4) findings.
// M1: a video/audio player is never hidden whole; at most its ad bar goes.
// M4: when a page keeps undoing hides, Winnow backs off and re-applies them, and its report
//     never claims "0 hidden" while the ads it found stand revealed.
import { test, expect, type Worker, type BrowserContext } from '@playwright/test';
import { startServer } from '../../fixtures/thirdparty4/server.mjs';
import { configure, launchWithExtension, scrollThrough, tabIdFor, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
let srv: { server: import('node:http').Server; port: number };

test.beforeAll(async () => {
  srv = await startServer(0);
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, {});
});
test.afterAll(async () => {
  await app?.close();
  srv?.server.close();
});

const state = (tabId: number) =>
  app.sw.evaluate((tabId) => chrome.tabs.sendMessage(tabId, { type: 'getState' }, { frameId: 0 }).catch(() => null), tabId) as Promise<{ hidden: number; contested?: number } | null>;

test('M1: no player (canvas, shadow root, frame, audio bar) is hidden whole', async () => {
  test.setTimeout(240_000);
  const bad: string[] = [];
  for (let p = 1; p <= 10; p++) {
    const url = `http://fc5.test:${srv.port}/x-player.html?p=${p}`;
    const page = await app.context.newPage();
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(800);
    await scrollThrough(page, 120);
    await waitForQuiet(app.sw, await tabIdFor(app.sw, url), { quietMs: 1200, timeoutMs: 30000 }).catch(() => {});
    const r = await page.evaluate(() => (window as unknown as { __report: () => { playerHidden: boolean; partsHidden: string[] } }).__report());
    if (r.playerHidden) bad.push(`p=${p}: player hidden whole`);
    await page.close();
  }
  expect(bad, bad.join('\n')).toEqual([]);
});

for (const m of ['strip3', 'loop', 'observer']) {
  test(`M4: page that undoes hides (${m}) is never reported as 0 hidden with ads revealed`, async () => {
    test.setTimeout(90_000);
    const url = `http://fc5.test:${srv.port}/x-tamper.html?m=${m}`;
    const page = await app.context.newPage();
    await page.goto(url, { waitUntil: 'load' });
    const tabId = await tabIdFor(app.sw, url);
    await waitForQuiet(app.sw, tabId, { quietMs: 1200, timeoutMs: 20000 }).catch(() => {});
    await page.waitForTimeout(6000);
    const s = await state(tabId);
    const r = await page.evaluate(() => (window as unknown as { __report: () => Record<string, unknown> }).__report());
    const revealed = ['sponsoredCard', 'adSlot', 'promotedPost'].filter((k) => r[k] === 'VISIBLE').length;
    expect(r.ordinaryHidden).toBe(0);
    expect(s).not.toBeNull();
    // Either the ads are hidden, or the report says the page is undoing them.
    if (revealed) expect((s!.contested ?? 0) + (s!.hidden ?? 0), JSON.stringify({ s, r })).toBeGreaterThan(0);
    if (m === 'strip3') expect(revealed, JSON.stringify(r)).toBe(0); // a page that stops undoing ends up with every ad hidden
    await page.close();
  });
}
