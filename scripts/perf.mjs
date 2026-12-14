// Main-thread cost of Winnow on heavy pages.
//
//   npm run perf                 # all pages
//   npm run perf -- --pages feed # one page
//   npm run perf -- --backend server --dist .build-base   # the model-server path / an older build
//   (the build measured: --dist, else $WINNOW_DIST, else dist/)
//
// Generated pages: a 1,000-card feed with sponsored cards (real cards, fixtures/perf/cards.json), a
// smaller feed of about 5,000 elements, a link farm with 3,000 "Sponsored" sections, a 20,000-row
// list, an article with 3,000 labelled sections, and a page that keeps changing (a ticker
// rewritten every 50 ms for the whole run, and a post appended every 400 ms for 12 s). Each page runs headless in
// Playwright's Chromium with the built extension, and is measured three ways on the same page:
//   baseline  manual mode, Winnow not run, scrolled through;
//   manual    "Hide ads" pressed after load, then scrolled through: time from the press to
//             the first hidden region;
//   auto      automatic mode, a fresh load, scrolled through: time from navigation start to
//             the first hidden region.
// Reported per run: long tasks (> 50 ms) count and longest, frame gaps > 50 ms, layout shift
// (CLS: the sum of layout-shift scores without recent input; hiding is meant to add none
// beyond the baseline), time until quiet, regions and model requests (built-in: none).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMockServer } from './mock-server.mjs';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../tests/harness.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] ?? 'true']] : a), []));
const DIST = args.dist ? path.resolve(args.dist) : process.env.WINNOW_DIST ? path.resolve(process.env.WINNOW_DIST) : path.join(root, 'dist');
const BACKEND = args.backend === 'server' ? 'server' : 'builtin';

