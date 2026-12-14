// Training crawl: visit real sites in Playwright's own Chromium WITH the built extension loaded,
// and record every region the extension would consider, using the extension's own discovery,
// descriptor and policy code (the debug-only `probe` message in src/content/index.ts).
//
//   WINNOW_DIST=.build-crawl node scripts/build.mjs        # a build the crawl can keep using
//   WINNOW_DIST=.build-crawl node training/collect/crawl.mjs [workers=6] [filter]
//
// Writes training/data/raw/<site>/p<k>.json and crops/p<k>_<i>.jpg (gitignored: third-party
// content). Never uses the owner's browsers or profiles: each worker gets a throwaway profile.
// No ad blocker and no filter list is involved anywhere.
import { brandOf, FINAL_BRANDS } from '../label/brands.mjs';
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const OUT = path.join(here, '..', 'data', 'raw');
const DIST = path.resolve(process.env.WINNOW_DIST || path.join(ROOT, 'dist'));
const WORKERS = Number(process.argv[2] || 6);
const FILTER = process.argv[3] || '';
const PAGES = Number(process.env.PAGES || 3); // home + up to 2 articles
const F_CROPS = 40; // crops of regions the F-rules settle, per page (all others are cropped)

const sites = fs
  .readFileSync(path.join(here, 'sites.tsv'), 'utf8')
  .split('\n')
  .filter((l) => l.trim() && !l.startsWith('#'))
  .map((l) => {
    const [url, lang, cat] = l.split('\t');
    return { url, lang, cat };
  })
  .filter((s) => s.url.includes(FILTER))
  // Brands on the untouched final labelled list are never crawled for training.
  .filter((s) => !FINAL_BRANDS.has(brandOf(new URL(s.url).hostname)));

const siteId = (u) => new URL(u).hostname.replace(/^www\./, '');
const CONSENT =
  /^\s*(accept( all)?( cookies)?|accept and continue|agree( and (continue|close|proceed))?|i agree|i accept|allow( all)?( cookies)?|got it|ok(ay)?|yes,? i agree|alle akzeptieren|akzeptieren|zustimmen|einverstanden|alle cookies akzeptieren|tout accepter|accepter( et fermer)?|j'accepte|aceptar( todo)?( y cerrar)?|accetta( tutto)?|accetto|akkoord|alles accepteren|aceitar( tudo)?|concordo|同意する|同意|すべて同意|zgadzam się|akceptuję|godkänn( alla)?|acceptera alla)\s*$/i;

async function acceptConsent(page) {
  for (const frame of page.frames()) {
    try {
      const hit = await frame.evaluate((src) => {
        const re = new RegExp(src, 'i');
        for (const b of document.querySelectorAll('button, [role=button], a, input[type=button], input[type=submit]')) {
          const t = (b.innerText || b.value || '').trim();
          const r = b.getBoundingClientRect();
          if (r.width > 0 && r.height > 0 && t.length < 40 && re.test(t)) {
            b.click();
            return t;
          }
        }
        return null;
      }, CONSENT.source);
      if (hit) {
        await page.waitForTimeout(1500);
        return hit;
      }
    } catch {}
  }
  return null;
}

async function autoscroll(page) {
  for (let i = 0; i < 10; i++) {
    await page.mouse.wheel(0, 850).catch(() => {});
    await page.waitForTimeout(450);
  }
  await page.waitForTimeout(2500);
  await page.evaluate(() => scrollTo(0, 0)).catch(() => {});
  await page.waitForTimeout(900);
}

async function launch(lang) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'winnow-crawl-'));
  const ctx = await chromium.launchPersistentContext(dir, {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1360, height: 900 },
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
    locale: lang === 'en' ? 'en-US' : lang,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, '--no-first-run', '--log-level=3', '--disable-blink-features=AutomationControlled'],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 20000 });
  await sw.evaluate(async () => {
    await chrome.storage.local.set({ settings: { mode: 'manual', debug: true, onboarded: true, highlightOnly: true } });
  });
  await new Promise((r) => setTimeout(r, 600));
  for (const p of ctx.pages()) if (p.url().includes('onboarding')) await p.close().catch(() => {});
  return { ctx, sw, dir };
}

async function probe(sw, page) {
  const url = page.url();
  for (let i = 0; i < 3; i++) {
    const res = await sw
      .evaluate(async (url) => {
        const tabs = await chrome.tabs.query({});
        const tab = tabs.find((t) => t.url === url) ?? tabs.find((t) => t.active);
        if (!tab?.id) return { err: 'no tab' };
        return chrome.tabs.sendMessage(tab.id, { type: 'probe' }, { frameId: 0 }).catch((e) => ({ err: String(e) }));
      }, url)
      .catch((e) => ({ err: String(e) }));
    if (res && !res.err) return res;
    await page.waitForTimeout(1500);
  }
  return null;
}

/**
 * Screenshots for the crops: scroll the page a viewport at a time, take ONE viewport shot per
 * step, and record for each region the shot and rectangle it is fully visible in (or, for
 * regions taller than the viewport, its top part). training/collect/crop.py cuts the crops.
 */
