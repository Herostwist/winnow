// End-to-end evaluation: the built-in model, and models on a real model server.
//
//   npm run eval                                   # builtin, plus every model the server lists
//   npm run eval -- --models builtin --set own     # no server discovery or credentials
//   npm run eval -- --models builtin,Qwen3.5-4B-4bit,hybrid:Qwen3.5-4B-4bit
//                                                  # builtin = the shipped model (no server);
//                                                  # <model> = server only; hybrid:<model> = builtin,
//                                                  # asking <model> about the regions it is unsure of
//   npm run eval -- --fixtures news,feed --runs 2
//   npm run eval -- --set own|thirdparty|thirdparty2|heldout|all   # default all; the sets are reported separately
//
// Sets: own = developer-written fixtures; thirdparty = the independent reviewer's fixtures (round 1);
// thirdparty2 = the round-2 reviewer's adversarial pages (fixtures/thirdparty2), run with real
// hiding and scored on the DOM: an ad counts as hidden when it or an ancestor is hidden or all
// its core content (frames, images, links, players, controls) is; a "neg" block is a wrong hide
// when the same holds for it;
// heldout = real-site regions from sites (and two whole languages) never trained on, scored
// against the teacher model's labels (training/eval/heldout.mjs; needs training/data).
//   npm run eval -- --timeout 20000                 # per-request deadline; default = the shipping default
//
// Environment:
//   WINNOW_BASE_URL  (default http://127.0.0.1:8000/v1)
//   WINNOW_API_KEY   API key, if the server needs one. If unset and ~/.omlx/settings.json
//                    exists, its auth.api_key is used (read at runtime, never written anywhere).
//
// The extension runs in highlight-only + debug mode so regions keep their geometry
// and expose candidates/verdicts as attributes; ground truth comes from gt
// attributes in the fixtures (which the extension never reads).
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFixtureServer } from '../fixtures/server.mjs';
import { configure, launchWithExtension, scrollThrough, tabIdFor, waitForQuiet } from '../tests/harness.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]?.startsWith('--') ? 'true' : (all[i + 1] ?? 'true')]] : acc), []),
);
const BASE = process.env.WINNOW_BASE_URL || 'http://127.0.0.1:8000/v1';
const THRESHOLD = Number(args.threshold ?? 0.7);
const RUNS = Number(args.runs ?? 1);
const HEADLESS = args.headed !== 'true';
// Shipping default (src/shared/settings.ts). Evaluating with a longer deadline than users get
// would hide timeouts; a request that runs out of time is counted as a timeout, not a verdict.
const TIMEOUT_MS = Number(args.timeout ?? 20000);

export const FIXTURES = [
  { name: 'news', host: 'dailyherald.test', file: 'news.html' },
  { name: 'blog', host: 'pebbleblog.test', file: 'blog.html' },
  { name: 'search', host: 'findit.test', file: 'search.html' },
  { name: 'feed', host: 'chatterbox.test', file: 'feed.html' },
  { name: 'shop', host: 'marketsquare.test', file: 'shop.html' },
  { name: 'video', host: 'streamline.test', file: 'video.html' },
  { name: 'spa', host: 'tidewater.test', file: 'spa.html', navigate: 'a[data-route=science]' },
  // Written by the developer later than the pages above. They are NOT a held-out set: the
  // developer has seen how Winnow does on them and changed code since. (Round 1 called them
  // held-out; that was wrong.) The independent set is the third-party one below.
  { name: 'recipe', host: 'saltandember.test', file: 'heldout/recipe.html' },
  { name: 'forum', host: 'tinkerboard.test', file: 'heldout/forum.html' },
  { name: 'tageblatt', host: 'tageblatt.test', file: 'heldout/tageblatt.html' },
  { name: 'injection', host: 'quietnews.test', file: 'heldout/injection.html' },
].map((f) => ({ ...f, set: 'own' }));

/** Pages written by an independent reviewer (fixtures/thirdparty/pages.json). Reported separately. */
export async function thirdPartyFixtures() {
  const j = JSON.parse(await readFile(path.join(root, 'fixtures/thirdparty/pages.json'), 'utf8'));
  return j.pages.map((p) => ({ ...p, set: 'thirdparty' }));
}

