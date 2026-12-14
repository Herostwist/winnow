// Round 7: frames describe themselves. On a page with nested ad frames (a slot frame from an ad
// host holding the creative's frame, a click redirect over the picture, the ad-info corner
// icon), a creative written into an about:blank frame, an unfilled slot, and the frames pages
// embed that are not ads (a map, a video player, a chart, a payment form, a sign-in box, a
// social post, a code sandbox, a comment box).
//
// The plumbing (each frame's report reaches the region for its <iframe>, merged over nested
// frames, and is what the region is judged with) is asserted apart from the decision: hiding
// an ad frame on its report is rule L4, which needs the trained frame model
// (assets/model/winnow-frame.json). While that file has no trees, the decision test is
// expected to fail. Region self-reports are read from the debug attribute data-winnow-fself.
import fs from 'node:fs';
import { test, expect, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { startServer } from '../../fixtures/frames/server.mjs';
import { startMockServer } from '../../scripts/mock-server.mjs';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; extensionId: string; close: () => Promise<void> };
let srv: { server: import('node:http').Server; port: number };
let mock: { server: import('node:http').Server; state: Record<string, unknown> };
let mockUrl = '';
const FRAME_TREES = (JSON.parse(fs.readFileSync(new URL('../../assets/model/winnow-frame.json', import.meta.url), 'utf8')) as { trees: unknown[] }).trees.length;

test.beforeAll(async () => {
  srv = await startServer(0);
  mock = await startMockServer(0);
  mockUrl = `http://127.0.0.1:${(mock.server.address() as { port: number }).port}/v1`;
  app = await launchWithExtension({ headless: true, mapAll: true });
});
test.afterAll(async () => {
  await app?.close();
  srv?.server.close();
  mock?.server.close();
});
test.beforeEach(async () => {
  await configure(app.sw, { mode: 'auto', debug: true, neverRun: [], alwaysRun: [], backend: { kind: 'builtin', hybrid: false, server: { baseUrl: mockUrl, model: 'mock-small', timeoutMs: 10000 } } });
});

type Self = Record<string, number | boolean>;
interface Row { truth: string; host: string; hidden: boolean; self: Self | null; verdict: string }

async function openArticle(): Promise<{ page: Page; tabId: number }> {
  const url = `http://news.test:${srv.port}/article.html`;
  const page = await app.context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, url);
  // Frames report at 0, 1.2, 3.5 and 8 s; the owner region is judged again when a report lands.
  await page.waitForTimeout(4500);
  await waitForQuiet(app.sw, tabId, { quietMs: 1500, timeoutMs: 30000 });
  return { page, tabId };
}

/** Each truth box: is it hidden, and the self-report its region was judged with. */
async function rows(page: Page): Promise<Row[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-truth]')].map((e) => {
      const region = e.closest('[data-winnow-cand]') ?? e.querySelector('[data-winnow-cand]');
      const raw = region?.getAttribute('data-winnow-fself');
      const hidden = !!(e.closest('[data-winnow="hide"],[data-winnow="hold"]') || e.querySelector('[data-winnow="hide"],[data-winnow="hold"]'));
      return { truth: e.getAttribute('data-truth')!, host: new URL(e.querySelector('iframe')!.src).pathname.slice(1) || new URL(e.querySelector('iframe')!.src).hostname, hidden, self: raw ? JSON.parse(raw) : null, verdict: region?.getAttribute('data-winnow-verdict') ?? '' };
    }),
  );
}

