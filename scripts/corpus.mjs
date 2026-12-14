#!/usr/bin/env node
// Large-scale page runner (round 6): load many real pages with Winnow in automatic mode, record
// every hide and every label-bearing region with the label gate's features, and crop them.
//
//   node scripts/corpus.mjs <list.txt> --out <name> [--conc 4] [--dist .build-r6] [--crops hides|labels|banners|frames|none] [--frames]
//                          [--steps 20] [--row-events 16] [--resume] [--from N] [--to M]
//
// Output: corpus-results/<name>/pages.jsonl (one line per URL) and crops/<page>-<i>.jpg.
//   hides   every region Winnow hid (rule, reason, descriptor summary, gate features)
//   labels  every region whose descriptor found a label (hidden or not), with the gate features
// Crops are taken after Winnow's own "stop" (which shows everything again), one element
// screenshot per region, so a hidden region is seen as it was.
//
// Always headless, throwaway profile. --plain uses the default Chromium identity.
// --no-consent skips button clicks. In legacy runs without that flag a
// consent banner's accept button is clicked when one is found (buttons only, inside a box that
// mentions cookies, consent or privacy). Pages answering 4xx/5xx or a bot challenge are
// recorded as not measurable.
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { configure, launchWithExtension, tabIdForPage, waitForQuiet } from '../tests/harness.mjs';

import { observeMergedRows, finishMerged, cropMerged } from './debug/merged-rows.mjs';

const argv = process.argv.slice(2);
const flags = {};
const files = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) {
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--') || ['resume', 'frames', 'scores', 'plain', 'no-consent'].includes(a.slice(2))) flags[a.slice(2)] = 'true';
    else (flags[a.slice(2)] = next), i++;
  } else files.push(a);
}
const LIST = files[0];
if (!LIST || !flags.out) {
  console.error('usage: node scripts/corpus.mjs <list.txt> --out <name> [--conc 4] [--dist dir] [--crops hides|labels|banners|none]');
  process.exit(2);
}
const CONC = Number(flags.conc ?? 4);
const CROPS = flags.crops ?? 'hides';
const STEPS = Number(flags.steps ?? 20);
const MAX_CROPS = Number(flags['max-crops'] ?? 30);
const DIST = flags.dist ? path.resolve(flags.dist) : undefined;
const OUT = path.join('corpus-results', flags.out);
const CHALLENGE = /just a moment|attention required|access denied|are you a robot|verify you are human|captcha|request blocked|pardon our interruption|unusual traffic|bot detection|robot check|sorry, we just need to make sure|service unavailable|complete the following challenge|too many requests/i;

let urls = (await readFile(LIST, 'utf8')).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const FROM = Number(flags.from ?? 0);
const TO = Number(flags.to ?? urls.length);
urls = urls.slice(FROM, TO);
await mkdir(path.join(OUT, 'crops'), { recursive: true });
const PAGES = path.join(OUT, 'pages.jsonl');
const done = new Set();
if (flags.resume === 'true' && existsSync(PAGES)) for (const l of readFileSync(PAGES, 'utf8').split('\n')) if (l.trim()) done.add(JSON.parse(l).url);

async function acceptConsent(page) {
  const ACCEPT = /^\s*(accept( all)?( cookies)?|accept and continue|agree( and (continue|close|proceed))?|i agree|i accept|allow( all)?( cookies)?|alle akzeptieren|akzeptieren|alle cookies akzeptieren|tout accepter|accepter( et fermer)?|j'accepte|aceptar( todo| todas)?|accetta( tutto| tutti)?|accetto|aceitar( todos)?|accepteren|alles accepteren|akceptuj(ę)?( wszystko)?|zaakceptuj( wszystko)?|godkänn( alla)?|acceptera( alla)?|hyväksy( kaikki)?|tümünü kabul et|kabul et|同意する|すべて同意|모두 동의|동의|принять( все)?|souhlasím|přijmout vše|consent|i consent|einwilligen|zustimmen|accept & close|consentire)\s*$/i;
  for (const frame of page.frames()) {
    try {
      const hit = await frame.evaluate((src) => {
        const re = new RegExp(src, 'i');
        for (const b of document.querySelectorAll('button, [role=button]')) {
          const t = (b.innerText || '').trim();
          const r = b.getBoundingClientRect();
          if (!(r.width > 0 && r.height > 0 && t.length < 40 && re.test(t))) continue;
          // Only inside a box about cookies/consent/privacy (never a search or sign-in form).
          let ok = false;
          for (let e = b.parentElement, i = 0; e && i < 8; e = e.parentElement, i++) {
            if (/cookie|consent|privacy|datenschutz|confidentialit|privacidad|privacy|prywatno|gdpr|rgpd|tracking|partner/i.test((e.textContent || '').slice(0, 3000))) {
              ok = true;
              break;
            }
          }
          if (!ok || b.closest('form[action*="search"], form[role=search]')) continue;
          b.click();
          return t;
        }
        return null;
      }, ACCEPT.source);
      if (hit) {
        await page.waitForTimeout(1200);
        return hit;
      }
    } catch {}
  }
  return null;
}

async function scroll(page) {
  const vh = page.viewportSize()?.height ?? 900;
  for (let i = 0; i < STEPS; i++) {
    const h = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => 0);
    const y = Math.round(i * vh * 0.8);
    if (y > h) break;
    await page.evaluate((y) => window.scrollTo(0, y), y).catch(() => {});
    await page.waitForTimeout(220);
  }
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
}

