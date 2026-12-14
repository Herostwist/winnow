// Reviewer-3's long static feed (fixtures/thirdparty3/pages/longfeed.html): n posts, all in the
// DOM, about one in twelve sponsored. Scrolls the whole page and counts sponsored posts seen
// unhidden in the viewport, plus the content script's heap before and after. Headless only.
//   WINNOW_DIST=<build> node scripts/longscroll.mjs [n=5000]
import { startServer } from '../fixtures/thirdparty3/server.mjs';
import { launchWithExtension, tabIdFor } from '../tests/harness.mjs';

const { server, port } = await startServer(0);
const ext = await launchWithExtension({ headless: true });
const n = +(process.argv[2] || 5000);
const url = `http://longread.test:${port}/any/longfeed.html?n=${n}`;
const page = await ext.context.newPage();
const cdp = await page.context().newCDPSession(page);
await cdp.send('HeapProfiler.enable');
const heap = async () => {
  await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  return usedSize;
};
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(2000);
const heap0 = await heap();
const H = await page.evaluate(() => document.documentElement.scrollHeight);
let sightings = 0;
let steps = 0;
const firstMiss = [];
for (let y = 0; y < H; y += 800) {
  await page.evaluate((y) => scrollTo(0, y), y);
  await page.waitForTimeout(150);
  steps++;
  const r = await page.evaluate(() => {
    let vis = 0;
    const names = [];
    for (const e of document.querySelectorAll('[gt="ad"]')) {
      if (/hide|hold/.test(e.getAttribute('data-winnow') || '')) continue;
      const b = e.getBoundingClientRect();
      if (b.bottom > 0 && b.top < innerHeight && b.height > 0) {
        vis++;
        names.push(e.querySelector('a')?.textContent.slice(0, 12));
      }
    }
    return { vis, names };
  });
  sightings += r.vis;
  if (r.vis && firstMiss.length < 5) firstMiss.push(`y=${y}: ${r.names.join(',')}`);
}
const heap1 = await heap();
const tot = await page.evaluate(() => ({
  ads: document.querySelectorAll('[gt="ad"]').length,
  hidden: document.querySelectorAll('[gt="ad"][data-winnow="hide"],[gt="ad"][data-winnow="hold"]').length,
  wrong: document.querySelectorAll('[gt="keep"][data-winnow="hide"],[gt="keep"][data-winnow="hold"]').length,
}));
const tabId = await tabIdFor(ext.sw, url);
const st = await ext.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }).catch(() => null), tabId);
console.log(`n=${n} height ${H}, steps ${steps}: ads ${tot.ads}, hidden at end ${tot.hidden}, wrong ${tot.wrong}; unhidden ad sightings while scrolling ${sightings}`);
console.log('first misses:', firstMiss.join(' | ') || 'none');
console.log(`page heap (all worlds) after load ${(heap0 / 1e6).toFixed(1)} MB → after scroll ${(heap1 / 1e6).toFixed(1)} MB (${((heap1 - heap0) / 1e6).toFixed(1)} MB)`);
console.log('state:', JSON.stringify(st).slice(0, 300));
await ext.close();
server.close();
