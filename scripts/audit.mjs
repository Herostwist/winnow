// Real-site audit: what would Winnow hide on real pages?
//
//   npm run audit                        # the default list in audit/urls.txt
//   npm run audit -- my-urls.txt         # your own list (one URL per line, # comments)
//   npm run audit -- --model Qwen3.5-4B-4bit --timeout 20000 --max-wait 120000
//   (always headless with a realistic browser identity; --headed is an opt-in that opens a
//   visible window, which steals focus on macOS)
//   npm run audit -- --backend builtin|server|hybrid   # default builtin (the shipped default)
//
// Playwright's Chromium (a throwaway profile, never your own browser) loads the built
// extension in highlight-only mode, opens each page, presses "Hide ads", scrolls through
// the page and waits for the scan to settle. It then writes
//   audit-results/<timestamp>/report.html   a contact sheet: a crop of every region Winnow
//                                           would hide (verdict, probability, rule, reason,
//                                           descriptor), a sample of kept regions, timings
//                                           and errors per page
//   audit-results/<timestamp>/report.json   the same data
// Pages answering 4xx/5xx or a bot challenge are skipped and listed as skipped.
//
// Model server: WINNOW_BASE_URL (default http://127.0.0.1:8000/v1); WINNOW_API_KEY, or
// auth.api_key from ~/.omlx/settings.json if present (read at runtime, never written out).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configure, launchWithExtension, runOnTab, tabIdFor } from '../tests/harness.mjs';
import { serializeDescriptor } from '../src/shared/descriptor.ts';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const flags = {};
const positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) {
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) flags[a.slice(2)] = 'true';
    else {
      flags[a.slice(2)] = next;
      i++;
    }
  } else positional.push(a);
}
const BASE = process.env.WINNOW_BASE_URL || 'http://127.0.0.1:8000/v1';
const TIMEOUT_MS = Number(flags.timeout ?? 20000);
const MAX_WAIT = Number(flags['max-wait'] ?? 120000);
const KEPT_SAMPLE = Number(flags['kept-sample'] ?? 4);
const BACKEND = ['builtin', 'server', 'hybrid'].includes(flags.backend) ? flags.backend : 'builtin';
const CHALLENGE = /just a moment|attention required|access denied|are you a robot|verify you are human|captcha|request blocked|pardon our interruption|unusual traffic|bot detection|forbidden/i;

async function apiKey() {
  if (process.env.WINNOW_API_KEY !== undefined) return process.env.WINNOW_API_KEY;
  try {
    return JSON.parse(await readFile(path.join(os.homedir(), '.omlx/settings.json'), 'utf8'))?.auth?.api_key ?? '';
  } catch {
    return '';
  }
}