const slim = (r) => {
  const d = r.desc ?? {};
  const f = d.facts ?? {};
  return {
    i: r.i,
    rect: r.rect,
    hidden: r.hidden,
    rule: r.decision?.rule ?? null,
    action: r.decision?.action ?? null,
    reason: r.decision?.reason ?? null,
    p: r.verdict?.pAd ?? r.verdict?.p ?? null,
    fp: r.verdict?.frame?.p ?? null,
    kind: d.kind,
    tag: d.tag,
    w: d.w,
    h: d.h,
    label: d.label ?? null,
    gateLabel: f.gateLabel ?? null,
    gateX: f.gateX ?? null,
    labelUnit: !!f.labelUnit,
    placement: f.placement ?? null,
    text: (d.text ?? '').slice(0, 300),
    links: d.links,
    frame: d.frame ? { host: d.frame.host, title: d.frame.title, offsite: d.frame.offsite } : null,
    context: d.context ?? null,
    desc: d,
  };
};

async function one(app, url, idx) {
  const page = await app.context.newPage();
  const rec = { url, idx, skipped: null, hides: [], labels: [], t: Date.now() };
  await page.addInitScript(observeMergedRows, Number(flags['row-events'] ?? 16));
  // Round 8: every hide ever applied, also one taken back later (an early-pass hide the full
  // pass undid is not in the final state). ms is page time.
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const log = (window.__winnowEver = []);
    const groups = (window.__winnowGroups = []);
    window.__winnowTruncated = false;
    new MutationObserver((ms) => {
      // The DOM already holds the last value in the batch. Walk backwards so a
      // hide and release within one task also count. Track groups separately.
      const next = new Map();
      const events = [];
      for (let i = ms.length - 1; i >= 0; i--) {
        const { target: el, attributeName: key, oldValue } = ms[i];
        let values = next.get(el);
        if (!values) next.set(el, values = new Map());
        const v = values.has(key) ? values.get(key) : el.getAttribute(key);
        values.set(key, oldValue);
        if ((v !== 'hide' && v !== 'hold') || v === oldValue) continue;
        events.push({ el, key, v });
      }
      for (const { el, key, v } of events.reverse()) {
        const to = key === 'data-winnow' ? log : groups;
        if (to.length >= 2000) { window.__winnowTruncated = true; continue; }
        to.push({ v, ms: Math.round(performance.now()), tag: el.tagName, id: el.id, text: (el.textContent || '').trim().slice(0, 200) });
      }
    }).observe(document, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['data-winnow','data-winnow-group'] });
  });
  try {
    let resp;
    try {
      resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    } catch (e) {
      rec.skipped = `could not load (${String(e.message).split('\n')[0].slice(0, 100)})`;
      return rec;
    }
    await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const status = resp?.status() ?? 0;
    const title = await page.title().catch(() => '');
    const body = await page.evaluate(() => (document.body?.innerText ?? '').slice(0, 800)).catch(() => '');
    rec.title = title.slice(0, 120);
    if (status >= 400) return ((rec.skipped = `HTTP ${status}`), rec);
    if (CHALLENGE.test(title) || (body.length < 500 && CHALLENGE.test(body))) return ((rec.skipped = 'bot challenge'), rec);
    rec.consent = flags['no-consent'] === 'true' ? null : await acceptConsent(page);
    rec.finalUrl = page.url();
    rec.lang = await page.evaluate(() => document.documentElement.lang || '').catch(() => '');
    // Before scrolling: a page that loads the next article changes its address as it scrolls.
    let tabId = await tabIdForPage(app.sw, page);
    if (tabId < 0) tabId = await tabIdForPage(app.sw, page);
    await scroll(page);
    if (tabId < 0) tabId = await tabIdForPage(app.sw, page);
    rec.tabVerified = tabId >= 0;
    // Never at rest within a minute: recorded, not swallowed (round 10: it hid adverts flickering for ever).
    rec.settled = rec.tabVerified && await waitForQuiet(app.sw, tabId, { quietMs: 1500, timeoutMs: 60000 }).then(() => true, () => false);
    const dump = rec.tabVerified ? await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }).catch(() => null), tabId).catch(() => null) : null;
    // The page observer is independent of the extension's final response.
    // Preserve transient hides for review even if the response never came.
    Object.assign(rec, await page.evaluate(() => ({
      ever: window.__winnowEver ?? null,
      everGroups: window.__winnowGroups ?? null,
      historyTruncated: window.__winnowTruncated !== false,
    })).catch(() => ({ ever: null, everGroups: null, historyTruncated: true })));
    if (!Array.isArray(dump)) {
      rec.skipped = rec.tabVerified ? 'error missing extension dump' : 'error no unique tab for page';
      return rec;
    }
    const rows = dump.map((r, i) => ({ ...r, i }));
    rec.regions = rows.length;
    rec.early = await page.evaluate(() => JSON.parse(document.documentElement.getAttribute('data-winnow-early') || 'null')).catch(() => null);
    rec.applied = await page.evaluate(() => document.querySelectorAll('[data-winnow="hide"],[data-winnow="hold"]').length).catch(() => null);
    // Round 10: what a collapsed wrapper still held besides the hidden units (text, links, controls).
    rec.groups = await page.evaluate(() => [...document.querySelectorAll('[data-winnow-group]')].slice(0, 60).map((g) => {
      const off = (e) => { for (let x = e; x && x !== g; x = x.parentElement) if (x.hasAttribute('data-winnow') || getComputedStyle(x).display === 'none' || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(x.tagName)) return true; return false; };
      const t = []; const w = document.createTreeWalker(g, NodeFilter.SHOW_TEXT);
      for (let n; (n = w.nextNode()) && t.length < 40; ) if (n.data.trim() && !off(n.parentElement)) t.push(n.data.trim());
      return { tag: g.tagName, cls: String(g.className).slice(0, 60), units: g.querySelectorAll('[data-winnow]').length, text: t.join(' | ').slice(0, 200), links: [...g.querySelectorAll('a[href], button, [role=button], input, select, textarea')].filter((e) => !off(e)).map((e) => `${e.tagName} ${(e.textContent.trim() || e.getAttribute('aria-label') || e.title || '').slice(0, 40)}`).slice(0, 12) };
    })).catch(() => null);
    // Count what was applied. The final focus/geometry check can keep a
    // region even after a positive classifier and policy decision.
    const applied = (r) => r.hidden === 'hide' || r.hidden === 'hold';
    rec.hides = rows.filter(applied).map(slim);
    rec.notApplied = rows.filter((r) => !applied(r) && r.decision?.action === 'hide').map(slim);
    await finishMerged(page, rec);
    rec.labels = rows.filter((r) => !applied(r) && r.desc?.facts?.gateLabel).map(slim);
    // Round 6, banner recall: the unlabelled banner, frame and link-block regions Winnow kept
    // or was unsure about (with --crops banners), so the teacher can say which were adverts.
    if (CROPS === 'banners') rec.others = rows.filter((r) => !applied(r) && !r.desc?.facts?.gateLabel && ['banner', 'iframe', 'link-block'].includes(r.desc?.kind) && (r.desc?.w ?? 0) >= 60 && (r.desc?.h ?? 0) >= 40).map(slim);
    // Round 10: every region's scores, compactly (--scores), for recall against wrong hides at other bars.
    if (flags.scores === 'true') rec.scores = rows.map((r) => ({ i: r.i, k: r.desc?.kind, w: r.desc?.w, h: r.desc?.h, p: r.verdict?.pAd ?? r.verdict?.p ?? null, fp: r.verdict?.frame?.p ?? null, e: r.desc?.frame?.self?.early ? 1 : 0, a: r.decision?.action, r: r.decision?.rule, g: r.desc?.facts?.gateLabel?.text, gs: r.desc?.facts?.gate, d: r.desc?.facts?.labelDrop, t: (r.desc?.text ?? '').slice(0, 60) }));
    // Round 7: every region holding a frame, with the frame's own report (desc.frame.self), for
    // the frame model (--crops frames, or --frames to record without crops).
    if (CROPS === 'frames' || flags.frames === 'true') rec.frames = rows.filter((r) => r.desc?.frame && (r.desc?.w ?? 0) >= 40 && (r.desc?.h ?? 0) >= 30).map(slim);
    // Crops: show everything again (Winnow's own stop), then one screenshot per region.
    const want = CROPS === 'none' ? [] : CROPS === 'labels' ? [...rec.hides, ...rec.labels] : CROPS === 'banners' ? [...rec.hides, ...(rec.others ?? [])] : CROPS === 'frames' ? (rec.frames ?? []) : rec.hides;
    const mergedCrops = CROPS !== 'none' && CROPS !== 'frames' && rec.mergedAudit.rows.length;
    const ordinary = want.filter((r) => r.mergedId === undefined);
    if (want.length || mergedCrops) {
      await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'stop' }, { frameId: 0 }).catch(() => null), tabId);
      await page.waitForTimeout(400);
      // Preserve ordinary crop slots. Use remaining slots for merged rows,
      // including those released before dump. Reasons logged when over budget.
      const regular = ordinary.slice(0, MAX_CROPS);
      if (mergedCrops) await cropMerged(page, rec, path.join(OUT, 'crops'), MAX_CROPS - regular.length);
      for (const r of regular) {
        const file = `${idx}-${r.i}.jpg`;
        try {
          const loc = page.locator(`[data-winnow-dump="${r.i}"]`).first();
          await loc.scrollIntoViewIfNeeded({ timeout: 3000 });
          // Sticky headers and fixed bars would be painted over the crop: hide every fixed or
          // sticky element that is not the region, inside it, or around it (crop only).
          await page.evaluate((i) => {
            const t = document.querySelector(`[data-winnow-dump="${i}"]`);
            for (const e of document.querySelectorAll('[data-corpus-veil]')) e.removeAttribute('data-corpus-veil');
            for (const e of document.body.querySelectorAll('*')) {
              const p = getComputedStyle(e).position;
              if ((p === 'fixed' || p === 'sticky') && t && !e.contains(t) && !t.contains(e)) e.setAttribute('data-corpus-veil', '');
            }
            if (!document.getElementById('corpus-veil')) {
              const s = document.createElement('style');
              s.id = 'corpus-veil';
              s.textContent = '[data-corpus-veil]{visibility:hidden!important}';
              document.head.append(s);
            }
          }, r.i).catch(() => {});
          await loc.screenshot({ path: path.join(OUT, 'crops', file), type: 'jpeg', quality: 60, timeout: 5000 });
          r.crop = file;
        } catch {
          r.crop = null;
        }
      }
    }
    for (const r of [...rec.hides, ...rec.labels, ...(rec.others ?? []), ...(rec.frames ?? [])]) delete r.desc?.facts?.gateX; // kept once, at the top level
  } finally {
    await page.close().catch(() => {});
  }
  return rec;
}

