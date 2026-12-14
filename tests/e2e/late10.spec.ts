// Round 10: a hide must not outlive the evidence for it. Content of the site that joins a labelled
// box after an early hide shows the box again. Pages are our own, with invented names.
import { test, expect, type Worker, type BrowserContext } from '@playwright/test';
import http from 'node:http';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
let port = 0;
const stories = (n: number) => Array.from({ length: n }, (_, i) => `<article style="width:600px;margin:12px 0"><h3><a href="/news/story-${i}">Council story number ${i} about the harbour wall</a></h3><p>The council met on Tuesday and voted on the plan for the harbour wall after a long debate about cost and route, and residents asked many questions.</p></article>`).join('');
const ad = '<span style="font:11px Arial;color:#777;display:block">Advertisement</span><a href="http://shop.brandquay.test/l?utm_source=x"><img src="/i" width="600" height="200"></a>';
const head = '<!doctype html><meta charset="utf-8"><title>Quay Courier</title><body style="margin:20px;font:16px Georgia"><h1>Harbour wall approved</h1><p>The council approved the plan on Tuesday after a debate.</p>';
const tail = `<div>${stories(2)}</div></body>`;
const pages: Record<string, { first: string; later?: string }> = {
  '/streamed.html': { first: `${head}<div id="box" style="width:620px">${ad}`, later: `${stories(4)}</div>${tail}` },
  '/joined.html': { first: `${head}<div id="box" style="width:620px">${ad}</div>${stories(3)}<script>setTimeout(()=>document.getElementById('box').insertAdjacentHTML('beforeend',${JSON.stringify(stories(5))}),2500)</script></body>` },
  '/advert.html': { first: `${head}<div id="box" style="width:620px">${ad}`, later: `</div>${tail}` },
};
const server = http.createServer((req, res) => {
  const p = req.url!.split('?')[0]!;
  if (p === '/i') return void (res.writeHead(200, { 'content-type': 'image/svg+xml' }), res.end('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="100%" height="100%" fill="#9ab"/></svg>'));
  const page = pages[p];
  res.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
  if (!page?.later) return void res.end(page?.first ?? 'not found');
  res.write(page.first);
  setTimeout(() => res.end(page.later), 900);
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
for (const [file, shown, what] of [
  ['streamed.html', true, 'the rest of the box arrives 0.9 s later with the site’s stories: it is shown'],
  ['joined.html', true, 'stories are added to a hidden advert’s box: it is shown again'],
  ['advert.html', false, 'the rest of the page arrives 0.9 s later and the box held only the advert: it goes'],
] as const)
  test(`late content: ${what}`, async () => {
    const page = await app.context.newPage();
    await page.goto(`http://www.courier.test:${port}/${file}`, { waitUntil: 'load' });
    await page.waitForTimeout(5000);
    if (shown) await expect(page.locator('#box article').first()).toBeVisible();
    else await expect(page.locator('#box')).toBeHidden();
    await page.close();
  });
