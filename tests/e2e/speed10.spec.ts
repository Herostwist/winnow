// Round 10: what the reader sees while a page loads (reviewer F3, G4) and what it costs (F10).
// Pages are our own, with invented names.
import { test, expect, type Worker, type BrowserContext } from '@playwright/test';
import http from 'node:http';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
let port = 0;
const svg = (w: number, h: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#9ab"/></svg>`;
const article = Array.from({ length: 12 }, (_, i) => `<p>Paragraph ${i}. The council approved the plan on Tuesday after a long debate about the route and the cost of the works.</p>`).join('');
const pages: Record<string, () => string> = {
  // A labelled advert near the top of a page that arrives in one piece.
  '/whole.html': () => `<!doctype html><meta charset="utf-8"><title>Quay Courier</title><body style="margin:20px;font:16px Georgia"><h1>Harbour wall approved</h1><p elementtiming="text">The council approved the plan on Tuesday.</p>
<div id="ad" style="border:1px solid #ddd;padding:8px;width:620px"><span elementtiming="ad" style="font:11px Arial;color:#777;display:block">Advertisement</span><a href="http://shop.brandquay.test/landing?utm_source=display"><img elementtiming="ad-img" src="/img?w=600&h=200" width="600" height="200" alt=""></a></div>${article}</body>`,
  '/teaser.html': () => pages['/frames.html']().replace('/creative"', '/teaser"'),
  '/teaser': () => pages['/creative']().replace('</body>', pages['/slow']().slice(pages['/slow']().indexOf('<script>'))),
  '/frames.html': () => `<!doctype html><meta charset="utf-8"><title>Quay Courier</title><body style="margin:20px;font:16px Georgia"><h1>Harbour wall approved</h1><iframe id="ad" src="http://ads.adquay.test:${port}/creative" width="970" height="250" style="border:0;display:block"></iframe>${article}<iframe id="slow" src="http://tours.bookquay.test:${port}/slow" width="970" height="250" style="border:0;display:block"></iframe></body>`,
  '/creative': () => `<!doctype html><body style="margin:0"><a href="http://shop.brandquay.test/landing?click_id=9" target="_blank" style="position:absolute;inset:0;display:block;background:linear-gradient(135deg,#2d5bd7,#111);color:#fff;padding:10px"><b>Holiday sale: winter breaks from £99. Book now</b></a><a href="http://www.whyquay.test/why" style="position:absolute;top:0;right:0;width:15px;height:15px;background:#fff;font:10px sans-serif" title="Why this ad?">i</a></body>`,
  // A booking widget that shows a covering teaser first and its form 900 ms later: at first it
  // has the shape of a creative.
  '/slow': () => `<!doctype html><body style="margin:0"><a href="http://www.bookquay.test/tours?click_id=9" target="_blank" style="position:absolute;inset:0;display:block;background:linear-gradient(135deg,#2d5bd7,#111);color:#fff;padding:10px"><b>Harbour tours. Book now</b></a><a href="http://www.whyquay.test/why" style="position:absolute;top:0;right:0;width:15px;height:15px;background:#fff;font:10px sans-serif">i</a><script>setTimeout(()=>{document.body.innerHTML='<form><b>Book a harbour tour</b><br><select><option>2 people</option></select> <input type="date"> <input type="email" placeholder="Email"><button>Find a time</button></form>'},900)</script></body>`,
};
const server = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x');
  if (u.pathname === '/img') {
    res.writeHead(200, { 'content-type': 'image/svg+xml' });
    return res.end(svg(Number(u.searchParams.get('w')), Number(u.searchParams.get('h'))));
  }
  const p = pages[u.pathname];
  res.writeHead(p ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
  res.end(p ? p() : 'not found');
});
type Seen = { painted: string[]; marks: { id: string; v: string | null; t: number }[] };
const watch = () => {
  if (window !== window.top) return;
  const w = ((window as unknown as { seen: Seen }).seen = { painted: [], marks: [] });
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) w.painted.push((e as unknown as { identifier: string }).identifier);
  }).observe({ type: 'element', buffered: true });
  new MutationObserver((ms) => {
    for (const m of ms) w.marks.push({ id: (m.target as Element).id, v: (m.target as Element).getAttribute('data-winnow'), t: Math.round(performance.now()) });
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-winnow'] });
};
const registered = () => app.sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((s) => ({ matches: s.matches, excludeMatches: s.excludeMatches ?? [] })));

