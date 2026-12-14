// Round 9 recall: labelled adverts that r9f left on tuning sites, rebuilt with invented names
// (fixtures/recall9): a paid result in a shop's list, a result drawn as two stacked rows, an empty
// slot that shows only its own advert word. Beside each, what looks alike and must stay: animals to
// sponsor, small ads where every entry is an "Anzeige", search words highlighted, promoted jobs,
// featured homes, "Ad-free" badges, a police page about an "Anzeige". Shipped defaults.
import { test, expect, type Worker, type BrowserContext } from '@playwright/test';
import http from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { configure, launchWithExtension, scrollThrough, tabIdFor, waitForQuiet } from '../harness.mjs';

const DIR = new URL('../../fixtures/recall9/pages/', import.meta.url);
const PAGES = readdirSync(DIR).filter((f) => f.endsWith('.html')).map((f) => f.replace('.html', '')).sort();
let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
const server = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x');
  const name = u.pathname.slice(1).replace('.html', '');
  const ok = PAGES.includes(name);
  if (u.pathname === '/img') res.writeHead(200, { 'content-type': 'image/svg+xml' });
  else res.writeHead(ok ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
  res.end(u.pathname === '/img' ? '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="150"><rect width="100%" height="100%" fill="#9ab"/></svg>' : ok ? readFileSync(new URL(`${name}.html`, DIR)) : 'not found');
});
let port = 0;
test.beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, {}); // shipped defaults: automatic mode, built-in model
});
test.afterAll(async () => {
  await app?.close();
  server.close();
});

const ITEMS = '[id^="i0"],[id^="i1"]';
for (const name of PAGES) test(`recall pages: ${name}`, async () => {
  test.setTimeout(90_000);
  const url = `http://list.test:${port}/${name}.html`;
  const page = await app.context.newPage();
  await page.addInitScript((items) => {
    const seen = ((window as unknown as { seen: Set<string> }).seen = new Set<string>());
    new MutationObserver((ms) => {
      for (const m of ms) {
        const e = m.target as Element;
        const v = e.getAttribute('data-winnow');
        if (v !== 'hide' && v !== 'hold') continue; // hold: blanked while in view, closed later
        // The item it belongs to or, for a box around several, each of them.
        const own = e.closest(items);
        if (own) seen.add(own.id);
        else for (const x of e.querySelectorAll(items)) seen.add(x.id);
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-winnow'] });
  }, ITEMS);
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  expect(await page.locator(ITEMS).count(), 'the items are on the page').toBeGreaterThan(1);
  await scrollThrough(page, 120);
  await waitForQuiet(app.sw, await tabIdFor(app.sw, url), { quietMs: 1500, timeoutMs: 30000 }).catch(() => {});
  const paid: string[] = [...JSON.parse((await page.locator('#fc-truth').textContent())!).ads].sort();
  const touched = await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen].sort());
  const gone = await page.evaluate(
    (items) =>
      [...document.querySelectorAll(items)]
        .filter((e) => {
          const b = e.getBoundingClientRect();
          return b.width * b.height === 0 || getComputedStyle(e).visibility === 'hidden';
        })
        .map((e) => e.id)
        .sort(),
    ITEMS,
  );
  expect(touched, 'only paid items were ever touched').toEqual(paid);
  expect(gone, 'every paid item is gone whole, nothing else').toEqual(paid);
  await page.close();
});