const svg = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#cbd5d1"/></svg>`;
const shell = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>body{margin:0;font:15px sans-serif;background:#eee}main{max-width:700px;margin:0 auto;background:#fff;padding:12px}.post{border-bottom:1px solid #ddd;padding:10px 0}.hd{display:flex;gap:10px}</style></head><body>${body}</body></html>`;

// Round 7: the feed pages are made of two cards frozen from a real news page's recommendation feed
// (fixtures/perf/cards.json: one of the site's own stories, one sponsored tile; names and hosts
// changed), not invented posts. A real card has about twice the elements of the old invented
// post, so each page has half the posts and about the same number of elements as in round 6.
const CARDS = JSON.parse(fs.readFileSync(path.join(root, 'fixtures/perf/cards.json'), 'utf8'));
const TOPICS = ['Harbour plan approved after three years of talks', 'Ferry fares frozen for another year', 'Old timber yard to become a park', 'Library hours extended over winter', 'Rail line reopens after storm repairs', 'New cycle route opens along the quay'];
const card = (i) => i % 10 === 7
  ? CARDS.ad.replaceAll(CARDS.adTitle, `${CARDS.adTitle} (${i})`).replace(/(href="http:\/\/brand\d+\.test:)\{\{PORT\}\}(\/[^"?]*)[^"]*"/g, `$1${'{{PORT}}'}$2?i=${i}"`)
  : CARDS.org.replaceAll(CARDS.orgTitle, `${TOPICS[i % TOPICS.length]} (${i})`).replace(/href="\/[^"#]*"/g, `href="/story/${i}"`);
const cardsShell = (title, body) => shell(title, `<style>${CARDS.css}</style>${body}`).replaceAll('{{PORT}}', '80');

const PAGES = {
  feed: () => {
    let h = '<main><h1>Feed</h1><div id="feed">';
    for (let i = 0; i < 1000; i++) h += card(i);
    return cardsShell('Heavy feed', `${h}</div></main>`);
  },
  feed5k: () => {
    let h = '<main><h1>Feed</h1><div id="feed">';
    for (let i = 0; i < 200; i++) h += card(i);
    return cardsShell('Feed of 5,000 elements', `${h}</div></main>`);
  },
  mutating: () => {
    let h = '<main><h1>Live</h1><div id="ticker" style="height:24px;overflow:hidden"></div><div id="feed">';
    for (let i = 0; i < 60; i++) h += card(i);
    const more = [];
    for (let k = 1000; k < 1030; k++) more.push(card(k));
    h += `</div></main><script>
      let n = 0;
      setInterval(() => { document.getElementById('ticker').textContent = 'Live score ' + (n++) + ' – ' + new Date().toISOString(); }, 50);
      // Round 7: the feed grows by 30 cards (12 s) and then stops, so Winnow's work can be seen
      // to settle while the ticker keeps rewriting itself every 50 ms for the whole run.
      const more = ${JSON.stringify(more).replaceAll('</', '<\\/')};
      let k = 0;
      const grow = setInterval(() => {
        if (k >= more.length) return clearInterval(grow);
        const t = document.createElement('template');
        t.innerHTML = more[k++];
        document.getElementById('feed').prepend(t.content);
      }, 400);
    </script>`;
    return cardsShell('Constantly changing page', h);
  },
  linkfarm: () => {
    let h = '<main><h1>Directory</h1>';
    for (let i = 0; i < 3000; i++) h += `<section><div><span>Sponsored</span><div><a href="http://site${i}.example.net/x"><img src="/img/80x60.svg" width="80" height="60" alt="">Listing ${i}</a><p>Some descriptive text about listing ${i}.</p></div></div></section>`;
    return shell('Link farm', `${h}</main>`);
  },
  biglist: () => {
    let h = '<main><h1>Changelog</h1><ul>';
    for (let i = 0; i < 20000; i++) h += `<li><a href="/c/${i}">Change ${i}</a> fixed a thing in module ${i % 97}</li>`;
    return shell('Big list', `${h}</ul></main>`);
  },
  labelled: () => {
    let h = '<main><h1>Long article</h1>';
    for (let i = 0; i < 3000; i++) h += `<section><h2>Part ${i}</h2><p>Paragraph ${i} of a very long article, with ordinary words, a <a href="/p/${i}">link</a> and some more text to read.</p>${i % 50 === 25 ? `<div class="ad-slot"><small>Advertisement</small><iframe src="http://ads.adnet.example/frame" width="300" height="250"></iframe></div>` : ''}</section>`;
    return shell('Labelled sections', `${h}</main>`);
  },
};

const PERF_INIT = () => {
  window.__perf = { gaps: [], long: [], cls: 0, firstHide: 0 };
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (!e.hadRecentInput) window.__perf.cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {}
  // First region hidden, in ms since navigation start (performance.now()'s origin).
  new MutationObserver((_, mo) => {
    if (document.querySelector('[data-winnow="hide"],[data-winnow="hold"]')) {
      window.__perf.firstHide = performance.now();
      mo.disconnect();
    }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-winnow'] });
  const loop = (prev) =>
    requestAnimationFrame((t) => {
      if (prev && t - prev > 50) window.__perf.gaps.push(Math.round(t - prev));
      loop(t);
    });
  loop(0);
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__perf.long.push(Math.round(e.duration));
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
};

function startPageServer() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const img = /^\/img\/(\d+)x(\d+)(?:\/[^/]*)?\.svg$/.exec(u.pathname);
    if (img) {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=3600' });
      return res.end(svg(img[1], img[2]));
    }
    if (u.pathname === '/frame') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end('<body style="margin:0;background:#f4c7a1;font:20px sans-serif">An ad</body>');
    }
    const name = u.pathname.slice(1);
    if (PAGES[name]) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(PAGES[name]());
    }
    res.writeHead(404);
    res.end();
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

const summary = (p) => ({ longTasks: p.long.length, longestMs: Math.max(0, ...p.long), over100: p.long.filter((x) => x > 100).length, frameGapsOver50: p.gaps.length, worstGapMs: Math.max(0, ...p.gaps), cls: +p.cls.toFixed(4) });
const RESET = () => ((window.__perf.long.length = 0), (window.__perf.gaps.length = 0), (window.__perf.cls = 0));

async function scroll(page) {
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < h; y += 1400) {
    await page.evaluate((y) => scrollTo(0, y), y);
    await page.waitForTimeout(120);
  }
}

async function main() {
  const pageServer = await startPageServer();
  const port = pageServer.address().port;
  const mock = await startMockServer(0);
  const mockUrl = `http://127.0.0.1:${mock.server.address().port}/v1`;
  await fetch(mockUrl.replace('/v1', '/__config'), { method: 'POST', body: JSON.stringify({ reset: true, delayMs: 300 }) });
  const app = await launchWithExtension({ headless: true, mapAll: true, dist: DIST });
  await app.context.addInitScript(PERF_INIT);
  const names = args.pages ? args.pages.split(',') : Object.keys(PAGES);
  const rows = [];
  try {
    for (const name of names) {
      try {
      const url = `http://perf.example.org:${port}/${name}`;
      // Baseline: Winnow installed, manual mode, not run.
      await configure(app.sw, { mode: 'manual', debug: true, highlightOnly: false, labelLog: false, backend: { kind: BACKEND, hybrid: false, server: { baseUrl: mockUrl, model: 'mock-small', timeoutMs: 10000 } } }, '');
      let page = await app.context.newPage();
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForTimeout(800);
      await page.evaluate(RESET);
      await scroll(page);
      await page.waitForTimeout(800);
      const base = summary(await page.evaluate(() => window.__perf));
      await page.close();
      // Run: press "Hide ads", scroll the whole page, wait until quiet.
      page = await app.context.newPage();
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForTimeout(800);
      const tabId = await tabIdFor(app.sw, url);
      const elements = await page.evaluate(() => document.querySelectorAll('*').length);
      await page.evaluate(RESET);
      const before = (await (await fetch(mockUrl.replace('/v1', '/__requests'))).json()).length;
      let cdp = null;
      let prof = null;
      if (args.profile) {
        // JS CPU profile of the "Hide ads" run, every frame of the page (the content script runs
        // in an isolated world of the same thread).
        prof = await app.context.newCDPSession(page);
        await prof.send('Profiler.enable');
        await prof.send('Profiler.setSamplingInterval', { interval: 200 });
        await prof.send('Profiler.start');
      }
      if (args.trace) {
        cdp = await app.context.newCDPSession(page);
        await cdp.send('Tracing.start', { categories: process.env.WINNOW_TRACE_CATS ?? 'devtools.timeline,disabled-by-default-devtools.timeline.frame', transferMode: 'ReturnAsStream' });
      }
      // Time from "Hide ads" to the first region hidden, measured in the page.
      await page.evaluate(() => {
        window.__first = { t0: performance.now(), at: 0 };
        new MutationObserver((_, mo) => {
          if (document.querySelector('[data-winnow="hide"],[data-winnow="hold"]')) {
            window.__first.at = performance.now();
            mo.disconnect();
          }
        }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['data-winnow'] });
      });
      const t0 = Date.now();
      await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'run' }), tabId);
      await page.waitForTimeout(600);
      await scroll(page);
      const st = await waitForQuiet(app.sw, tabId, { quietMs: 1500, timeoutMs: 180000 });
      const quietMs = Date.now() - t0;
      const run = summary(await page.evaluate(() => window.__perf));
      const first = await page.evaluate(() => (window.__first.at ? Math.round(window.__first.at - window.__first.t0) : null));
      if (prof) {
        const { profile } = await prof.send('Profiler.stop');
        const self = new Map();
        const byId = new Map(profile.nodes.map((n) => [n.id, n]));
        const dt = profile.timeDeltas ?? [];
        profile.samples.forEach((id, i) => {
          const n = byId.get(id);
          const f = n.callFrame;
          const key = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`;
          self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0) / 1000);
        });
        const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25);
        console.log('          JS self time (ms), top 25:');
        for (const [k, v] of top) console.log(`            ${v.toFixed(0).padStart(6)}  ${k}`);
      }
      if (cdp) {
        const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
        await cdp.send('Tracing.end');
        const { stream } = await done;
        // Streamed to disk: a long page's trace is larger than one string can hold.
        const { mkdir, open } = await import('node:fs/promises');
        await mkdir(args.trace, { recursive: true });
        const fh = await open(path.join(args.trace, `${name}.json`), 'w');
        for (;;) {
          const chunk = await cdp.send('IO.read', { handle: stream });
          await fh.write(chunk.data);
          if (chunk.eof) break;
        }
        await fh.close();
      }
      const requests = (await (await fetch(mockUrl.replace('/v1', '/__requests'))).json()).length - before;
      await page.close();
      // Automatic mode: a fresh load; first hide counted from navigation start.
      await configure(app.sw, { mode: 'auto', debug: true, highlightOnly: false, labelLog: false, backend: { kind: BACKEND, hybrid: false, server: { baseUrl: mockUrl, model: 'mock-small', timeoutMs: 10000 } } }, '');
      page = await app.context.newPage();
      await page.goto(url, { waitUntil: 'load' });
      const autoTab = await tabIdFor(app.sw, url);
      await scroll(page);
      await waitForQuiet(app.sw, autoTab, { quietMs: 1500, timeoutMs: 180000 });
      const autoP = await page.evaluate(() => ({ ...window.__perf, loadEnd: performance.getEntriesByType('navigation')[0]?.loadEventEnd ?? null }));
      // From load: negative when the first hide came before the load event (the usual case).
      const auto = { ...summary(autoP), firstHideFromNavMs: autoP.firstHide ? Math.round(autoP.firstHide) : null, firstHideFromLoadMs: autoP.firstHide && autoP.loadEnd ? Math.round(autoP.firstHide - autoP.loadEnd) : null };
      await page.close();
      rows.push({ page: name, elements, regions: st.candidates, hidden: st.hidden, requests, quietMs, firstHideMs: first, limited: !!st.limited, baseline: base, run, auto });
      console.log(`${name.padEnd(9)} ${String(elements).padStart(6)} elements · ${st.candidates} regions · ${st.hidden} hidden · ${requests} model requests · quiet after ${(quietMs / 1000).toFixed(1)} s${st.limited ? ' · live budget reached' : ''}`);
      console.log(`          manual:   Hide ads → first hide ${first ?? '–'} ms · long tasks ${run.longTasks} (longest ${run.longestMs} ms, >100 ms: ${run.over100}) · frame gaps >50 ms: ${run.frameGapsOver50} (worst ${run.worstGapMs} ms) · CLS ${run.cls}`);
      console.log(`          auto:     navigation → first hide ${auto.firstHideFromNavMs ?? '–'} ms (load event → first hide ${auto.firstHideFromLoadMs ?? '–'} ms) · long tasks ${auto.longTasks} (longest ${auto.longestMs} ms) · frame gaps >50 ms: ${auto.frameGapsOver50} (worst ${auto.worstGapMs} ms) · CLS ${auto.cls}`);
      console.log(`          baseline: long tasks ${base.longTasks} (longest ${base.longestMs} ms) · frame gaps >50 ms: ${base.frameGapsOver50} (worst ${base.worstGapMs} ms) · CLS ${base.cls}`);

      } catch (e) {
        // One page failing (for example a page that never settles) must not lose the others.
        console.log(`${name.padEnd(9)} FAILED: ${String(e?.message ?? e).split('\n')[0]}`);
        rows.push({ page: name, error: String(e?.message ?? e).split('\n')[0] });
        for (const pg of app.context.pages()) await pg.close().catch(() => {});
      }
    }
  } finally {
    await app.close();
    pageServer.close();
    mock.server.close();
  }
  return rows;
}

main()
  .then(async (rows) => {
    const { writeFile, mkdir } = await import('node:fs/promises');
    await mkdir(path.join(root, 'eval-results'), { recursive: true });
    const file = path.join(root, 'eval-results', `perf-${BACKEND}-${path.basename(DIST)}.json`);
    await writeFile(file, JSON.stringify({ backend: BACKEND, dist: path.basename(DIST), at: new Date().toISOString(), rows }, null, 1));
    console.log(`wrote ${path.relative(root, file)}`);
  })
  .catch((e) => {
  console.error(e);
  process.exit(1);
});