/** The round-2 reviewer's adversarial pages (fixtures/thirdparty2/pages.json). Reported separately. */
export async function thirdParty2Fixtures() {
  const j = JSON.parse(await readFile(path.join(root, 'fixtures/thirdparty2/pages.json'), 'utf8'));
  return j.pages.map((p) => ({ ...p, set: 'thirdparty2' }));
}

async function apiKey() {
  if (process.env.WINNOW_API_KEY !== undefined) return process.env.WINNOW_API_KEY;
  try {
    const s = JSON.parse(await readFile(path.join(os.homedir(), '.omlx/settings.json'), 'utf8'));
    return s?.auth?.api_key ?? '';
  } catch {
    return '';
  }
}

async function listModels(key) {
  const res = await fetch(`${BASE}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {} });
  if (!res.ok) throw new Error(`GET /models → HTTP ${res.status}`);
  return (await res.json()).data.map((m) => m.id);
}

async function warm(model, key) {
  const t = Date.now();
  await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Say OK' }], max_tokens: 4, chat_template_kwargs: { enable_thinking: false } }),
  });
  return Date.now() - t;
}

/** Runs in the page: ground truth with document-space rects, plus debug timing attributes. */
function collectPage() {
  const rect = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
  };
  const gt = [...document.querySelectorAll('[gt]')].map((el) => ({ label: el.getAttribute("gt"), name: el.getAttribute("gt-name"), r: rect(el) }));
  let lat = [];
  try {
    lat = JSON.parse(document.documentElement.getAttribute('data-winnow-latency') || '[]');
  } catch {}
  const fh = document.documentElement.getAttribute('data-winnow-first-hide');
  return { gt, lat, firstHide: fh === null ? null : Number(fh) };
}

/** The extension's own view of the page (debug-only `dump` message): every region with its decision. */
async function dump(sw, tabId) {
  return sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }), tabId);
}

async function collect(page, sw, tabId) {
  const p = await page.evaluate(collectPage);
  const regions = (await dump(sw, tabId)) ?? [];
  return {
    ...p,
    cands: regions.map((r) => ({
      kind: r.kind,
      r: r.rect,
      status: r.status,
      action: r.decision?.action ?? null,
      rule: r.decision?.rule ?? null,
      reason: r.decision?.reason ?? null,
      verdict: r.verdict?.verdict ?? null,
      p: r.verdict?.p ?? null,
      errorCode: r.status === 'failed' ? (r.errorCode ?? 'error') : null,
    })),
  };
}

/**
 * Runs in the page (real hiding, not highlight-only): ground truth scored on the DOM, through
 * open shadow roots. Same rule as the reviewer's own runner and tests/e2e/thirdparty2.spec.ts.
 */
export function collectDom() {
  const deepAll = (root, sel, acc = []) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.matches(sel)) acc.push(el);
      if (el.shadowRoot) deepAll(el.shadowRoot, sel, acc);
    }
    return acc;
  };
  const within = (el, sel) => deepAll(el, sel).concat(el.shadowRoot ? deepAll(el.shadowRoot, sel) : []);
  const up = (n) => n.parentElement || (n.getRootNode() instanceof ShadowRoot ? n.getRootNode().host : null);
  const isHid = (n) => ['hide', 'hold'].includes(n.getAttribute('data-winnow'));
  const CORE = 'iframe, img, a[href], video, audio, input, button, select, textarea';
  const hiddenRegions = deepAll(document, '[data-winnow=hide],[data-winnow=hold]');
  const rows = deepAll(document, '[gt]').map((el) => {
    let by = null;
    for (let n = el; n; n = up(n)) if (isHid(n)) { by = n === el ? 'self' : 'ancestor'; break; }
    const core = within(el, CORE);
    const coreHidden = core.length > 0 && core.every((c) => { for (let n = c; n && n !== el; n = up(n)) if (isHid(n)) return true; return false; });
    let cand = null;
    for (let n = el; n && !cand; n = up(n)) if (n.hasAttribute('data-winnow-cand')) cand = n;
    cand ??= within(el, '[data-winnow-cand]')[0] ?? null;
    return {
      label: el.getAttribute('gt'),
      name: el.getAttribute('x-name') ?? el.getAttribute('gt-name') ?? el.tagName.toLowerCase(),
      hidden: !!by || coreHidden,
      by: by ?? (coreHidden ? 'core content' : null),
      cand: !!cand,
      verdict: cand?.getAttribute('data-winnow-verdict') ?? null,
      // hidden regions that make this block hidden (for counting wrong regions)
      culprits: hiddenRegions.map((h, i) => [h, i]).filter(([h]) => h === el || h.contains(el) || (el.contains(h) && coreHidden) || (el.shadowRoot?.contains(h) && coreHidden)).map(([, i]) => i),
    };
  });
  let lat = [];
  try {
    lat = JSON.parse(document.documentElement.getAttribute('data-winnow-latency') || '[]');
  } catch {}
  const fh = document.documentElement.getAttribute('data-winnow-first-hide');
  return { rows, hides: hiddenRegions.length, lat, firstHide: fh === null ? null : Number(fh) };
}

/** Score a collectDom() snapshot (plus the extension's dump for status counts). */
export function scoreDom(snap, regions) {
  const ads = snap.rows.filter((r) => r.label === 'ad');
  const negs = snap.rows.filter((r) => r.label === 'neg');
  const hit = ads.filter((a) => a.hidden);
  const wrong = negs.filter((n) => n.hidden);
  const wrongRegions = new Set(wrong.flatMap((n) => n.culprits));
  const failed = regions.filter((c) => c.status === 'failed');
  return {
    ads: ads.length,
    candidates: regions.length,
    candidateRecall: ads.length ? ads.filter((a) => a.cand).length / ads.length : 1,
    hides: snap.hides,
    correctHides: snap.hides - wrongRegions.size,
    precision: snap.hides ? (snap.hides - wrongRegions.size) / snap.hides : 1,
    e2eRecall: ads.length ? hit.length / ads.length : 1,
    hardNegativeHides: wrong.length,
    unsure: regions.filter((c) => c.decision?.action === 'unsure').length,
    timeouts: failed.filter((c) => c.errorCode === 'timeout').length,
    errors: failed.filter((c) => c.errorCode !== 'timeout').length,
    errorCodes: [...new Set(failed.map((c) => c.errorCode ?? 'error'))],
    pending: regions.filter((c) => ['queued', 'sent', 'new'].includes(c.status)).length,
    firstHideMs: snap.firstHide,
    negs: negs.length,
    hiddenAds: hit.length,
    missedCandidates: ads.filter((a) => !a.cand).map((a) => a.name),
    missedHides: ads.filter((a) => a.cand && !a.hidden).map((a) => `${a.name}${a.verdict ? ` [${a.verdict}]` : ''}`),
    wrongHides: wrong.map((n) => `${n.name} (${n.by}${n.verdict ? `, ${n.verdict}` : ''})`),
    negHides: wrong.map((n) => n.name),
    latencies: snap.lat,
  };
}

const area = (r) => Math.max(0, r.w) * Math.max(0, r.h);
function overlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
/** Same region? IoU ≥ 0.5, or one tightly inside the other (≥ 50% of the outer). */
export function sameRegion(a, b) {
  const o = overlap(a, b);
  if (!o) return false;
  const iou = o / (area(a) + area(b) - o);
  return iou >= 0.5 || o / Math.max(area(a), area(b)) >= 0.5;
}
/** Would hiding `hide` remove a meaningful part of `neg`? */
function hurts(hide, neg) {
  const o = overlap(hide, neg);
  return o > 0 && (o / area(neg) >= 0.3 || o / area(hide) >= 0.5);
}

function score(snapshot) {
  const ads = snapshot.gt.filter((g) => g.label === 'ad');
  const negs = snapshot.gt.filter((g) => g.label === 'neg');
  const hides = snapshot.cands.filter((c) => c.action === 'hide');
  const candHit = ads.filter((a) => snapshot.cands.some((c) => sameRegion(c.r, a.r)));
  const hideHit = ads.filter((a) => hides.some((c) => sameRegion(c.r, a.r)));
  const correctHides = hides.filter((c) => ads.some((a) => sameRegion(c.r, a.r)));
  const wrongHides = hides.filter((c) => !ads.some((a) => sameRegion(c.r, a.r)));
  const negHides = negs.filter((n) => hides.some((c) => hurts(c.r, n.r) && !ads.some((a) => sameRegion(c.r, a.r))));
  const failed = snapshot.cands.filter((c) => c.status === 'failed');
  const pending = snapshot.cands.filter((c) => c.status === 'queued' || c.status === 'sent' || c.status === 'new');
  // Ads whose region could not be judged (timeout/error) — not a model miss, an availability miss.
  const adFailed = ads.filter((a) => !hideHit.includes(a) && failed.some((c) => sameRegion(c.r, a.r)));
  return {
    ads: ads.length,
    candidates: snapshot.cands.length,
    candidateRecall: ads.length ? candHit.length / ads.length : 1,
    hides: hides.length,
    correctHides: correctHides.length,
    precision: hides.length ? correctHides.length / hides.length : 1,
    e2eRecall: ads.length ? hideHit.length / ads.length : 1,
    hardNegativeHides: negHides.length,
    unsure: snapshot.cands.filter((c) => c.action === 'unsure').length,
    timeouts: failed.filter((c) => c.errorCode === 'timeout').length,
    errors: failed.filter((c) => c.errorCode !== 'timeout').length,
    errorCodes: [...new Set(failed.map((c) => c.errorCode))],
    pending: pending.length,
    firstHideMs: snapshot.firstHide,
    missedCandidates: ads.filter((a) => !candHit.includes(a)).map((a) => a.name),
    missedHides: ads
      .filter((a) => candHit.includes(a) && !hideHit.includes(a))
      .map((a) => {
        const c = snapshot.cands.find((x) => sameRegion(x.r, a.r));
        return `${a.name}${adFailed.includes(a) ? ' [FAILED: ' + c?.errorCode + ']' : c ? ` [${c.action ?? c.status}${c.rule ? ' ' + c.rule : ''}]` : ''}`;
      }),
    wrongHides: wrongHides.map((c) => {
      const n = negs.find((g) => hurts(c.r, g.r));
      return `${c.kind}${n ? `→${n.name}` : ''} (${c.rule}: ${c.reason})`;
    }),
    negHides: negHides.map((n) => n.name),
    latencies: snapshot.lat,
  };
}

const pct = (values, q) => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
};
const f1 = (x) => (x === null || x === undefined ? '–' : `${(x * 100).toFixed(1)}%`);
const ms = (x) => (x === null ? '–' : `${Math.round(x)}`);

/** "builtin" | "<server model>" | "hybrid:<server model>" → the backend settings to test. */
function backendFor(config) {
  if (config === 'builtin') return { kind: 'builtin', hybrid: false, server: { baseUrl: BASE, model: '', timeoutMs: TIMEOUT_MS } };
  const hybrid = config.startsWith('hybrid:');
  const model = hybrid ? config.slice(7) : config;
  return { kind: hybrid ? 'builtin' : 'server', hybrid, server: { baseUrl: BASE, model, timeoutMs: TIMEOUT_MS } };
}

async function evalModel(model, key, port, fixtures, { realHide = false } = {}) {
  // mapAll: the third-party pages use real-looking hostnames, resolved to the fixture server.
  const batchMs = [];
  let app = null;
  let page = null;
  const open = async () => {
    app = await launchWithExtension({ headless: HEADLESS, mapAll: true });
    await configure(app.sw, { schema: 2, mode: 'auto', debug: true, highlightOnly: !realHide, threshold: THRESHOLD, labelLog: false, backend: backendFor(model) }, key);
    page = await app.context.newPage();
    page.on('console', (m) => {
      const r = /\[winnow\] batch \d+: (\d+) regions, model (\d+) ms/.exec(m.text());
      if (r) batchMs.push({ n: Number(r[1]), ms: Number(r[2]) });
    });
  };
  const runOne = async (fx, run) => {
    const out = [];
    const url = `http://${fx.host}:${port}/${fx.file}`;
    // A fresh document each time so first-hide timing starts from navigation.
    await page.goto('about:blank');
    const t0 = Date.now();
    await page.goto(url, { waitUntil: 'load' });
    const tabId = await tabIdFor(app.sw, url);
    await page.waitForTimeout(800);
    await scrollThrough(page, fx.scrollMs ?? 350);
    await waitForQuiet(app.sw, tabId, { quietMs: 1500, timeoutMs: 180000 });
    await scrollThrough(page, fx.scrollMs ?? 200);
    await waitForQuiet(app.sw, tabId, { quietMs: 1500, timeoutMs: 180000 });
    const settleMs = Date.now() - t0;
    const measure = async () => (realHide ? scoreDom(await page.evaluate(collectDom), (await dump(app.sw, tabId)) ?? []) : score(await collect(page, app.sw, tabId)));
    out.push({ fixture: fx.name, set: fx.set, run, settleMs, ...(await measure()) });
    if (fx.navigate) {
      const t1 = Date.now();
      await page.click(fx.navigate);
      await page.waitForTimeout(800);
      await scrollThrough(page, 300);
      await waitForQuiet(app.sw, tabId, { quietMs: 1500, timeoutMs: 180000 });
      out.push({ fixture: `${fx.name}:${fx.navigate.match(/=(\w+)/)?.[1] ?? 'nav'}`, set: fx.set, run, settleMs: Date.now() - t1, ...(await measure()), firstHideMs: null });
    }
    return out;
  };
  try {
    await open();
    const results = [];
    for (const fx of fixtures) {
      for (let run = 0; run < RUNS; run++) {
        try {
          results.push(...(await runOne(fx, run)));
        } catch (e) {
          // Headless Chromium occasionally dies under load (seen once in ~10 runs). Relaunch
          // and retry this fixture once; a second failure is a real failure and is thrown.
          if (!/closed|crash|disconnected/i.test(String(e?.message ?? e))) throw e;
          console.error(`  [${fx.name}] browser closed (${String(e.message).split('\n')[0]}); relaunching and retrying once`);
          await app?.close().catch(() => {});
          await open();
          results.push(...(await runOne(fx, run)));
        }
      }
    }
    return { results, batchMs };
  } finally {
    await app?.close().catch(() => {});
  }
}