test.beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, mapAll: true });
});
test.afterAll(async () => {
  await app?.close();
  server.close();
});

test('F3: on a page that arrives in one piece a labelled advert is never drawn', async () => {
  await configure(app.sw, {});
  await expect.poll(async () => (await registered()).length).toBe(1);
  for (let i = 0; i < 6; i++) {
    const page = await app.context.newPage();
    await page.addInitScript(watch);
    await page.goto(`http://courier${i}.test:${port}/whole.html`, { waitUntil: 'load' });
    await page.waitForTimeout(700);
    const seen = await page.evaluate(() => (window as unknown as { seen: Seen }).seen);
    expect(seen.painted, 'the article was drawn').toContain('text');
    expect(seen.painted.filter((x) => x.startsWith('ad')), `load ${i + 1}: the advert was drawn`).toEqual([]);
    await expect(page.locator('#ad')).toBeHidden();
    await page.close();
  }
});

test('the early start follows the mode and the site lists, and leaves out sites with a "Not an ad" rule', async () => {
  await configure(app.sw, { mode: 'manual' });
  await expect.poll(registered).toEqual([]);
  await configure(app.sw, { mode: 'manual', alwaysRun: ['always.test'] });
  await expect.poll(async () => (await registered())[0]?.matches).toEqual(['*://*.always.test/*']);
  await configure(app.sw, { mode: 'auto', neverRun: ['never.test'] });
  await expect.poll(async () => (await registered())[0]?.excludeMatches).toEqual(['*://*.never.test/*']);
  const page = await app.context.newPage();
  await page.addInitScript(watch);
  await page.goto(`http://www.never.test:${port}/whole.html`, { waitUntil: 'load' });
  await page.waitForTimeout(700);
  expect((await page.evaluate(() => (window as unknown as { seen: Seen }).seen)).marks).toEqual([]);
  await page.close();
  await app.sw.evaluate(async () => {
    await chrome.storage.local.set({ userRules: [{ id: 'k1', site: 'kept.test', action: 'keep', sig: 's', shape: 'x', text: 't', created: Date.now(), expires: Date.now() + 1e9 }] });
  });
  await expect.poll(async () => (await registered())[0]?.excludeMatches).toEqual(['*://*.kept.test/*', '*://*.never.test/*']);
  await app.sw.evaluate(() => chrome.storage.local.remove('userRules'));
  await configure(app.sw, {});
});