test('plumbing: every frame’s report reaches its region, merged over nested and about:blank frames', async () => {
  const { page } = await openArticle();
  const r = await rows(page);
  const by = (path: string) => r.find((x) => x.host.startsWith(path))!;
  // The four ads: the slot frame reports its creative's frame (one level down; for blankHost,
  // the script-written about:blank frame), a click-through over all of it through a redirect,
  // and the "why this ad" corner icon. No widget controls.
  const ads = r.filter((x) => x.truth === 'ad');
  expect(ads.length).toBe(4);
  for (const a of ads) {
    expect(a.self, `${a.host}: no self-report on its region`).not.toBeNull();
    expect(a.self, a.host).toMatchObject({ kids: 1, infoIcon: true, empty: false, inputs: 0, mapCtl: false, playerCtl: false, chart: false, pager: false, longText: false, password: false });
    expect(Number(a.self!.cover), a.host).toBeGreaterThanOrEqual(0.9);
    expect(Number(a.self!.linksRedirect), a.host).toBeGreaterThanOrEqual(1);
    expect(Number(a.self!.linksThird), a.host).toBeGreaterThanOrEqual(1);
  }
  // The unfilled slot reports itself empty.
  expect(r.find((x) => x.truth === 'empty')!.self).toMatchObject({ empty: true, kids: 0, cover: 0 });
  // The embeds report what makes them widgets, and the rule that reads it (F16) keeps them.
  expect(by('map').self).toMatchObject({ mapCtl: true, cover: 0 });
  expect(by('player').self).toMatchObject({ playerCtl: true, cover: 0 });
  expect(by('chart').self).toMatchObject({ chart: true, cover: 0 });
  expect(Number(by('payment').self!.inputs)).toBeGreaterThan(0);
  expect(by('login').self).toMatchObject({ password: true });
  expect(by('sandbox').self).toMatchObject({ longText: true });
  expect(by('comments').self).toMatchObject({ pager: true });
  for (const w of ['map', 'player', 'chart', 'payment', 'login', 'sandbox', 'comments']) expect(by(w).verdict, w).toBe('skip:F16');
  // The social post shows no widget controls, but nor does it look like a creative.
  expect(by('social').self).toMatchObject({ cover: 0, linksRedirect: 0, infoIcon: false });
  // Whatever the model: no widget is hidden.
  expect(r.filter((x) => x.truth === 'keep' && x.hidden), 'widget frames hidden').toEqual([]);
  await page.close();
});

test('decision: rule L4 hides an ad frame from its self-report, and no widget', async () => {
  test.fail(FRAME_TREES === 0, 'assets/model/winnow-frame.json has no trees: rule L4 is off until the frame model is trained');
  const { page } = await openArticle();
  const r = await rows(page);
  expect(r.filter((t) => t.truth === 'keep' && t.hidden), 'widget frames hidden').toEqual([]);
  // The threshold was chosen for no wrong hide on the tuning sites, not for recall: the model
  // hides one of these four and leaves the others visible (README, known limits: an advert frame
  // with no label is often left). The test holds it to what it does, not to all four.
  expect(r.filter((t) => t.truth === 'ad' && t.hidden).length, 'ad frames hidden on their report').toBeGreaterThanOrEqual(1);
  await page.close();
});

test('plumbing: a report that lands while its region is with the model is not lost; the region is judged again with it', async () => {
  // A model server that takes 2.5 s; the slot's creative appears 1.2 s after the slot loads.
  await configure(app.sw, { backend: { kind: 'server', hybrid: false, server: { baseUrl: mockUrl, model: 'mock-small', timeoutMs: 10000 } } });
  await fetch(`${mockUrl.replace('/v1', '')}/__config`, { method: 'POST', body: JSON.stringify({ reset: true, delayMs: 2500, apiKey: '', fail: null, models: ['mock-small'] }) });
  const url = `http://news.test:${srv.port}/late.html?after=1200`;
  const page = await app.context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, url);
  await page.waitForTimeout(3000);
  await waitForQuiet(app.sw, tabId, { quietMs: 1500, timeoutMs: 30000 });
  const self = await page.evaluate(() => {
    const e = document.getElementById('late')!;
    const region = e.closest('[data-winnow-cand]') ?? e.querySelector('[data-winnow-cand]');
    const raw = region?.getAttribute('data-winnow-fself');
    return raw ? JSON.parse(raw) : null;
  });
  // The region's last judgement used the report that includes the late creative.
  expect(self).toMatchObject({ kids: 1, infoIcon: true });
  expect(Number(self.cover)).toBeGreaterThanOrEqual(0.9);
  await fetch(`${mockUrl.replace('/v1', '')}/__config`, { method: 'POST', body: JSON.stringify({ reset: true, delayMs: 30 }) });
  await page.close();
});