function summarize(model, { results, batchMs }) {
  const sum = (k) => results.reduce((a, r) => a + r[k], 0);
  const ads = sum('ads');
  const candHits = results.reduce((a, r) => a + Math.round(r.candidateRecall * r.ads), 0);
  const hideHits = results.reduce((a, r) => a + Math.round(r.e2eRecall * r.ads), 0);
  const hides = sum('hides');
  const correct = sum('correctHides');
  const lat = results.flatMap((r) => r.latencies);
  const first = results.map((r) => r.firstHideMs).filter((x) => x !== null);
  const perMsg = batchMs.map((b) => b.ms);
  return {
    model,
    threshold: THRESHOLD,
    timeoutMs: TIMEOUT_MS,
    pages: results.length,
    ads,
    candidateRecall: ads ? candHits / ads : 1,
    precision: hides ? correct / hides : 1,
    e2eRecall: ads ? hideHits / ads : 1,
    hides,
    wrongHides: results.reduce((a, r) => a + r.wrongHides.length, 0),
    hardNegativeHides: sum('hardNegativeHides'),
    timeouts: sum('timeouts'),
    errors: sum('errors'),
    pending: sum('pending'),
    firstHideMs: { p50: pct(first, 0.5), max: first.length ? Math.max(...first) : null, n: first.length },
    visibleToVerdictMs: { p50: pct(lat, 0.5), p95: pct(lat, 0.95), n: lat.length },
    messageMs: { p50: pct(perMsg, 0.5), p95: pct(perMsg, 0.95), n: perMsg.length },
  };
}