async function pickModel(key) {
  if (flags.model) return flags.model;
  const res = await fetch(`${BASE}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {} });
  if (!res.ok) throw new Error(`GET ${BASE}/models → HTTP ${res.status}`);
  const ids = (await res.json()).data.map((m) => m.id);
  const size = (m) => Number(/(\d+(?:\.\d+)?)\s*b\b/i.exec(m)?.[1] ?? 999);
  return [...ids].sort((a, b) => size(a) - size(b))[0];
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (values, q) => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
};

async function getState(sw, tabId) {
  return sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }).catch(() => null), tabId);
}

/** Scroll down in steps (lazy ads load and the IntersectionObserver queues regions), then back up. */
async function scrollPage(page) {
  const vh = page.viewportSize()?.height ?? 900;
  let y = 0;
  for (let i = 0; i < 40; i++) {
    const h = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => 0);
    if (y >= h) break;
    await page.evaluate((y) => window.scrollTo(0, y), y).catch(() => {});
    await page.waitForTimeout(450);
    y += Math.round(vh * 0.85);
  }
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
}

async function settle(sw, tabId) {
  const t0 = Date.now();
  let quietSince = 0;
  let last = '';
  let s = null;
  while (Date.now() - t0 < MAX_WAIT) {
    s = await getState(sw, tabId);
    const sig = JSON.stringify(s && { p: s.phase, j: s.judged, c: s.candidates, h: s.hidden });
    if (s && s.phase !== 'scanning' && sig === last) {
      if (!quietSince) quietSince = Date.now();
      if (Date.now() - quietSince > 2500) return { state: s, waitedMs: Date.now() - t0, settled: true };
    } else quietSince = 0;
    last = sig;
    await new Promise((r) => setTimeout(r, 300));
  }
  return { state: s, waitedMs: Date.now() - t0, settled: false };
}

/** Is a <video> on the page advancing? (Winnow must never interfere with players.) */
async function mediaCheck(page) {
  return page
    .evaluate(async () => {
      const v = [...document.querySelectorAll('video')].find((x) => x.getBoundingClientRect().width > 200);
      if (!v) return null;
      v.muted = true;
      try {
        await v.play();
      } catch {}
      const a = v.currentTime;
      await new Promise((r) => setTimeout(r, 4000));
      return { before: Math.round(a * 10) / 10, after: Math.round(v.currentTime * 10) / 10, paused: v.paused, error: v.error ? v.error.code : null, hiddenByWinnow: !!v.closest('[data-winnow="hide"],[data-winnow="hold"],[data-winnow="mark"]') };
    })
    .catch((e) => ({ error: String(e).slice(0, 120) }));
}

/**
 * Accept a cookie/consent wall the way a visitor would, so crops show the page and the ads
 * load. (Winnow itself never touches consent dialogs; this is only the audit's browser.)
 * Generic: a visible button or link whose whole text is an "accept" phrase, in the page or
 * in a consent iframe. Returns what was clicked, or null.
 */
async function acceptConsent(page) {
  const ACCEPT = /^\s*(accept( all)?( cookies)?|accept and continue|agree( and (continue|close|proceed))?|i agree|i accept|allow( all)?( cookies)?|got it|ok(ay)?|yes,? i agree|consent|continue|alle akzeptieren|akzeptieren|tout accepter|accepter|aceptar( todo)?|accetta( tutto)?)\s*$/i;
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
      }, ACCEPT.source);
      if (hit) {
        await page.waitForTimeout(1200);
        return hit;
      }
    } catch {}
  }
  return null;
}

async function crop(page, rect, file, fixed = null) {
  if (fixed) {
    // Fixed/sticky: it stays put in the viewport; shoot it where it was, from the top.
    try {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(250);
      const clip = { x: Math.max(0, fixed.x), y: Math.max(0, fixed.y), width: Math.min(fixed.w, 1360), height: Math.min(fixed.h, 900 - Math.max(0, fixed.y)) };
      if (clip.width < 4 || clip.height < 4) return false;
      await page.screenshot({ path: file, clip, timeout: 10000 });
      return true;
    } catch {
      return false;
    }
  }
  const docH = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => 0);
  const clip = { x: Math.max(0, rect.x), y: Math.max(0, rect.y), width: Math.min(rect.w, 1360), height: Math.min(rect.h, 700) };
  if (clip.width < 4 || clip.height < 4 || clip.y > docH) return false;
  try {
    await page.evaluate((y) => window.scrollTo(0, Math.max(0, y - 120)), clip.y);
    await page.waitForTimeout(250);
    const now = await page.evaluate(() => scrollY);
    await page.screenshot({ path: file, clip: { ...clip, y: clip.y - now }, timeout: 10000 });
    return true;
  } catch {
    return false;
  }
}

async function auditPage(app, url, outDir, idx) {
  const page = await app.context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)));
  const rec = { url, status: null, skipped: null, title: '', regions: [], kept: [], hides: [], timings: {}, state: null, media: null, errors };
  try {
    let resp;
    try {
      resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    } catch (e) {
      rec.skipped = `could not load (${String(e.message).split('\n')[0].slice(0, 100)})`;
      return rec;
    }
    rec.status = resp?.status() ?? null;
    await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    rec.title = await page.title().catch(() => '');
    const bodyText = await page.evaluate(() => (document.body?.innerText ?? '').slice(0, 600)).catch(() => '');
    if (rec.status && rec.status >= 400) {
      rec.skipped = `HTTP ${rec.status}${CHALLENGE.test(rec.title + bodyText) ? ' (bot challenge)' : ''}`;
      return rec;
    }
    if (CHALLENGE.test(rec.title) || (bodyText.length < 400 && CHALLENGE.test(bodyText))) {
      rec.skipped = 'bot challenge page';
      return rec;
    }
    rec.consent = await acceptConsent(page);
    await page.waitForTimeout(500);
    const finalUrl = page.url();
    const tabId = await tabIdFor(app.sw, finalUrl);
    const tRun = await page.evaluate(() => performance.now());
    const t0 = Date.now();
    const ran = await runOnTab(app.sw, finalUrl);
    if (!ran) {
      rec.skipped = 'extension could not run on this tab';
      return rec;
    }
    await page.waitForTimeout(800);
    await scrollPage(page);
    const s = await settle(app.sw, tabId);
    rec.state = s.state;
    rec.timings.settleMs = Date.now() - t0;
    rec.timings.settled = s.settled;
    const fh = await page.evaluate(() => document.documentElement.getAttribute('data-winnow-first-hide')).catch(() => null);
    rec.timings.firstHideMs = fh === null ? null : Math.round(Number(fh) - tRun);
    try {
      rec.timings.latencies = JSON.parse((await page.evaluate(() => document.documentElement.getAttribute('data-winnow-latency'))) || '[]');
    } catch {
      rec.timings.latencies = [];
    }
    if (/youtube\.com\/watch|vimeo\.com\/\d/.test(finalUrl) || flags.media === 'true') rec.media = await mediaCheck(page);
    const dump = (await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }).catch(() => null), tabId)) ?? [];
    rec.regions = dump.map((r) => ({
      kind: r.kind,
      status: r.status,
      rect: r.rect,
      fixed: r.fixed ? r.viewportRect : null,
      hasPlayer: r.hasPlayer,
      action: r.decision?.action ?? null,
      rule: r.decision?.rule ?? null,
      reason: r.decision?.reason ?? null,
      verdict: r.verdict?.verdict ?? null,
      p: r.verdict?.p ?? null,
      error: r.error,
      errorCode: r.errorCode,
      asked: !!r.verdict || r.status === 'failed',
      desc: r.desc ? serializeDescriptor('r', r.desc) : null,
    }));
    // Hide our own outlines so the crops show the page as it is.
    await page.evaluate(() => document.querySelector('winnow-overlay')?.setAttribute('style', 'display:none!important')).catch(() => {});
    await mkdir(path.join(outDir, 'crops'), { recursive: true });
    let n = 0;
    for (const r of rec.regions.filter((x) => x.action === 'hide')) {
      const file = `crops/p${idx}-h${n++}.png`;
      r.crop = (await crop(page, r.rect, path.join(outDir, file), r.fixed)) ? file : null;
      rec.hides.push(r);
    }
    // Sample of kept regions: model-asked "unsure"/"keep" first, then ones the policy settled.
    const rest = rec.regions.filter((x) => x.action !== 'hide');
    const order = [...rest.filter((x) => x.action === 'unsure'), ...rest.filter((x) => x.asked && x.action === 'keep'), ...rest.filter((x) => !x.asked)];
    for (const r of order.slice(0, KEPT_SAMPLE)) {
      const file = `crops/p${idx}-k${n++}.png`;
      r.crop = (await crop(page, r.rect, path.join(outDir, file), r.fixed)) ? file : null;
      rec.kept.push(r);
    }
  } catch (e) {
    rec.errors.push(`audit: ${String(e.message ?? e).split('\n')[0].slice(0, 200)}`);
  } finally {
    await page.close().catch(() => {});
  }
  return rec;
}

function card(r, tone) {
  const p = r.p === null ? '' : ` · ${Math.round(r.p * 100)}%`;
  return `<figure class="card ${tone}">
  ${r.crop ? `<a href="${esc(r.crop)}"><img src="${esc(r.crop)}" loading="lazy" alt=""></a>` : '<div class="nocrop">no crop (off-page or zero size)</div>'}
  <figcaption>${r.hasPlayer ? '<b class="err">contains a video/audio player</b> · ' : ''}<b>${esc(r.action ?? r.status)}</b> · model ${esc(r.verdict ?? 'not asked')}${p} · <code>${esc(r.rule ?? '')}</code> ${esc(r.reason ?? '')}${r.error ? ` · <span class="err">${esc(r.errorCode)}: ${esc(r.error)}</span>` : ''}
  <details><summary>descriptor</summary><pre>${esc(r.desc ?? '')}</pre></details></figcaption>
</figure>`;
}

function html(meta, pages) {
  const ok = pages.filter((p) => !p.skipped);
  const all = (k) => ok.reduce((a, p) => a + p.regions.filter(k).length, 0);
  const lat = ok.flatMap((p) => p.timings.latencies ?? []);
  const first = ok.map((p) => p.timings.firstHideMs).filter((x) => x !== null && x !== undefined);
  const rows = pages
    .map((p, i) => {
      if (p.skipped) return `<tr class="skip"><td>${i + 1}</td><td><a href="${esc(p.url)}">${esc(p.url)}</a></td><td colspan="7">skipped: ${esc(p.skipped)}</td></tr>`;
      const c = (k) => p.regions.filter(k).length;
      return `<tr><td>${i + 1}</td><td><a href="#p${i}">${esc(p.url)}</a></td><td>${c(() => true)}</td><td>${c((r) => r.asked)}</td><td>${c((r) => r.action === 'hide')}</td><td>${c((r) => r.action === 'unsure')}</td><td>${c((r) => r.status === 'failed')}</td><td>${p.timings.firstHideMs ?? '–'}</td><td>${(p.timings.settleMs / 1000).toFixed(1)}${p.timings.settled ? '' : ' (not settled)'}</td></tr>`;
    })
    .join('\n');
  const sections = pages
    .map((p, i) => {
      if (p.skipped) return '';
      const st = p.state ?? {};
      return `<section id="p${i}">
<h2>${i + 1}. ${esc(p.title || p.url)}</h2>
<p class="meta"><a href="${esc(p.url)}">${esc(p.url)}</a> · HTTP ${esc(p.status)}${p.consent ? ` · audit clicked consent “${esc(p.consent)}”` : ''} · phase ${esc(st.phase)} · ${p.regions.length} regions, ${p.regions.filter((r) => r.asked).length} sent to the model · first hide ${p.timings.firstHideMs ?? '–'} ms after “Hide ads” · settled in ${(p.timings.settleMs / 1000).toFixed(1)} s${st.limited ? ' · <b>live budget reached</b>' : ''}${st.error ? ` · <span class="err">${esc(st.errorCode)}: ${esc(st.error)}</span>` : ''}</p>
${p.media ? `<p class="meta">video check: ${esc(JSON.stringify(p.media))}</p>` : ''}
${p.errors.length ? `<details><summary>${p.errors.length} page/script errors</summary><pre>${esc(p.errors.join('\n'))}</pre></details>` : ''}
<h3>Would hide (${p.hides.length})</h3>
<div class="grid">${p.hides.map((r) => card(r, 'hide')).join('') || '<p class="muted">nothing</p>'}</div>
<h3>Sample of kept regions</h3>
<div class="grid">${p.kept.map((r) => card(r, r.action === 'unsure' ? 'unsure' : 'keep')).join('') || '<p class="muted">none</p>'}</div>
</section>`;
    })
    .join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Winnow audit</title>
<style>
:root{--bg:#f6f7f6;--fg:#1d2321;--muted:#5d6763;--card:#fff;--line:#d9dedb;--hide:#b3261e;--unsure:#8a5a00;--keep:#2f6b4f}
@media (prefers-color-scheme:dark){:root{--bg:#141716;--fg:#e8ecea;--muted:#a3aca8;--card:#1d2120;--line:#333a37;--hide:#ff8a80;--unsure:#f2c063;--keep:#8fd3b0}}
body{margin:0;padding:16px;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,sans-serif}
h1{font-size:20px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 4px;border-top:1px solid var(--line);padding-top:16px}h3{font-size:14px;margin:14px 0 6px}
.meta,.muted{color:var(--muted)}table{border-collapse:collapse;width:100%;background:var(--card)}td,th{border:1px solid var(--line);padding:4px 6px;text-align:left;vertical-align:top}
tr.skip td{color:var(--muted)}a{color:inherit}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
.card{margin:0;background:var(--card);border:1px solid var(--line);border-left:4px solid var(--keep);border-radius:6px;overflow:hidden}
.card.hide{border-left-color:var(--hide)}.card.unsure{border-left-color:var(--unsure)}
.card img{display:block;max-width:100%;max-height:260px;margin:0 auto;background:#fff}
.nocrop{padding:20px;color:var(--muted)}figcaption{padding:8px;font-size:12.5px}pre{white-space:pre-wrap;font-size:11.5px;margin:4px 0 0}
.err{color:var(--hide)}.summary b{font-size:16px}
</style></head><body>
<h1>Winnow real-site audit</h1>
<p class="meta">${esc(meta.when)} · model ${esc(meta.model)} at ${esc(meta.base)} · request deadline ${meta.timeoutMs} ms · highlight-only, “Hide ads” pressed after load, page scrolled · ${esc(meta.serverNote)}</p>
<p class="summary"><b>${ok.length}</b> pages audited, <b>${pages.length - ok.length}</b> skipped · <b>${all((r) => r.action === 'hide')}</b> would-hide regions · ${all((r) => r.action === 'unsure')} unsure · ${all((r) => r.asked)} of ${all(() => true)} regions sent to the model · ${all((r) => r.status === 'failed')} failed (${all((r) => r.errorCode === 'timeout')} timeouts) · first hide p50 ${pct(first, 0.5) ?? '–'} ms (n=${first.length}) · visible→verdict p50 ${pct(lat, 0.5) ?? '–'} ms p95 ${pct(lat, 0.95) ?? '–'} ms</p>
<table><thead><tr><th>#</th><th>page</th><th>regions</th><th>asked</th><th>would hide</th><th>unsure</th><th>failed</th><th>first hide ms</th><th>settle s</th></tr></thead><tbody>
${rows}
</tbody></table>
${sections}
</body></html>`;
}

async function main() {
  const listFile = positional[0] ?? path.join(root, 'audit/urls.txt');
  const urls = (await readFile(listFile, 'utf8'))
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  const key = await apiKey();
  const model = BACKEND === 'builtin' ? '' : await pickModel(key);
  // Is the server busy? A 2-token request takes ~0.1–0.3 s on an idle server.
  const t = Date.now();
  if (model) await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Say OK' }], max_tokens: 2, chat_template_kwargs: { enable_thinking: false } }),
  }).catch(() => {});
  const pingMs = Date.now() - t;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = path.join(root, 'audit-results', stamp);
  await mkdir(outDir, { recursive: true });
  const launch = async () => {
    // Headless with a realistic identity (UA without "HeadlessChrome", client hints, locale,
    // timezone, DPR): sites serve it what they serve a person. `--plain` turns that off;
    // `--headed` is opt-in only (a visible window steals focus on macOS).
    const a = await launchWithExtension({ headless: flags.headed !== 'true', realistic: flags.plain !== 'true' });
    await configure(a.sw, { schema: 2, mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: true, debug: true, labelLog: false, threshold: 0.7, backend: { kind: BACKEND === 'server' ? 'server' : 'builtin', hybrid: BACKEND === 'hybrid', server: { baseUrl: BASE, model, timeoutMs: TIMEOUT_MS } } }, key);
    return a;
  };
  let app = await launch();
  const pages = [];
  const label = BACKEND === 'builtin' ? 'built-in' : BACKEND === 'hybrid' ? `built-in + ${model} when unsure` : model;
  const meta = { when: new Date().toISOString(), backend: BACKEND, model: label, base: BASE, timeoutMs: TIMEOUT_MS, serverNote: model ? `2-token ping ${pingMs} ms before the run (idle ≈ 100–300 ms)` : 'no server' };
  // Written after every page, so a crash never loses the run.
  const save = async () => {
    await writeFile(path.join(outDir, 'report.json'), JSON.stringify({ meta, pages }, null, 2));
    await writeFile(path.join(outDir, 'report.html'), html(meta, pages));
  };
  try {
    for (const [i, url] of urls.entries()) {
      process.stdout.write(`[${i + 1}/${urls.length}] ${url} … `);
      let rec;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          rec = await auditPage(app, url, outDir, i);
          break;
        } catch (e) {
          // The browser went away (a page crashed it): start a fresh one and try once more.
          await app.close().catch(() => {});
          app = await launch();
          rec = { url, status: null, skipped: `browser crashed (${String(e.message ?? e).split('\n')[0].slice(0, 80)})`, title: '', regions: [], kept: [], hides: [], timings: {}, state: null, media: null, errors: [] };
        }
      }
      pages.push(rec);
      if (rec.skipped) console.log(`skipped: ${rec.skipped}`);
      else console.log(`${rec.regions.length} regions, ${rec.regions.filter((r) => r.asked).length} asked, ${rec.hides.length} would hide, ${rec.regions.filter((r) => r.status === 'failed').length} failed, first hide ${rec.timings.firstHideMs ?? '–'} ms`);
      await save();
    }
  } finally {
    await app.close().catch(() => {});
  }
  const pingAfter = Date.now();
  if (model) await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Say OK' }], max_tokens: 2, chat_template_kwargs: { enable_thinking: false } }),
  }).catch(() => {});
  if (model) meta.serverNote = `2-token ping ${pingMs} ms before, ${Date.now() - pingAfter} ms after (idle ≈ 100–300 ms)`;
  await save();
  console.log(`\nreport: ${path.relative(root, path.join(outDir, 'report.html'))}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
