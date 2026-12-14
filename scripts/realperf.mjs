// Round 7: repeatable timings on dense real pages, and the space hidden adverts leave behind.
//   node scripts/realperf.mjs --dist .build-x [--runs 10] [--modes manual,auto] [--gaps-only] [--out file.json] <url>...
// Each run is a fresh headless browser with the built extension (built-in model), 1360×900.
//   base    the same load with Winnow installed but not run (Manual mode, no press): the page's
//           own long tasks and layout shift, to compare the other two with.
//   manual  the page loads and settles (consent accepted when a consent box offers it), then
//           "Hide ads" is sent: press → first hide, press → quiet, long tasks and layout shift
//           after the press.
//   auto    an "Always run on" rule for the site, a fresh load: navigation → first hide,
//           navigation → quiet, long tasks, layout shift (without recent input) for the whole
//           load, and "flash": for each region hidden while it was in view, how long it had been
//           on screen (from first contentful paint or from when it was added, whichever is later)
//           before it went.
//   gaps    after an auto run: for each hidden region, the space still taken where it was: the
//           tallest box around it (itself when it is held, or its wrappers) that shows nothing
//           else. 0 means the advert left no hole.
// Medians and worst cases are over the runs. Public pages only; nothing is signed in to.
import fs from 'node:fs';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../tests/harness.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d);
const RUNS = Number(opt('runs', 10));
const MODES = opt('modes', 'base,manual,auto').split(',');
const GAPS_ONLY = argv.includes('--gaps-only');
const OUT = opt('out', null);
const DIST = opt('dist', process.env.WINNOW_DIST ?? 'dist');
const URLS = argv.filter((a) => /^https?:/.test(a));
const site = (u) => new URL(u).hostname.replace(/^www\./, '');