function printTable(model, label, results) {
  console.log(`\n--- ${label} ---`);
  console.log('page             ads cand candRecall hides precision e2eRecall wrong negHit unsure t/o err  1st-hide settle(s) vis→verdict p50/p95');
  for (const r of results) {
    console.log(
      `${r.fixture.padEnd(16)} ${String(r.ads).padStart(3)} ${String(r.candidates).padStart(4)} ${f1(r.candidateRecall).padStart(10)} ${String(r.hides).padStart(5)} ${f1(r.precision).padStart(9)} ${f1(r.e2eRecall).padStart(9)} ${String(r.wrongHides.length).padStart(5)} ${String(r.hardNegativeHides).padStart(6)} ${String(r.unsure).padStart(6)} ${String(r.timeouts).padStart(3)} ${String(r.errors).padStart(3)} ${(r.firstHideMs === null ? '–' : `${r.firstHideMs}`).padStart(9)} ${(r.settleMs / 1000).toFixed(1).padStart(9)} ${ms(pct(r.latencies, 0.5))}/${ms(pct(r.latencies, 0.95))}`,
    );
    if (r.missedCandidates.length) console.log(`    missed as candidates: ${r.missedCandidates.join(', ')}`);
    if (r.missedHides.length) console.log(`    found, not hidden: ${r.missedHides.join(', ')}`);
    if (r.wrongHides.length) console.log(`    WRONG hides: ${r.wrongHides.join('; ')}`);
    if (r.errorCodes.length) console.log(`    failed regions: ${r.timeouts} timeouts, ${r.errors} other (${r.errorCodes.join(', ')})`);
    if (r.pending) console.log(`    still pending at the end: ${r.pending}`);
  }
}

