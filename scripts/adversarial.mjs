// Round 8: wrong hides and paid placements hidden on a folder of adversarial pages with a truth
// block (<script id="fc-truth">{"ads": [...]}</script>; every other element with an id iNN is
// content that must stay), for any build. Headless, one browser, shipped defaults (Automatic
// mode, built-in model; the reader too if the build has one).
//
//   node scripts/adversarial.mjs --dist .build-x [--dir fixtures/adversarial8] [--split train|heldout|all]
//   node --experimental-strip-types scripts/adversarial.mjs --dist .build-x --split train --rows out.jsonl
//
// --rows (train split only): also writes one reader row per labelled unit Winnow saw (the text
// readerInput() builds, y from the truth block: 1 inside a paid placement, 0 inside content),
// for training/reader/make_rows.mjs --extra. Units that straddle both are left out.
//
// --split reads <dir>/split.json. The held-out half is for the once-only check of a frozen
// build: never choose a threshold or change code after looking at it.
// Output: one line per page and a JSON summary on the last line.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configure, launchWithExtension, scrollThrough, tabIdFor, waitForQuiet } from '../tests/harness.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d);
const DIR = path.resolve(root, opt('dir', 'fixtures/adversarial8'));
const SPLIT = opt('split', 'train');
const DIST = opt('dist');
const ROWS = opt('rows');
if (ROWS && SPLIT !== 'train') throw new Error('--rows is for the train split only');
const { readerInput } = ROWS ? await import('../src/shared/readerInput.ts') : {};
const { readerCase } = ROWS ? await import('../src/shared/policy.ts') : {};
const rows = [];
if (!DIST) throw new Error('--dist <build> is required');

let pages = fs.readdirSync(path.join(DIR, 'pages')).filter((f) => f.endsWith('.html')).sort();
if (SPLIT !== 'all') {
  const s = JSON.parse(fs.readFileSync(path.join(DIR, 'split.json'), 'utf8'));
  const want = new Set(s[SPLIT] ?? []);
  if (!want.size) throw new Error(`no pages in split ${SPLIT}`);
  pages = pages.filter((f) => want.has(f) || want.has(f.replace('.html', '')));
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const svg = (w, h, t) => {
  const hue = [...t].reduce((a, c) => a + c.charCodeAt(0) * 7, 0) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="hsl(${hue} 32% 72%)"/><text x="50%" y="55%" font-family="sans-serif" font-size="${Math.max(9, Math.min(w, h) / 8)}" fill="#111" fill-opacity=".6" text-anchor="middle">${esc(t)}</text></svg>`;
};
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/img') {
    res.writeHead(200, { 'content-type': 'image/svg+xml' });
    return res.end(svg(+(u.searchParams.get('w') || 300), +(u.searchParams.get('h') || 200), u.searchParams.get('t') || ''));
  }
  const f = path.join(DIR, 'pages', path.basename(u.pathname));
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const app = await launchWithExtension({ headless: true, mapAll: true, dist: path.resolve(root, DIST) });
await configure(app.sw, ROWS ? { debug: true } : {});
const sum = { split: SPLIT, pages: 0, ads: 0, adsHidden: 0, wrong: 0, wrongItems: [] };
try {
  for (const f of pages) {
    const url = `http://adv8.test:${port}/${f}`;
    const page = await app.context.newPage();
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(800);
    await scrollThrough(page, 120);
    const tabId = await tabIdFor(app.sw, url);
    await waitForQuiet(app.sw, tabId, { quietMs: 1200, timeoutMs: 30000 }).catch(() => {});
    const r = await page.evaluate(() => {
      const ads = new Set(JSON.parse(document.getElementById('fc-truth').textContent).ads);
      const items = [...document.querySelectorAll('[id]')].filter((e) => /^i\d\d+$/.test(e.id));
      const hidden = [...document.querySelectorAll('[data-winnow="hide"],[data-winnow="hold"]')];
      const wrong = [];
      let adsHidden = 0;
      for (const it of items) {
        const whole = hidden.some((h) => h === it || h.contains(it));
        const inner = hidden.filter((x) => it.contains(x) && x !== it);
        const t = (it.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
        if (ads.has(it.id)) { if (whole || inner.length) adsHidden++; }
        else if (whole) wrong.push(`${it.id} whole: ${t}`);
        else for (const x of inner) wrong.push(`${it.id} part (${x.tagName.toLowerCase()}): ${t}`);
      }
      for (const h of hidden) if (!items.some((it) => it === h || it.contains(h) || h.contains(it))) wrong.push(`outside items: ${(h.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)}`);
      return { ads: ads.size, adsHidden, wrong };
    });
    if (ROWS) {
      const dump = (await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }).catch(() => null), tabId)) ?? [];
      const items = await page.evaluate(() => {
        const ads = new Set(JSON.parse(document.getElementById('fc-truth').textContent).ads);
        return [...document.querySelectorAll('[id]')].filter((e) => /^i\d\d+$/.test(e.id)).map((e) => { const r = e.getBoundingClientRect(); return { ad: ads.has(e.id), x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; });
      });
      const meta = await page.evaluate(() => ({ lang: document.documentElement.lang || '', title: document.title }));
      const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
      dump.forEach((r, i) => {
        if (!r.desc?.facts?.gateLabel || !r.rect) return;
        const area = Math.max(1, r.rect.w * r.rect.h);
        const ad = items.filter((it) => it.ad).some((it) => inter(r.rect, it) / area >= 0.5);
        const no = items.filter((it) => !it.ad).some((it) => inter(r.rect, it) / area >= 0.5);
        if (ad === no) return;
        const focus = readerCase(r.desc);
        rows.push({ cid: `adv8|${f}-${i}`, set: 'adv8-train', key: `${f}-${i}`, split: 'seen', text: readerInput(r.desc, meta), ...(focus ? { focus } : {}), y: ad ? 1 : 0, adversarial: true });
      });
    }
    sum.pages++;
    sum.ads += r.ads;
    sum.adsHidden += r.adsHidden;
    sum.wrong += r.wrong.length;
    for (const w of r.wrong) sum.wrongItems.push(`${f}: ${w}`);
    console.log(`${f}: ${r.adsHidden}/${r.ads} paid hidden, ${r.wrong.length} wrong${r.wrong.length ? ` (${r.wrong.join(' | ')})` : ''}`);
    await page.close();
  }
} finally {
  await app.close();
  server.close();
}
if (ROWS) { fs.writeFileSync(ROWS, rows.map((r) => JSON.stringify(r)).join('\n') + '\n'); sum.rows = rows.length; }
console.log(JSON.stringify(sum));
