// Round 10: a hidden advert whose insides keep changing stays hidden. Read while hidden, its words
// looked new each time (no capitals from its style, no spaces between blocks), so a busy widget was
// released, drawn and hidden again for as long as the page was open. What really is new content
// must still be looked at afresh. Our own page, with invented names.
import { test, expect, type Worker, type BrowserContext, type Page } from '@playwright/test';
import http from 'node:http';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
let port = 0;
const para = (n: number) => Array.from({ length: n }, () => '<p>The harbour board met on Tuesday to settle the repair of the north wall, and the ferry will run again from the second week of the month.</p>').join('');
const card = (id: string, title: string, seller: string, style = '') => `<div id="${id}" class="card" style="${style}"><a href="http://${id}.slotquay.test/c?x=1" target="_blank"><img src="/img" width="300" height="160" alt=""><div class="by"><span>${seller}</span><span> | </span><span>Sponsored</span></div><div class="t">${title}</div></a><i class="tick"></i></div>`;
const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Quay Courier</title>
<style>body{margin:20px;font:16px Georgia;width:760px}.card{width:640px;margin:14px 0;border:1px solid #ccc}.by{text-transform:uppercase;font-size:12px}.card a{color:#111;text-decoration:none}</style>
<h1>North wall to be repaired</h1>${para(2)}
<div id="feed">${card('c1', 'Plumbers hate this one trick for a blocked sink', 'Home Tips Weekly')}${card('c2', 'The slippers doctors recommend for tired feet', 'Cosy Step', 'display:block !important')}${card('c3', 'New glasses focus where you look', 'Lens Report')}${card('c4', 'Why men over 60 are buying this hat', 'Hat Desk')}</div>${para(3)}
<script>
  setInterval(() => { for (const t of document.querySelectorAll('.tick')) t.replaceChildren(document.createElement('b')); }, 300);
  window.turn = () => { document.querySelector('#c3').innerHTML = '<h3>Ferry captain thanked for the rescue</h3><p>The crew brought nine people ashore on Sunday night, the harbour board said, and all of them are well.</p><a href="/news/rescue">Read the story</a><i class="tick"></i>'; };
  window.next = () => { document.querySelector('#c4 .t').textContent = 'Three chairs that save your back'; };
</script></html>`;
// A feed that takes a row's cards out while the row is not laid out, and puts them back when it is.
const LAZY = PAGE.replace('setInterval(() => {', `const rows = [...document.querySelectorAll('.card')].map((c) => ({ c, html: c.innerHTML }));
  setInterval(() => { for (const r of rows) { const on = r.c.offsetParent !== null; if (!on && r.c.childElementCount) r.c.replaceChildren(); else if (on && !r.c.childElementCount) r.c.innerHTML = r.html; } }, 200);
  window.late = () => { const r = rows[2]; r.html = '<h3>Ferry captain thanked for the rescue</h3><p>The crew brought nine people ashore on Sunday night, the harbour board said, and all of them are well.</p><a href="/news/rescue">Read the story</a>'; r.c.innerHTML = r.html; };
  setInterval(() => {`);
const server = http.createServer((req, res) => {
  if (req.url!.startsWith('/img')) return void (res.writeHead(200, { 'content-type': 'image/svg+xml' }), res.end('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="160"><rect width="100%" height="100%" fill="#9ab"/></svg>'));
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(req.url!.startsWith('/lazy') ? LAZY : PAGE);
});
test.beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, dist: process.env.WINNOW_DIST, mapAll: true });
  await configure(app.sw, { schema: 2, mode: 'auto', alwaysRun: [], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => {
  await app?.close();
  server.close();
});

async function framesDrawn(p: Page, rotate = false) {
  return p.evaluate(
    (rotate) =>
      new Promise<{ frames: number; drawn: number }>((done) => {
        const end = performance.now() + (rotate ? 2500 : 5000);
        if (rotate) (window as unknown as { next(): void }).next();
        const n = { frames: 0, drawn: 0 };
        const tick = () => {
          n.frames++;
          if ([...document.querySelectorAll('.card')].some((c) => c.getBoundingClientRect().height > 0)) n.drawn++;
          if (performance.now() < end) requestAnimationFrame(tick);
          else done(n);
        };
        requestAnimationFrame(tick);
      }),
    rotate,
  );
}

test('a hidden advert whose insides keep changing is never drawn again; new content is looked at afresh', async () => {
  const p = await app.context.newPage();
  await p.setViewportSize({ width: 1200, height: 900 });
  await p.goto(`http://courier.quay.test:${port}/feed.html`);
  const shown = () => p.evaluate(() => ['c1', 'c2', 'c3', 'c4'].filter((i) => document.getElementById(i)!.getBoundingClientRect().height > 0));
  await expect.poll(shown, { timeout: 10000 }).toEqual([]);
  await p.waitForTimeout(1000);
  const drawn = await framesDrawn(p);
  expect(drawn.frames).toBeGreaterThan(50);
  expect(drawn.drawn).toBe(0);
  // A fresh decision on the replacement must not reopen the collapsed
  // space, even for one frame while waiting for the final verdict.
  const rotated = await framesDrawn(p, true);
  expect(rotated.frames).toBeGreaterThan(0);
  expect(rotated.drawn).toBe(0);
  expect(await shown()).toEqual([]);
  await p.close();
});

test('a hidden box the page refills with a story of its own comes back', async () => {
  const p = await app.context.newPage();
  await p.setViewportSize({ width: 1200, height: 900 });
  await p.goto(`http://courier.quay.test:${port}/feed.html`);
  const h = (id: string) => p.evaluate((i) => document.getElementById(i)!.getBoundingClientRect().height, id);
  await expect.poll(() => h('c3'), { timeout: 10000 }).toBe(0);
  await p.waitForTimeout(1500);
  await p.evaluate(() => (window as unknown as { turn(): void }).turn());
  await expect.poll(() => h('c3'), { timeout: 6000 }).toBeGreaterThan(40);
  await p.waitForTimeout(1500);
  expect(await h('c3')).toBeGreaterThan(40);
  for (const id of ['c1', 'c2', 'c4']) expect(await h(id)).toBe(0);
  await p.close();
});

test('a row the page empties while it is hidden stays hidden; a story put in it comes back', async () => {
  const p = await app.context.newPage();
  await p.setViewportSize({ width: 1200, height: 900 });
  await p.goto(`http://courier.quay.test:${port}/lazy.html`);
  const h = (id: string) => p.evaluate((i) => document.getElementById(i)!.getBoundingClientRect().height, id);
  await expect.poll(() => h('c3'), { timeout: 10000 }).toBe(0);
  await p.waitForTimeout(2000);
  const drawn = await framesDrawn(p);
  expect(drawn.frames).toBeGreaterThan(50);
  expect(drawn.drawn).toBe(0);
  await p.evaluate(() => (window as unknown as { late(): void }).late());
  await expect.poll(() => h('c3'), { timeout: 6000 }).toBeGreaterThan(40);
  await p.waitForTimeout(1500);
  expect(await h('c3')).toBeGreaterThan(40);
  await p.close();
});

for (const count of [2, 4]) {
  test(`simultaneous feed of ${count} keeps space only for text on screen before the batch`, async () => {
    const page = await app.context.newPage();
    try {
      await page.setViewportSize({ width: 1200, height: 900 });
      const url = `http://courier.quay.test:${port}/start`;
      const feed = PAGE.slice(PAGE.indexOf('<div id="c1"'), PAGE.indexOf('</div><p>The harbour', PAGE.indexOf('id="feed"')));
      const body = PAGE.replace(feed, '').replace('<script>', para(15) + '<script>');
      await page.route(url, route => route.fulfill({ contentType: 'text/html', body }));
      await page.goto(url);
      await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length);
      const top = await page.evaluate(({ feed, count }) => {
        const el = document.getElementById('feed')!;
        const template = document.createElement('template');
        template.innerHTML = feed;
        el.replaceChildren(...Array.from(template.content.children).slice(0, count));
        return el.nextElementSibling!.getBoundingClientRect().top;
      }, { feed, count });
      expect(top < 900).toBe(count === 2);
      const cards = page.locator('.card');
      await expect(cards).toHaveCount(count);
      await expect.poll(() => cards.evaluateAll(nodes => nodes.filter(node =>
        node.checkVisibility({ visibilityProperty: true })).length)).toBe(0);
      const after = await page.locator('#feed + p').evaluate(el => el.getBoundingClientRect().top);
      if (count === 2) expect(after).toBe(top);
      else expect(after).toBeLessThan(250);
    } finally { await page.close(); }
  });
}