async function acceptConsent(page) {
  const ACCEPT = /^\s*(accept( all)?( cookies)?|accept and continue|agree( and (continue|close|proceed))?|i agree|i accept|allow( all)?( cookies)?|alle akzeptieren|akzeptieren|alle cookies akzeptieren|tout accepter|accepter( et fermer)?|j'accepte|aceptar( todo| todas)?|accetta( tutto| tutti)?|accetto|aceitar( todos)?|accepteren|alles accepteren|godkänn( alla)?|acceptera( alla)?|consent|i consent|einwilligen|zustimmen|accept & close|consentire)\s*$/i;
  for (const frame of page.frames()) {
    try {
      const hit = await frame.evaluate((src) => {
        const re = new RegExp(src, 'i');
        for (const b of document.querySelectorAll('button, [role=button]')) {
          const t = (b.innerText || '').trim();
          const r = b.getBoundingClientRect();
          if (!(r.width > 0 && r.height > 0 && t.length < 40 && re.test(t))) continue;
          let ok = false;
          for (let e = b.parentElement, i = 0; e && i < 8; e = e.parentElement, i++) if (/cookie|consent|privacy|datenschutz|confidentialit|privacidad|gdpr|rgpd|tracking|partner/i.test((e.textContent || '').slice(0, 3000))) { ok = true; break; }
          if (!ok || b.closest('form[action*="search"], form[role=search]')) continue;
          b.click();
          return t;
        }
        return null;
      }, ACCEPT.source);
      if (hit) return hit;
    } catch {}
  }
  return null;
}

// Runs in the page's main world from the start of the document.
function probe() {
  const w = window;
  w.__wp = { cls: 0, longN: 0, longMax: 0, firstHide: null, hides: [], added: new WeakMap(), fcp: null, clsAfter: null };
  const P = w.__wp;
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { P.cls += e.value; if (P.clsAfter !== null) P.clsAfter += e.value; } }).observe({ type: 'layout-shift', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { P.longN++; P.longMax = Math.max(P.longMax, e.duration); } }).observe({ type: 'longtask', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') P.fcp = e.startTime; }).observe({ type: 'paint', buffered: true }); } catch {}
  const mo = new MutationObserver((recs) => {
    const t = performance.now();
    for (const r of recs) {
      if (r.type === 'childList') { for (const n of r.addedNodes) if (n.nodeType === 1) P.added.set(n, t); continue; }
      const el = r.target;
      const v = el.getAttribute('data-winnow');
      if ((v === 'hide' || v === 'hold') && !el.__wpSeen) {
        el.__wpSeen = true;
        if (P.firstHide === null) P.firstHide = t;
        // In view at the moment of hiding? Its box from before the hide is gone, so use the parent's.
        const b = (el.parentElement ?? el).getBoundingClientRect();
        const inView = b.bottom > 0 && b.top < innerHeight && b.height > 0;
        let added = 0;
        for (let a = el; a; a = a.parentElement) if (P.added.has(a)) { added = P.added.get(a); break; }
        P.hides.push({ t, inView, added });
      }
    }
  });
  mo.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-winnow'] });
}

function measureGaps() {
  const out = [];
  const hidden = [...document.querySelectorAll('[data-winnow="hide"],[data-winnow="hold"]')].filter((e) => !e.parentElement?.closest('[data-winnow="hide"],[data-winnow="hold"]'));
  const showsSomething = (a) => {
    const text = (a.innerText ?? '').replace(/\s+/g, ' ').trim();
    if (text.length > 30) return true;
    for (const m of a.querySelectorAll('img, picture, video, iframe, canvas, input, select, textarea, button, svg')) {
      if (m.closest('[data-winnow="hide"],[data-winnow="hold"],[data-winnow-group="hide"]')) continue;
      const r = m.getBoundingClientRect();
      if (r.width * r.height > 900 && getComputedStyle(m).visibility !== 'hidden') return true;
    }
    for (const l of a.querySelectorAll('a[href]')) if (!l.closest('[data-winnow="hide"],[data-winnow="hold"]') && (l.innerText ?? '').trim()) return true;
    return false;
  };
  for (const el of hidden) {
    let gap = el.getAttribute('data-winnow') === 'hold' ? el.getBoundingClientRect().height : 0;
    for (let a = el.parentElement, i = 0; a && a !== document.body && i < 8; a = a.parentElement, i++) {
      if (showsSomething(a)) break;
      if (getComputedStyle(a).display === 'none') break;
      if (a.getBoundingClientRect().height > 1.5 * innerHeight) break; // a page column, not a slot
      gap = Math.max(gap, a.getBoundingClientRect().height);
    }
    out.push(Math.round(gap));
  }
  return out;
}

const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const results = [];
for (const url of URLS) {
  for (const mode of GAPS_ONLY ? ['auto'] : MODES) {
    const runs = [];
    for (let i = 0; i < (GAPS_ONLY ? Number(opt('runs', 1)) : RUNS); i++) {
      const app = await launchWithExtension({ headless: true, dist: DIST });
      try {
        await configure(app.sw, { schema: 2, mode: 'manual', alwaysRun: mode === 'auto' ? [site(url)] : [], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
        const page = await app.context.newPage();
        await page.setViewportSize({ width: 1360, height: 900 });
        await page.addInitScript(probe);
        const t0 = Date.now();
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => null);
        const tabId = await tabIdFor(app.sw, url).catch(() => null);
        await page.waitForTimeout(2500);
        const consent = await acceptConsent(page);
        let pressAt = null;
        if (mode === 'manual') {
          await page.waitForTimeout(2000);
          await page.evaluate(() => { window.__wp.clsAfter = 0; });
          pressAt = await page.evaluate(() => performance.now());
          await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'run' }, { frameId: 0 }), tabId).catch(() => null);
        }
        if (tabId !== null) await waitForQuiet(app.sw, tabId, { quietMs: 1500, timeoutMs: 60000 }).catch(() => null);
        const quietAt = await page.evaluate(() => performance.now() - 1500);
        const p = await page.evaluate(() => { const P = window.__wp; return { cls: P.cls, clsAfter: P.clsAfter, longN: P.longN, longMax: P.longMax, firstHide: P.firstHide, hides: P.hides, fcp: P.fcp }; });
        const flash = p.hides.filter((h) => h.inView).map((h) => Math.max(0, h.t - Math.max(p.fcp ?? 0, h.added || 0)));
        const gaps = mode === 'auto' ? await page.evaluate(measureGaps) : [];
        const r = {
          hidden: p.hides.length, consent: !!consent,
          firstHideMs: p.firstHide === null ? null : Math.round(p.firstHide - (pressAt ?? 0)),
          quietMs: Math.round(quietAt - (pressAt ?? 0)),
          longTasks: p.longN, longestTaskMs: Math.round(p.longMax),
          cls: Math.round((mode === 'manual' ? p.clsAfter : p.cls) * 1000) / 1000,
          clsWhole: Math.round(p.cls * 1000) / 1000,
          flashMedianMs: flash.length ? Math.round(med(flash)) : null, flashMaxMs: flash.length ? Math.round(Math.max(...flash)) : null, flashOver100: flash.filter((x) => x > 100).length,
          gapsPx: gaps, gapTotalPx: gaps.reduce((a, b) => a + b, 0), gapMaxPx: gaps.length ? Math.max(...gaps) : 0,
          wallS: Math.round((Date.now() - t0) / 1000),
        };
        runs.push(r);
        console.log(JSON.stringify({ url, mode, run: i + 1, ...r, gapsPx: undefined }));
      } catch (e) {
        console.log(JSON.stringify({ url, mode, run: i + 1, error: String(e).slice(0, 200) }));
      } finally {
        await app.close();
      }
    }
    const k = (f) => runs.map(f).filter((x) => x !== null && x !== undefined);
    const sum = (f) => ({ median: med(k(f)), worst: k(f).length ? Math.max(...k(f)) : null });
    results.push({ url, mode, runs: runs.length, firstHideMs: sum((r) => r.firstHideMs), quietMs: sum((r) => r.quietMs), longestTaskMs: sum((r) => r.longestTaskMs), longTasks: sum((r) => r.longTasks), cls: sum((r) => r.cls), clsWhole: sum((r) => r.clsWhole), flashMaxMs: sum((r) => r.flashMaxMs), flashOver100: sum((r) => r.flashOver100), hidden: sum((r) => r.hidden), gapTotalPx: sum((r) => r.gapTotalPx), gapMaxPx: sum((r) => r.gapMaxPx) });
  }
}
console.log(JSON.stringify({ dist: DIST, results }, null, 1));
if (OUT) fs.writeFileSync(OUT, JSON.stringify({ dist: DIST, at: new Date().toISOString(), results }, null, 1));