async function crops(page, dir, k, res) {
  const vp = page.viewportSize();
  const fIdx = res.regions.filter((r) => r.pre && /^F/.test(r.pre.rule)).map((r) => r.i);
  const fKeep = new Set(fIdx.sort(() => Math.random() - 0.5).slice(0, F_CROPS));
  const want = new Map(res.regions.filter((r) => !(r.pre && /^F/.test(r.pre.rule)) || fKeep.has(r.i)).map((r) => [r.i, r]));
  const docH = Math.min(res.doc.h, 30000);
  let shot = 0;
  for (let y = 0; y < docH && want.size; y += vp.height - 120) {
    await page.evaluate((y) => scrollTo(0, y), y).catch(() => {});
    await page.waitForTimeout(shot === 0 ? 400 : 250);
    const rects = await page
      .evaluate((ids) => {
        const out = {};
        for (const i of ids) {
          const el = document.querySelector(`[data-winnow-probe="${i}"]`);
          if (!el) continue;
          const b = el.getBoundingClientRect();
          out[i] = [b.left, b.top, b.width, b.height];
        }
        return out;
      }, [...want.keys()])
      .catch(() => ({}));
    const take = [];
    for (const [i, [x, top, w, h]] of Object.entries(rects)) {
      if (w < 8 || h < 8) continue;
      const fits = top >= 0 && top + h <= vp.height;
      const tallTop = h > vp.height && top >= 0 && top < vp.height * 0.5;
      if (!fits && !tallTop) continue;
      const cx = Math.max(0, x);
      take.push([Number(i), { x: cx, y: top, w: Math.min(vp.width - cx, w), h: Math.min(vp.height - top, h) }]);
    }
    if (!take.length) continue;
    const f = `p${k}_s${shot++}.jpg`;
    await page.screenshot({ path: path.join(dir, 'shots', f), type: 'jpeg', quality: 70, timeout: 8000, animations: 'disabled' }).catch(() => null);
    if (!fs.existsSync(path.join(dir, 'shots', f))) continue;
    for (const [i, rect] of take) {
      want.get(i).shot = { file: `shots/${f}`, rect };
      want.delete(i);
    }
  }
  await page.evaluate(() => scrollTo(0, 0)).catch(() => {});
}

async function articleLinks(page) {
  return page
    .evaluate(() => {
      const reg = (h) => h.split('.').slice(-2).join('.');
      const me = reg(location.hostname);
      const seen = new Set();
      const out = [];
      for (const a of document.querySelectorAll('a[href]')) {
        try {
          const u = new URL(a.href);
          if (reg(u.hostname) !== me || u.pathname.length < 25 || seen.has(u.pathname)) continue;
          if (!/[-_/][a-z0-9]+[-_][a-z0-9]+/i.test(u.pathname) && !/\d{5,}/.test(u.pathname)) continue;
          if (/login|signin|account|subscribe|privacy|cookie|terms|newsletter|video|live/i.test(u.pathname)) continue;
          seen.add(u.pathname);
          out.push(u.href.split('#')[0]);
        } catch {}
      }
      return out;
    })
    .catch(() => []);
}

const BLOCKED = /just a moment|attention required|access denied|are you a robot|verify you are human|captcha|request blocked|pardon our interruption|unusual traffic|forbidden/i;

async function doSite(s) {
  const sid = siteId(s.url);
  const dir = path.join(OUT, sid);
  if (fs.existsSync(path.join(dir, 'p0.json'))) return console.log('skip', sid);
  fs.mkdirSync(path.join(dir, 'shots'), { recursive: true });
  const t0 = Date.now();
  const { ctx, sw, dir: prof } = await launch(s.lang);
  let n = 0;
  const pagesDone = [];
  // A site that hangs (a page that never settles, a stuck screenshot) must not stall the
  // worker: after 5 minutes the browser is closed, which rejects whatever is pending.
  const watchdog = setTimeout(() => {
    console.log('TIMEOUT', sid);
    ctx.close().catch(() => {});
  }, 300000);
  try {
    const page = await ctx.newPage();
    let urls = [s.url];
    for (let k = 0; k < PAGES && k < urls.length; k++) {
      try {
        const resp = await page.goto(urls[k], { waitUntil: 'domcontentloaded', timeout: 35000 });
        await page.waitForTimeout(3500);
        const title = await page.title().catch(() => '');
        if ((resp && resp.status() >= 400) || BLOCKED.test(title)) {
          console.log('BLOCKED', sid, k, resp?.status(), title.slice(0, 60));
          if (k === 0) break;
          continue;
        }
        const consent = await acceptConsent(page);
        await autoscroll(page);
        await acceptConsent(page);
        const res = await probe(sw, page);
        if (!res) {
          console.log('NOPROBE', sid, k);
          continue;
        }
        await crops(page, dir, k, res);
        fs.writeFileSync(path.join(dir, `p${k}.json`), JSON.stringify({ site: sid, cat: s.cat, page: k, consent, crawledAt: new Date().toISOString(), ...res, listLang: s.lang }));
        n += res.regions.length;
        pagesDone.push(k);
        if (k === 0) {
          const links = await articleLinks(page);
          // two article-like links from different parts of the home page
          const pick = [links[Math.min(links.length - 1, 6)], links[Math.min(links.length - 1, Math.floor(links.length / 2))]].filter(Boolean);
          urls = [s.url, ...new Set(pick)];
        }
      } catch (e) {
        console.log('ERR', sid, k, String(e).split('\n')[0].slice(0, 140));
      }
    }
  } finally {
    clearTimeout(watchdog);
    await ctx.close().catch(() => {});
    fs.rmSync(prof, { recursive: true, force: true });
  }
  console.log(sid, 'pages', pagesDone.join(','), 'regions', n, `${((Date.now() - t0) / 1000).toFixed(0)}s`);
}

const q = process.env.REVERSE ? [...sites].reverse() : [...sites];
await Promise.all(
  Array.from({ length: WORKERS }, async () => {
    while (q.length) await doSite(q.shift());
  }),
);
console.log('crawl done');