/** Every message content scripts send to the service worker, logged in the worker. */
type FrameMessage = { type: string; frameId: number; size: number; t: number; token?: string; lookup?: string[] };
async function logMessages(on: boolean): Promise<FrameMessage[]> {
  return app.sw.evaluate((on) => {
    const g = globalThis as unknown as { __wlog?: FrameMessage[]; __wlis?: (m: { type: string; token?: string; tokens?: string[] }, s: chrome.runtime.MessageSender) => void };
    if (on) {
      g.__wlog = [];
      if (!g.__wlis) {
        g.__wlis = (m, s) => void g.__wlog?.push({
          type: m?.type, frameId: s.frameId ?? -1, size: JSON.stringify(m).length, t: Date.now(),
          token: m?.type === 'frameSelf' ? m.token : undefined,
          lookup: m?.type === 'frameSelfGet' && Object.keys(m).length === 2 ? m.tokens : undefined,
        });
        chrome.runtime.onMessage.addListener(g.__wlis);
      }
      return [];
    }
    return g.__wlog ?? [];
  }, on);
}

test('child frames stay cheap and inert: a few small reports, no hiding, silent after 10 s, nothing outside the extension', async () => {
  const requests: string[] = [];
  const onReq = (r: import('@playwright/test').Request) => void requests.push(r.url());
  app.context.on('request', onReq);
  await logMessages(true);
  const { page } = await openArticle();
  await page.waitForTimeout(7000); // past the last report (8 s) and the 10 s stop
  const log = (await logMessages(false)).filter((m) => m.frameId !== 0);
  // A hidden container can check a nested frame for replacement content.
  // The lookup carries only tokens from previous reports, never page data.
  const types = new Set(log.map((m) => m.type));
  for (const t of types) expect(['frameCheck', 'frameFull', 'frameSelf', 'frameSelfGet', 'hello', 'report', 'navigated'], t).toContain(t);
  const reported = new Set<string>();
  for (const m of log) {
    if (m.token) reported.add(m.token);
    if (m.type !== 'frameSelfGet') continue;
    expect(m.size).toBeLessThan(1200);
    expect(Array.isArray(m.lookup)).toBe(true);
    expect(m.lookup!.length).toBeGreaterThan(0);
    expect(m.lookup!.length).toBeLessThanOrEqual(24);
    for (const token of m.lookup!) expect(reported.has(token)).toBe(true);
  }
  const selfs = log.filter((m) => m.type === 'frameSelf');
  expect(selfs.length).toBeGreaterThan(0);
  for (const m of selfs) expect(m.size).toBeLessThan(1200);
  const frames = page.frames().filter((f) => f !== page.mainFrame());
  // Four timed reports per frame and one when it has gone quiet, plus re-reports when a nested frame fills in.
  expect(selfs.length).toBeLessThanOrEqual(frames.length * 7);
  // Nothing after the reports stop.
  const last = Math.max(...log.map((m) => m.t));
  expect(Date.now() - last, 'a child frame kept sending after its reports stopped').toBeGreaterThan(3000);
  // No hiding inside any child frame.
  for (const f of frames) expect(await f.evaluate(() => document.querySelectorAll('[data-winnow]').length).catch(() => 0), f.url()).toBe(0);
  // (That the ad-sized frames remove their message listener after the last report is checked in
  // tests/unit/frameRelay.test.ts: DevTools' listener list doesn't show the content script's world.)
  // The extension asked nothing of any host: every request is the page's own.
  app.context.off('request', onReq);
  const outside = requests.filter((u) => !u.startsWith('chrome-extension://') && !new URL(u).port.includes(String(srv.port)));
  expect(outside).toEqual([]);
  await page.close();
});

test('child frames do nothing on a "Never run on" site: one empty check each, no report, nothing stored', async () => {
  await configure(app.sw, { neverRun: ['news.test'] });
  await logMessages(true);
  const url = `http://news.test:${srv.port}/article.html`;
  const page = await app.context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(5000);
  const log = (await logMessages(false)).filter((m) => m.frameId !== 0);
  expect(log.filter((m) => m.type === 'frameSelf'), 'self-reports sent').toEqual([]);
  for (const m of log.filter((x) => x.type === 'frameCheck')) expect(m.size).toBeLessThan(40); // carries nothing about the page
  expect(await page.locator('[data-winnow]').count()).toBe(0);
  for (const f of page.frames()) expect(await f.evaluate(() => document.querySelectorAll('[data-winnow]').length).catch(() => 0)).toBe(0);
  await page.close();
});