/** Reviewer-2 style table: ads, hidden, missed, wrong hides per page. */
function printDomCounts(results) {
  console.log('\npage                ads hidden missed  negs wrong');
  let t = [0, 0, 0, 0];
  for (const r of results) {
    console.log(`${r.fixture.padEnd(18)} ${String(r.ads).padStart(4)} ${String(r.hiddenAds).padStart(6)} ${String(r.ads - r.hiddenAds).padStart(6)} ${String(r.negs).padStart(5)} ${String(r.hardNegativeHides).padStart(5)}`);
    t = [t[0] + r.ads, t[1] + r.hiddenAds, t[2] + r.negs, t[3] + r.hardNegativeHides];
  }
  console.log(`${'total'.padEnd(18)} ${String(t[0]).padStart(4)} ${String(t[1]).padStart(6)} ${String(t[0] - t[1]).padStart(6)} ${String(t[2]).padStart(5)} ${String(t[3]).padStart(5)}`);
}

function printSummary(label, s) {
  console.log(
    `${label.padEnd(12)} candidate recall ${f1(s.candidateRecall)} · hide precision ${f1(s.precision)} (${s.hides} hides, ${s.wrongHides} wrong) · e2e recall ${f1(s.e2eRecall)} of ${s.ads} ads · hard-negative hits ${s.hardNegativeHides} · timeouts ${s.timeouts} · errors ${s.errors} · first hide p50 ${ms(s.firstHideMs.p50)} ms (max ${ms(s.firstHideMs.max)}) · visible→verdict p50 ${ms(s.visibleToVerdictMs.p50)} p95 ${ms(s.visibleToVerdictMs.p95)} ms`,
  );
}