const app = await launchWithExtension({ headless: true, realistic: flags.plain !== 'true', ...(DIST ? { dist: DIST } : {}) });
await configure(app.sw, { mode: 'auto', highlightOnly: false, debug: true });
let closed = false;
app.context.on('close', () => { closed = true; });
let next = 0;
let n = 0;
const todo = urls.map((u, i) => [u, FROM + i]).filter(([u]) => !done.has(u));
console.log(`${todo.length} pages to run (${done.size} done before), ${CONC} at a time → ${OUT}`);
async function worker() {
  while (next < todo.length) {
    // Take turns with short browser tests (scripts/debug/browser-turn.sh): between pages only.
    if (CONC === 1) {
      rmSync('logs/crawl-busy', { force: true });
      while (existsSync('logs/browser-turn')) await new Promise((r) => setTimeout(r, 2000));
      writeFileSync('logs/crawl-busy', String(process.pid));
    }
    const [url, idx] = todo[next++];
    const t0 = Date.now();
    const rec = await Promise.race([
      one(app, url, idx).catch((e) => ({ url, idx, skipped: `error ${String(e.message).slice(0, 100)}`, hides: [], labels: [] })),
      new Promise((r) => setTimeout(() => r({ url, idx, skipped: 'timeout (180 s)', hides: [], labels: [] }), 180000)),
    ]);
    // The browser is gone (the run was stopped): record nothing, so --resume runs these pages.
    if (closed || /^error .*(has been closed|Target closed|Target\.createT|Browser closed)/.test(rec.skipped ?? '')) {
      console.log('stopped: the browser closed');
      process.exit(4);
    }
    rec.ms = Date.now() - t0;
    await appendFile(PAGES, JSON.stringify(rec) + '\n');
    n++;
    console.log(`[${n}/${todo.length}] ${url} ${rec.skipped ? `not measurable: ${rec.skipped}` : `${rec.hides.length} hide(s), ${rec.labels.length} other labelled${rec.ever?.length ? `, EVER ${rec.ever.length}` : ''}`} (${Math.round(rec.ms / 1000)} s)`);
  }
}
await Promise.all(Array.from({ length: CONC }, worker));
if (CONC === 1) rmSync('logs/crawl-busy', { force: true });
// A browser that does not close (a page busy in its own threads) must not hold up the next job.
await Promise.race([app.close().catch(() => {}), new Promise((r) => setTimeout(r, 15000))]);
console.log('done');
process.exit(process.exitCode ?? 0);
