// Round 9: search-results pages highlight the query word inside every headline, so "Sponsored"
// stands in an element of its own without marking anything as paid. Found by the ad-free gate
// on a build with the reader model, which read such words as disclosures. Nothing on these pages
// (fixtures/searchmarks, our own) is an advert: no element may ever be hidden, not even briefly.
import { test, expect, type Worker, type BrowserContext } from '@playwright/test';
import http from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { configure, launchWithExtension, scrollThrough, tabIdFor, waitForQuiet } from '../harness.mjs';

const DIR = new URL('../../fixtures/searchmarks/pages/', import.meta.url);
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

for (const name of PAGES) test(`search results with the query word highlighted: ${name}, nothing is ever hidden`, async () => {
  test.setTimeout(90_000);
  const url = `http://search.test:${port}/${name}.html`;
  const page = await app.context.newPage();
  await page.addInitScript(() => {
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
    new MutationObserver((ms) => {
      for (const m of ms) {
        const e = m.target as Element;
        const v = e.getAttribute('data-winnow');
        if (v === 'hide' || v === 'hold') seen.push(`${e.id || e.tagName}: ${(e.textContent ?? '').trim().slice(0, 60)}`);
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-winnow'] });
  });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  expect(await page.locator('[id^="i"]').count(), 'the results are on the page').toBeGreaterThan(5);
  await scrollThrough(page, 120);
  await waitForQuiet(app.sw, await tabIdFor(app.sw, url), { quietMs: 1200, timeoutMs: 30000 }).catch(() => {});
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
  expect(await page.locator('[data-winnow="hide"],[data-winnow="hold"]').count()).toBe(0);
  await page.close();
});