test('G4: an unlabelled frame disappears promptly, leaves the article still and closes offscreen; a slow widget stays', async () => {
  await configure(app.sw, {});
  const page = await app.context.newPage();
  // Leave enough scroll range to move the first frame entirely out of view.
  await page.setViewportSize({width: 1100, height: 550});
  await page.addInitScript(watch);
  // Establish a painted reading position before the merchant can reply.
  // Otherwise a pre-paint collapse can finish before the first measurement.
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let intercepted = false;
  await page.route('**/creative', async route => {
    intercepted = true;
    await pending;
    await route.continue();
  });
  const line = page.locator('p').first();
  let top: number;
  try {
    await page.goto(`http://courierf.test:${port}/frames.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint', 'paint').length > 0);
    top = await line.evaluate(p => p.getBoundingClientRect().top);
    await expect.poll(() => intercepted).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { seen: Seen }).seen.marks.filter(m => m.id === 'ad'))).toEqual([]);
  } finally { release(); }
  expect(top).toBeGreaterThan(250);
  await page.waitForLoadState('load');
  await expect(page.locator('#ad')).toBeHidden({ timeout: 8000 });
  await page.waitForTimeout(4500);
  const seen = await page.evaluate(() => (window as unknown as { seen: Seen }).seen);
  const load = await page.evaluate(() => performance.timing.loadEventEnd - performance.timing.navigationStart);
  expect(seen.marks.find((m) => m.id === 'ad')!.t - load, 'ms after the page has loaded').toBeLessThan(1000);
  await expect(page.locator('#ad')).toHaveAttribute('data-winnow', 'hold');
  expect(await line.evaluate(p => p.getBoundingClientRect().top)).toBeCloseTo(top, 0);
  await page.mouse.wheel(0, 440);
  await expect(page.locator('#ad')).toHaveAttribute('data-winnow', 'hide');
  expect(await page.locator('#ad').evaluate(el => el.getBoundingClientRect().height)).toBe(0);
  expect(seen.marks.filter((m) => m.id === 'slow' && (m.v === 'hide' || m.v === 'hold')), 'the widget was never taken out of the page').toEqual([]);
  expect(await page.locator('#slow').getAttribute('data-winnow')).toBeNull();
  await page.close();
});

test('F10: a small child frame gets the small script only', async () => {
  const m = await app.sw.evaluate(() => chrome.runtime.getManifest().content_scripts);
  const all = m!.filter((s) => s.all_frames);
  expect(all.map((s) => s.js)).toEqual([['frames.js']]);
});


// The third-party teaser and the completed merchant frame start with the
// same full-size link and Why this ad icon. A live script can still add a form.
test('a disclosure icon never accelerates a scripted booking teaser', async () => {
  await configure(app.sw, {});
  const page = await app.context.newPage();
  try {
    await page.addInitScript(watch);
    await page.goto(`http://courierf.test:${port}/teaser.html`, { waitUntil: 'load' });
    await expect(page.frameLocator('#ad').getByRole('button', { name: 'Find a time' })).toBeVisible();
    await page.waitForTimeout(3000);
    const marks = await page.evaluate(() => (window as unknown as { seen: Seen }).seen.marks);
    expect(marks.filter(m => m.v === 'hold' || m.v === 'hide')).toEqual([]);
    await expect(page.frameLocator('#ad').getByRole('button', { name: 'Find a time' })).toBeVisible();
  } finally { await page.close(); }
});

for (const routed of [false, true]) test('a painted paragraph below an in-story picture stays put when the sponsor link arrives' +
  (routed ? ' after an in-page navigation' : ''), async () => {
  await configure(app.sw, {});
  await expect.poll(async () => (await registered()).length).toBe(1);
  pages['/reading.html'] = () => `<!doctype html><body style="font:17px/1.5 Georgia;margin:auto;width:660px">
    <main><h1>Coastal path restored</h1>
      <p>A restoration project funded by residents opens six miles of the coastal path between two harbour towns.</p>
      <div><section id="unit" style="height:220px"></section></div>
      <p id="reading">Visitors can now cross the bay without walking alongside the main road.</p>
      ${article.repeat(3)}
    </main>`;
  const p = await app.context.newPage();
  try {
    await p.setViewportSize({width:1260,height:900});
    if (routed) {
      pages['/start.html'] = () => '<!doctype html><button onclick="history.pushState({},\'\',\'/reading.html\');document.body.innerHTML=' +
        'document.querySelector(\'template\').innerHTML">Read article</button><template>' + pages['/reading.html']!() + '</template>';
      await p.goto(`http://article.test:${port}/start.html`);
      await p.getByRole('button', { name: 'Read article' }).click();
      await expect(p.locator('#reading')).toBeVisible();
      await p.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    } else await p.goto(`http://article.test:${port}/reading.html`);
    await p.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length);
    const y = () => p.locator('#reading').evaluate(e => e.getBoundingClientRect().top);
    const before=await y();
    expect(before).toBeGreaterThan(250);
    await p.locator('#unit').evaluate(el => {
      el.innerHTML = '<small style="display:block;height:20px">Advertisement</small>' +
        '<a href="http://merchant.test/offer"><img width="600" height="200" src="/img?w=600&h=200"></a>';
    });
    await expect(p.locator('#unit img')).toBeHidden();
    await p.waitForTimeout(900);
    expect(await y()).toBeCloseTo(before,0);
    await p.mouse.wheel(0,780);
    await expect.poll(() => p.locator('#unit').evaluate(el=>el.getBoundingClientRect().height)).toBe(0);
  } finally {await p.close()}
});

test('an unlabelled frame still awaiting its publisher feed stays visible throughout', async () => {
  await configure(app.sw, {});
  const page = await app.context.newPage();
  await page.setViewportSize({width: 1100, height: 550});
  await page.addInitScript(watch);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/creative', async route => {
    await pending;
    await route.fulfill({contentType: 'text/html', body:
      '<a href="http://courierf.test/news">Today at the harbour</a><a href="http://courierf.test/tides">Tide times</a>'});
  });
  try {
    await page.goto(`http://courierf.test:${port}/frames.html`, {waitUntil: 'domcontentloaded'});
    await page.waitForTimeout(1800);
    release();
    await expect(page.frameLocator('#ad').getByText('Tide times')).toBeVisible();
    await page.waitForTimeout(1300);
    const seen = await page.evaluate(() => (window as unknown as { seen: Seen }).seen);
    expect(seen.marks.filter(m => m.id === 'ad' && m.v)).toEqual([]);
  } finally {
    release();
    await page.close();
  }
});