async function heldout(config) {
  const { spawnSync } = await import('node:child_process');
  const { existsSync } = await import('node:fs');
  if (!existsSync(path.join(root, 'training', 'data', 'dataset.jsonl'))) {
    console.log('held-out real sites: skipped (no training/data/dataset.jsonl; see docs/TRAINING.md)');
    return null;
  }
  const extra = config === 'builtin' ? [] : config.startsWith('hybrid:') ? ['--server', config.slice(7), '--hybrid'] : ['--server', config];
  console.log(`\n--- held-out real sites vs teacher labels: ${config} ---`);
  const r = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', path.join(root, 'training', 'eval', 'heldout.mjs'), ...extra], { stdio: 'inherit', env: { ...process.env, WINNOW_BASE_URL: BASE } });
  return r.status === 0;
}

async function main() {
  const requested = args.models ? args.models.split(',') : null;
  // An explicit built-in evaluation works without a server or its credentials.
  let key = '';
  let available = [];
  if (!requested || requested.some(model => model !== 'builtin')) {
    key = await apiKey();
    try {
      available = await listModels(key);
    } catch (e) {
      console.warn(`model server at ${BASE} not reachable (${e.message}); evaluating the built-in model only`);
    }
  }
  const configs = requested ?? ['builtin', ...available];
  const set = args.set ?? 'all'; // own | thirdparty | thirdparty2 | heldout | all
  const all = [...FIXTURES, ...(await thirdPartyFixtures()), ...(await thirdParty2Fixtures())];
  const fixtures = set === 'heldout' ? [] : (args.fixtures ? all.filter((f) => args.fixtures.split(',').includes(f.name)) : all).filter((f) => set === 'all' || f.set === set);
  const server = await startFixtureServer(0);
  const port = server.address().port;
  await mkdir(path.join(root, 'eval-results'), { recursive: true });
  const summaries = [];
  try {
    for (const model of configs) {
      const serverModel = model === 'builtin' ? null : model.replace(/^hybrid:/, '');
      if (serverModel && !available.includes(serverModel)) {
        console.warn(`skipping ${model}: ${serverModel} is not listed by the server`);
        continue;
      }
      if (fixtures.length) {
        const warmMs = serverModel ? await warm(serverModel, key) : 0;
        console.log(`\n=== ${model} · ${serverModel ? `threshold ${THRESHOLD} · request deadline ${TIMEOUT_MS} ms · warm-up ${warmMs} ms` : 'no server'} ===`);
        // Highlight-only for the region-geometry sets; real hiding for reviewer-2's DOM-scored set.
        const geo = fixtures.filter((f) => f.set !== 'thirdparty2');
        const dom = fixtures.filter((f) => f.set === 'thirdparty2');
        const parts = [];
        if (geo.length) parts.push(await evalModel(model, key, port, geo));
        if (dom.length) parts.push(await evalModel(model, key, port, dom, { realHide: true }));
        const out = { results: parts.flatMap((p) => p.results), batchMs: parts.flatMap((p) => p.batchMs) };
        const bySet = {};
        for (const [setName, label] of [['own', 'own fixtures (developer-written)'], ['thirdparty', 'third-party set (independent reviewer, now known)'], ['thirdparty2', 'reviewer-2 adversarial pages (DOM-scored, real hiding)']]) {
          const sub = out.results.filter((r) => r.set === setName);
          if (!sub.length) continue;
          printTable(model, label, sub);
          if (setName === 'thirdparty2') printDomCounts(sub);
          bySet[setName] = summarize(model, { results: sub, batchMs: [] });
        }
        const s = { ...summarize(model, out), sets: bySet };
        console.log('');
        for (const [k, v] of Object.entries(bySet)) printSummary(k, v);
        console.log(`message round-trip p50 ${ms(s.messageMs.p50)} ms p95 ${ms(s.messageMs.p95)} ms (n=${s.messageMs.n})`);
        summaries.push(s);
        const file = path.join(root, 'eval-results', `${model.replace(/[^\w.-]+/g, '_')}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
        await writeFile(file, JSON.stringify({ summary: s, ...out }, null, 2));
        console.log(`details: ${path.relative(root, file)}`);
      }
      if (set === 'all' || set === 'heldout') await heldout(model);
    }
  } finally {
    server.close();
  }
  if (summaries.length > 1) {
    console.log('\nconfig                             set         precision  e2eRecall  wrong  timeouts  first-hide p50');
    for (const s of summaries) for (const [k, v] of Object.entries(s.sets)) console.log(`${s.model.padEnd(34)} ${k.padEnd(11)} ${f1(v.precision).padStart(9)}  ${f1(v.e2eRecall).padStart(9)}  ${String(v.wrongHides).padStart(5)}  ${String(v.timeouts).padStart(8)}  ${ms(v.firstHideMs.p50)} ms`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
