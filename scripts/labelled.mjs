// Live labelled-unit recall: does Winnow remove the paid units a page itself labels as paid?
//
//   npm run labelled                          # the default list in audit/labelled.txt
//   npm run labelled -- my-urls.txt           # your own list (one URL per line, # comments)
//   npm run labelled -- --headed              # opt-in only: a headed window steals focus on macOS
//   npm run labelled -- --dist .build-r3      # measure another build
//   npm run labelled -- --only amazon         # only URLs containing this text
//   npm run labelled -- list.txt --oracle-only # count labelled units only; Winnow never runs
//
// For each page, in a throwaway Playwright Chromium profile (never your own browser):
//   1. load the page with Winnow in manual mode (nothing runs yet), accept a consent prompt unless --no-consent,
//      scroll through so lazy content loads;
//   2. a deliberately simple, independent TEST-ONLY ORACLE (below, in this file; it shares no
//      code or vocabulary with the extension) marks every visibly labelled paid unit: a short
//      visible element whose whole text is a disclosure ("Sponsored", "Anzeige", "Ad"…), and
//      the unit it belongs to (the repeated card, result or block that holds that label and no
//      other). It also notes up to three unlabelled look-alike neighbours of each unit;
//   3. press "Hide ads" (as the popup does), scroll 20 steps, wait until the scan settles;
//   4. report per page: labelled units present, wholly hidden, partly hidden, still visible;
//      organic neighbours hidden (should be 0); other hides (not in any labelled unit);
//      and, for each missed unit, which Winnow layer lost it (not discovered / never-hide
//      rule / model unsure or keep / part of a larger region), from the debug dump.
//
// --context-crops also records a wider pre-scan row where the proposal stays in place.
// Output: labelled-results/<stamp>/report.html (before crops of every unit with its result,
// crops of every other hide) and report.json. The oracle is greedier than the product on
// purpose: it never hides anything, so a false label only lowers the measured recall.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configure, launchWithExtension, runOnTabId, tabIdForPage } from '../tests/harness.mjs';
import { captureUnitContext } from './debug/labelled-context.mjs';
import { serializeDescriptor } from '../src/shared/descriptor.ts';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const flags = {};
const BOOL_FLAGS = new Set(['headless', 'headed', 'keep-dump', 'plain', 'oracle-only', 'no-consent', 'context-crops']);
const positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) {
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--') || BOOL_FLAGS.has(a.slice(2))) flags[a.slice(2)] = 'true';
    else {
      flags[a.slice(2)] = next;
      i++;
    }
  } else positional.push(a);
}
// Headless by default (Chromium's new headless mode runs the full browser, extensions included),
// with a normal browser identity (tests/harness.mjs, `realistic`). `--headed` is an explicit
// opt-in: on macOS a headed window comes to the front and takes focus from whoever is working.
const HEADLESS = flags.headed !== 'true';
const DIST = flags.dist ? path.resolve(flags.dist) : undefined;
const SCROLL_STEPS = Number(flags.steps ?? 20);
const MAX_CROPS = Number(flags['max-crops'] ?? 40);
const CHALLENGE = /just a moment|attention required|access denied|are you a robot|verify you are human|captcha|request blocked|pardon our interruption|unusual traffic|bot detection|robot check|sorry, we just need to make sure|service unavailable|bots use duckduckgo|complete the following challenge/i;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * The oracle, run inside the page. Independent of src/: its own vocabulary and its own idea of
 * a unit. Greedy on purpose (it includes words the product treats as ambiguous), but it only
 * counts text a person can see, and never link, button, navigation or footer text.
 */
function oracle() {
  const WORDS = [
    'sponsored', 'sponsored ad', 'sponsored ads', 'sponsored result', 'sponsored results', 'sponsored products', 'sponsored product', 'sponsored listing', 'sponsored content', 'sponsored post', 'sponsored story', 'sponsored stories', 'sponsored links', 'sponsored link',
    'promoted', 'promoted post', 'promoted content', 'promoted listing',
    'ad', 'ads', 'advertisement', 'advertorial', 'paid content', 'paid post', 'paid partnership', 'partner content', 'in partnership with', 'brought to you by', 'presented by',
    'anzeige', 'anzeigen', 'gesponsert', 'werbung', 'sponsorisé', 'sponsorisée', 'sponsorise', 'publicité', 'contenu sponsorisé', 'contenu partenaire', 'en partenariat avec',
    'patrocinado', 'patrocinada', 'patrocinados', 'publicidad', 'anuncio', 'contenido patrocinado', 'sponsorizzato', 'sponsorizzata', 'sponsorizzati', 'pubblicità', 'contenuto sponsorizzato',
    'gesponsord', 'advertentie', 'sponsorowane', 'sponsorowany', 'reklama', 'artykuł sponsorowany', 'materiał partnera', 'materiał promocyjny', 'sponsrad', 'annons',
    'スポンサー', 'スポンサー広告', '広告', 'pr', '[pr]', '赞助', '广告', '광고', 'реклама',
  ];
  const SET = new Set(WORDS);
  const norm = (t) => t.replace(/\s+/g, ' ').trim().toLowerCase().replace(/^[\s([{"'«‹·•|]+|[\s)\]}"'»›·•|:.!]+$/g, '');
  const isDisclosure = (t) => {
    const n = norm(t);
    if (!n || n.length > 40) return false;
    if (SET.has(n)) return true;
    // "Sponsored · Acme", "Ad · acme.com", "Anzeige | Acme"
    const parts = n.split(/\s*[·•|]\s*|\s+-\s+/);
    if (parts.length > 1 && parts.some((p) => SET.has(norm(p)))) return true;
    return /^(sponsored|promoted|presented|brought to you|paid for|gesponsert|sponsorisé|patrocinado|sponsorizzato) by\b/.test(n);
  };
  const visible = (el) => {
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 4 && r.height >= 4;
  };
  // Link text that leads to another page, navigation and footers never count. A label on a
  // control that goes nowhere ("Sponsored ⓘ" opening an ad-info popover) does.
  const realLink = (el) => {
    const a = el.closest('a[href]');
    const h = a ? (a.getAttribute('href') || '').trim() : '';
    return !!h && !/^(javascript:|#)/i.test(h);
  };
  const excluded = (el) => realLink(el) || !!el.closest('nav, [role=navigation], [role=menu], [role=menubar], footer, [role=contentinfo], select, option, label, [role=tab], [role=tablist], h1');
  const pseudo = (el) => {
    let s = '';
    for (const w of ['::before', '::after']) {
      const c = getComputedStyle(el, w).content;
      if (c && c !== 'none' && c !== 'normal') for (const m of c.matchAll(/"((?:[^"\\]|\\.)*)"/g)) s += m[1];
    }
    return s;
  };
  // 1. label elements
  const labels = [];
  const all = document.body.querySelectorAll('*');
  for (const el of all) {
    if (el.closest('winnow-overlay') || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName)) continue;
    let text = null;
    if (el.childElementCount === 0) text = el.textContent;
    else if (el.childElementCount <= 6 && [...el.children].every((c) => c.childElementCount === 0 && !c.matches('img, svg, iframe')) && (el.textContent ?? '').length <= 40) text = el.textContent;
    let hit = text !== null && isDisclosure(text);
    if (!hit && el.childElementCount <= 2) {
      const p = pseudo(el);
      if (p && isDisclosure(p) && !(el.textContent ?? '').trim()) hit = true;
    }
    if (!hit) continue;
    // A label made of several leaves is found at the parent; skip its single-leaf children.
    if (labels.some((l) => l.contains(el))) continue;
    if (excluded(el) || !visible(el)) continue;
    labels.push(el);
  }
  // Drop labels inside other labels' elements (already handled) and labels inside frames' owners.
  // 2. unit of each label: climb until the box is a repeated item, or the parent holds another label.
  const shape = (e) => `${e.tagName}`;
  const area = (r) => r.width * r.height;
  const vh = innerHeight;
  const units = new Map();
  const similar = (cur, r) =>
    [...(cur.parentElement?.children ?? [])].filter((s) => {
      if (s === cur || shape(s) !== shape(cur)) return false;
      const sr = s.getBoundingClientRect();
      if (sr.width <= 0 || Math.abs(sr.width - r.width) > Math.max(24, r.width * 0.25)) return false;
      if (sr.height < 40 || Math.max(sr.height, r.height) > 2 * Math.min(sr.height, r.height) + 10) return false;
      return !!s.querySelector('a[href], img, picture') || s.matches('a[href]');
    });
  const unitOf = (lab) => {
    let cur = lab;
    let best = null;
    // The largest box that holds this label and no other, under a screen high, not past an
    // item of a real list (four or more look-alikes: cards in a grid, results in a list).
    for (let i = 0; i < 25; i++) {
      const p = cur.parentElement;
      if (!p || p === document.body || p === document.documentElement) break;
      const pr = p.getBoundingClientRect();
      if (pr.height > vh * 0.8 || pr.width > innerWidth * 0.97) break;
      if (labels.some((l) => l !== lab && p.contains(l) && !lab.contains(l) && !l.contains(lab))) break;
      cur = p;
      const r = cur.getBoundingClientRect();
      const substantial = r.width >= 100 && r.height >= 40 && (cur.querySelector('a[href], img, picture, iframe, video') || (cur.textContent ?? '').trim().length > 40);
      if (!substantial) continue;
      best = cur;
      // A repeated item: two or more siblings of the same tag, a similar size (rows inside one
      // card differ in height) and their own link or picture.
      if (similar(cur, r).length >= 3) break;
    }
    return best;
  };
  let n = 0;
  for (const lab of labels) {
    const u = unitOf(lab);
    if (!u) continue;
    const r = u.getBoundingClientRect();
    if (area(r) < 4000) continue;
    if (units.has(u)) continue;
    // A unit inside another unit: keep the outer one.
    if ([...units.keys()].some((o) => o.contains(u))) continue;
    for (const o of [...units.keys()]) if (u.contains(o)) units.delete(o);
    units.set(u, lab);
  }
  const out = [];
  for (const [u, lab] of units) {
    const id = n++;
    u.setAttribute('data-wl-unit', String(id));
    const r = u.getBoundingClientRect();
    // Unlabelled look-alike neighbours: the organic items the unit sits among.
    const neigh = [];
    for (const s of similar(u, r)) {
      if (neigh.length >= 3) break;
      if (s.hasAttribute('data-wl-unit') || labels.some((l) => s.contains(l)) || !visible(s)) continue;
      // A text-less block beside the unit in the same parent is part of the same item (a
      // product card's picture next to its text column), not an organic neighbour.
      if (!(s.innerText ?? '').trim() && s.parentElement?.contains(u)) continue;
      s.setAttribute('data-wl-neigh', `${id}`);
      neigh.push((s.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 80));
    }
    out.push({
      id,
      label: (lab.textContent || pseudo(lab)).replace(/\s+/g, ' ').trim().slice(0, 40),
      text: (u.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 140),
      rect: { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height },
      neighbours: neigh.length,
    });
  }
  return out;
}

/** After the scan: the state of every marked unit and neighbour, and the extension's other hides. */
function assess() {
  const hiddenByWinnow = (el) => !!el.closest('[data-winnow="hide"], [data-winnow="hold"]');
  const gone = (el) => {
    if (!el.isConnected) return 'removed';
    if (hiddenByWinnow(el)) return 'hidden';
    if (!el.checkVisibility({ visibilityProperty: true })) return 'invisible';
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return 'invisible';
    return null;
  };
  const units = [];
  for (const u of document.querySelectorAll('[data-wl-unit]')) {
    const id = Number(u.getAttribute('data-wl-unit'));
    const g = gone(u);
    // Partly hidden: something inside the unit was hidden, but the unit (and its label) is still on screen.
    const inner = [...u.querySelectorAll('[data-winnow="hide"], [data-winnow="hold"]')];
    // Which tracked Winnow regions relate to this unit (debug dump indices).
    const rel = [];
    const self = u.closest('[data-winnow-dump]');
    if (self) rel.push({ i: Number(self.getAttribute('data-winnow-dump')), how: self === u ? 'same' : 'outer' });
    for (const d of u.querySelectorAll('[data-winnow-dump]')) rel.push({ i: Number(d.getAttribute('data-winnow-dump')), how: 'inner' });
    units.push({ id, state: g ?? (inner.length ? 'partly' : 'visible'), rel: rel.slice(0, 8) });
  }
  const neigh = [];
  for (const s of document.querySelectorAll('[data-wl-neigh]')) {
    const g = gone(s);
    const r = s.getBoundingClientRect();
    const h = s.closest('[data-winnow="hide"], [data-winnow="hold"]');
    neigh.push({
      unit: Number(s.getAttribute('data-wl-neigh')),
      state: g ?? 'visible',
      text: (s.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 100),
      rect: { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height },
      // For a hidden neighbour: what it is, and whether the hide that took it also holds its unit.
      ...(g === 'hidden' ? { html: s.outerHTML.slice(0, 300), withUnit: !!h?.querySelector(`[data-wl-unit="${s.getAttribute('data-wl-neigh')}"]`) } : {}),
    });
  }
  // Every Winnow hide that is neither a labelled unit, inside one, nor around one.
  const other = [];
  for (const h of document.querySelectorAll('[data-winnow="hide"], [data-winnow="hold"]')) {
    if (h.closest('[data-wl-unit]') || h.querySelector('[data-wl-unit]')) continue;
    other.push({ dump: h.hasAttribute('data-winnow-dump') ? Number(h.getAttribute('data-winnow-dump')) : null, neighbour: h.hasAttribute('data-wl-neigh') || !!h.querySelector('[data-wl-neigh]') });
  }
  // Hides that contain a labelled unit AND organic neighbours (a whole section): flag them.
  const wide = [];
  for (const h of document.querySelectorAll('[data-winnow="hide"], [data-winnow="hold"]')) {
    if (h.querySelector('[data-wl-unit]') && h.querySelector('[data-wl-neigh]')) wide.push(h.hasAttribute('data-winnow-dump') ? Number(h.getAttribute('data-winnow-dump')) : null);
  }
  return { units, neigh, other, wide };
}

async function acceptConsent(page) {
  const ACCEPT = /^\s*(accept( all)?( cookies)?|accept and continue|agree( and (continue|close|proceed))?|i agree|i accept|allow( all)?( cookies)?|got it|ok(ay)?|yes,? i agree|continue|alle akzeptieren|akzeptieren( und weiter)?|zustimmen|einverstanden|tout accepter|accepter( et continuer| et fermer)?|j'accepte|aceptar( todo| todas)?|acepto|accetta( tutto| tutti)?|accetto|accepteren|alles accepteren|akceptuj(ę)?( wszystko)?|zaakceptuj( wszystko)?|przejdź do serwisu|godkänn|acceptera alla|aceitar( tudo)?|同意する|すべて同意|ok, got it)\s*$/i;
  let clicked = null;
  for (let round = 0; round < 2; round++) {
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
          clicked = hit;
          await page.waitForTimeout(1200);
          break;
        }
      } catch {}
    }
    if (!clicked) break;
  }
  return clicked;
}

async function scroll(page, steps) {
  const vh = page.viewportSize()?.height ?? 900;
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, Math.round(vh * 0.8)).catch(() => {});
    await page.waitForTimeout(350);
  }
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  await page.waitForTimeout(400);
}

async function getState(sw, tabId) {
  return sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }).catch(() => null), tabId);
}

async function settle(sw, tabId, max = 30000) {
  const t0 = Date.now();
  let quiet = 0;
  let last = '';
  while (Date.now() - t0 < max) {
    const s = await getState(sw, tabId);
    const sig = JSON.stringify(s && { p: s.phase, j: s.judged, c: s.candidates, h: s.hidden });
    if (s && s.phase !== 'scanning' && sig === last) {
      if (!quiet) quiet = Date.now();
      if (Date.now() - quiet > 2000) return s;
    } else quiet = 0;
    last = sig;
    await new Promise((r) => setTimeout(r, 300));
  }
  return getState(sw, tabId);
}

async function shot(page, rect, file) {
  const docH = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => 0);
  const clip = { x: Math.max(0, rect.x), y: Math.max(0, rect.y), width: Math.min(rect.w, 1360 - Math.max(0, rect.x)), height: Math.min(rect.h, 600) };
  if (clip.width < 4 || clip.height < 4 || clip.y > docH) return false;
  try {
    await page.evaluate((y) => window.scrollTo(0, Math.max(0, y - 150)), clip.y);
    await page.waitForTimeout(200);
    const now = await page.evaluate(() => scrollY);
    await page.screenshot({ path: file, clip: { ...clip, y: clip.y - now }, timeout: 8000 });
    return true;
  } catch {
    return false;
  }
}

/** Which Winnow layer lost a unit that stayed visible. */
function diagnose(u, dump) {
  if (!u.rel.length) return { layer: 'not discovered', detail: '' };
  const rs = u.rel.map((x) => ({ ...x, r: dump[x.i] })).filter((x) => x.r);
  const pick = rs.find((x) => x.how === 'same') ?? rs.find((x) => x.how === 'outer') ?? rs[0];
  if (!pick) return { layer: 'not discovered', detail: '' };
  const r = pick.r;
  const d = r.decision;
  let where = `${pick.how === 'same' ? 'unit' : pick.how === 'outer' ? 'larger region' : 'fragment'} ${r.desc?.tag ?? ''} ${Math.round(r.rect?.w ?? 0)}x${Math.round(r.rect?.h ?? 0)}`;
  where += r.unitTrace ? ` [${r.unitTrace}]` : '';
  if (!d) return { layer: r.status === 'new' ? 'not yet judged' : 'no decision', detail: `${where} (${r.kind}, ${r.status})` };
  if (/^F\d+/.test(d.rule)) return { layer: 'never-hide rule', detail: `${where}: ${d.rule} ${d.reason}` };
  if (d.rule === 'no-evidence') return { layer: 'no evidence', detail: `${where}: ${d.reason}` };
  if (d.action === 'hide') return { layer: 'hidden fragment only', detail: `${where}: ${d.reason}` };
  return { layer: d.action === 'unsure' ? 'model unsure' : 'model keep', detail: `${where}: ${d.reason} (p=${r.verdict?.pAd ?? r.verdict?.p ?? '?'})` };
}

async function measurePage(app, url, outDir, idx) {
  const page = await app.context.newPage();
  const consoleLines = [];
  if (flags['keep-dump']) page.on('console', (m) => consoleLines.push(`${Date.now()} ${m.type()} ${m.text().slice(0, 300)}`));
  const rec = { url, status: null, skipped: null, title: '', consent: null, units: [], neighbours: [], other: [], wide: [], state: null, errors: [] };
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
    const body = await page.evaluate(() => (document.body?.innerText ?? '').slice(0, 800)).catch(() => '');
    if ((rec.status && rec.status >= 400) || CHALLENGE.test(rec.title) || (body.length < 600 && CHALLENGE.test(body))) {
      rec.skipped = `HTTP ${rec.status}${CHALLENGE.test(rec.title + body) ? ' (bot challenge)' : ''}`;
      return rec;
    }
    rec.consent = flags['no-consent'] === 'true' ? null : await acceptConsent(page);
    await scroll(page, Math.min(SCROLL_STEPS, 12));
    // 2. oracle
    const units = await page.evaluate(oracle);
    await mkdir(path.join(outDir, 'crops'), { recursive: true });
    for (const u of units.slice(0, MAX_CROPS)) {
      const f = `crops/p${idx}-u${u.id}.jpg`;
      u.crop = (await shot(page, u.rect, path.join(outDir, f))) ? f : null;
      // Opt-in only. Additional pictures take time and can change page timing.
      // A missing or moving proposal must not silently acquire a neighbour's picture.
      if (flags['context-crops'] === 'true') {
        const file = `crops/p${idx}-u${u.id}-context.jpg`;
        u.context = await captureUnitContext(page, u, path.join(outDir, file)).catch(() => ({status:'unavailable'}));
        if (u.context.status === 'captured') u.context.file = file;
      }
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(outDir, `crops/p${idx}-before.jpg`), quality: 60, type: 'jpeg' }).catch(() => {});
    // --oracle-only: count the labelled units and stop (used to choose pages for a list without
    // looking at how Winnow does on them).
    if (flags['oracle-only'] === 'true') {
      rec.units = units.map((u) => ({ ...u, state: 'not run' }));
      return rec;
    }
    // 3. run
    const tabId = await tabIdForPage(app.sw, page);
    if (tabId < 0) return ((rec.skipped = 'no unique tab for page'), rec);
    rec.tabVerified = true;
    const t0 = await page.evaluate(() => performance.now());
    const ran = await runOnTabId(app.sw, tabId);
    if (!ran) {
      rec.skipped = 'extension could not run on this tab';
      return rec;
    }
    await page.waitForTimeout(600);
    await scroll(page, SCROLL_STEPS);
    rec.state = await settle(app.sw, tabId);
    const fh = await page.evaluate(() => document.documentElement.getAttribute('data-winnow-first-hide')).catch(() => null);
    rec.firstHideMs = fh === null ? null : Math.round(Number(fh) - t0);
    await page.screenshot({ path: path.join(outDir, `crops/p${idx}-after.jpg`), quality: 60, type: 'jpeg' }).catch(() => {});
    const dump = await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }).catch(() => null), tabId);
    if (!Array.isArray(dump)) return ((rec.skipped = 'missing extension dump'), rec);
    if (flags['keep-dump']) {
      await writeFile(path.join(outDir, `p${idx}-dump.json`), JSON.stringify(dump));
      await writeFile(path.join(outDir, `p${idx}-console.txt`), consoleLines.filter((l) => l.includes('winnow')).join('\n'));
    }
    const res = await page.evaluate(assess);
    const byId = new Map(res.units.map((u) => [u.id, u]));
    rec.units = units.map((u) => {
      const a = byId.get(u.id) ?? { state: 'removed', rel: [] };
      const out = { ...u, state: a.state };
      if (a.state === 'visible' || a.state === 'partly') {
        out.diag = diagnose(a, dump);
        const pick = a.rel.find((x) => x.how === 'same') ?? a.rel.find((x) => x.how === 'outer') ?? a.rel[0];
        const r = pick && dump[pick.i];
        if (r?.desc) out.desc = serializeDescriptor('r', r.desc);
      }
      return out;
    });
    rec.neighbours = res.neigh;
    rec.wide = res.wide;
    // Reveal hidden regions (outlines off) so other hides can be cropped where they are.
    let dump2 = dump;
    if (res.other.length) {
      await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'reveal', on: true }, { frameId: 0 }).catch(() => null), tabId);
      await page.waitForTimeout(500);
      await page.evaluate(() => document.querySelector('winnow-overlay')?.setAttribute('style', 'display:none!important')).catch(() => {});
      dump2 = (await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }).catch(() => null), tabId)) ?? dump;
    }
    for (const [k, o] of res.other.entries()) {
      const r = o.dump !== null ? dump2[o.dump] : null;
      const item = { neighbour: o.neighbour, reason: r?.decision?.reason ?? '', rule: r?.decision?.rule ?? '', desc: r?.desc ? serializeDescriptor('r', r.desc) : '' };
      if (r && k < MAX_CROPS) {
        // Crop the hidden region by revealing it briefly (outline-free).
        const f = `crops/p${idx}-o${k}.jpg`;
        item.crop = (await shot(page, r.rect, path.join(outDir, f))) ? f : null;
      }
      rec.other.push(item);
    }
  } catch (e) {
    rec.skipped = 'measurement failed';
    rec.errors.push(String(e.message ?? e).split('\n')[0].slice(0, 200));
  } finally {
    await page.close().catch(() => {});
  }
  return rec;
}

function category(url) {
  if (/amazon\.|ebay\.|etsy\.|walmart\.|target\.com|bol\.com|allegro\.|otto\.de|cdiscount|mercadolibre|rakuten|zalando|argos|currys|bestbuy|newegg|aliexpress|idealo|kelkoo|shopping/i.test(url)) return 'shop';
  if (/bing\.com|duckduckgo|google\.|yahoo\.com\/search|search\.|ecosia|qwant|startpage|brave\.com\/search|yandex|baidu/i.test(url)) return 'search';
  return 'publisher';
}

function summarise(pages) {
  const ok = pages.filter((p) => !p.skipped);
  const tot = { pages: ok.length, units: 0, hidden: 0, partly: 0, visible: 0, gone: 0, neighbours: 0, neighHidden: 0, other: 0, otherNeighbour: 0, wide: 0 };
  const byCat = {};
  const layers = {};
  for (const p of ok) {
    const c = (byCat[category(p.url)] ??= { pages: 0, units: 0, hidden: 0 });
    c.pages++;
    for (const u of p.units) {
      tot.units++;
      c.units++;
      // A unit the page itself removed or collapsed (a rotating carousel, a re-rendered feed)
      // is not Winnow's doing: it is left out of the count and reported apart.
      if (u.state === 'removed' || u.state === 'invisible') {
        tot.units--;
        c.units--;
        tot.gone++;
        continue;
      }
      if (u.state === 'hidden') {
        tot.hidden++;
        c.hidden++;
      } else if (u.state === 'partly') tot.partly++;
      else tot.visible++;
      if (u.diag) layers[u.diag.layer] = (layers[u.diag.layer] ?? 0) + 1;
    }
    tot.neighbours += p.neighbours.length;
    tot.neighHidden += p.neighbours.filter((n) => n.state !== 'visible').length;
    tot.other += p.other.length;
    tot.otherNeighbour += p.other.filter((o) => o.neighbour).length;
    tot.wide += p.wide.length;
  }
  return { tot, byCat, layers, ci: bootstrap(ok) };
}

/**
 * 95% interval for the share of labelled units hidden, by a bootstrap over pages (2,000 draws,
 * fixed seed): units on one page are not independent, so pages are resampled whole.
 */
function bootstrap(pages) {
  const per = pages
    .map((p) => {
      const us = p.units.filter((u) => u.state !== 'removed' && u.state !== 'invisible');
      return { n: us.length, h: us.filter((u) => u.state === 'hidden').length };
    })
    .filter((x) => x.n > 0);
  if (!per.length) return null;
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const draws = [];
  for (let i = 0; i < 2000; i++) {
    let n = 0;
    let h = 0;
    for (let j = 0; j < per.length; j++) {
      const x = per[Math.floor(rnd() * per.length)];
      n += x.n;
      h += x.h;
    }
    draws.push(h / n);
  }
  draws.sort((a, b) => a - b);
  return { lo: draws[Math.floor(0.025 * draws.length)], hi: draws[Math.floor(0.975 * draws.length)], pages: per.length };
}

function html(meta, pages) {
  const s = summarise(pages);
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '–');
  const rows = pages
    .map((p, i) => {
      if (p.skipped) return `<tr class="skip"><td>${i + 1}</td><td>${esc(p.url)}</td><td colspan="7">skipped: ${esc(p.skipped)}</td></tr>`;
      const h = p.units.filter((u) => ['hidden', 'removed', 'invisible'].includes(u.state)).length;
      return `<tr><td>${i + 1}</td><td><a href="#p${i}">${esc(p.url)}</a></td><td>${p.units.length}</td><td>${h}</td><td>${p.units.filter((u) => u.state === 'partly').length}</td><td>${p.units.filter((u) => u.state === 'visible').length}</td><td>${p.neighbours.filter((n) => n.state !== 'visible').length} / ${p.neighbours.length}</td><td>${p.other.length}</td><td>${p.firstHideMs ?? '–'}</td></tr>`;
    })
    .join('\n');
  const tone = (st) => (['hidden', 'removed', 'invisible'].includes(st) ? 'ok' : st === 'partly' ? 'part' : 'miss');
  const sections = pages
    .map((p, i) => {
      if (p.skipped) return '';
      return `<section id="p${i}"><h2>${i + 1}. ${esc(p.title || p.url)}</h2>
<p class="meta"><a href="${esc(p.url)}">${esc(p.url)}</a> · HTTP ${esc(p.status)}${p.consent ? ` · consent “${esc(p.consent)}”` : ''} · ${p.state?.hidden ?? '–'} hidden by Winnow · first hide ${p.firstHideMs ?? '–'} ms${p.errors.length ? ` · <span class="err">${esc(p.errors.join('; '))}</span>` : ''}</p>
<div class="pair"><figure><img src="crops/p${i}-before.jpg" alt=""><figcaption>before (top of page)</figcaption></figure><figure><img src="crops/p${i}-after.jpg" alt=""><figcaption>after</figcaption></figure></div>
<h3>Labelled units (${p.units.length})</h3><div class="grid">${p.units
        .map(
          (u) => `<figure class="card ${tone(u.state)}">${u.crop ? `<img src="${esc(u.crop)}" loading="lazy" alt="">` : '<div class="nocrop">no crop</div>'}<figcaption><b>${esc(u.state)}</b>${u.context?.file ? ` · <a href="${esc(u.context.file)}">See surrounding row</a>` : u.context ? ` · Row ${esc(u.context.status)}` : ''} · label “${esc(u.label)}” · ${esc(u.text.slice(0, 90))}${u.diag ? `<br><span class="err">${esc(u.diag.layer)}</span> ${esc(u.diag.detail)}` : ''}${u.desc ? `<details><summary>descriptor</summary><pre>${esc(u.desc)}</pre></details>` : ''}</figcaption></figure>`,
        )
        .join('')}</div>
${p.neighbours.some((n) => n.state !== 'visible') ? `<p class="err">Organic neighbours hidden: ${p.neighbours.filter((n) => n.state !== 'visible').map((n) => esc(n.text)).join(' · ')}</p>` : ''}
<h3>Other hides (${p.other.length}) — not a labelled unit; inspect each</h3><div class="grid">${p.other.map((o) => `<figure class="card ${o.neighbour ? 'miss' : 'other'}">${o.crop ? `<img src="${esc(o.crop)}" loading="lazy" alt="">` : '<div class="nocrop">no crop</div>'}<figcaption>${o.neighbour ? '<b class="err">organic neighbour</b> · ' : ''}<code>${esc(o.rule)}</code> ${esc(o.reason)}<details><summary>descriptor</summary><pre>${esc(o.desc)}</pre></details></figcaption></figure>`).join('') || '<p class="muted">none</p>'}</div></section>`;
    })
    .join('\n');
  const cats = Object.entries(s.byCat)
    .map(([k, v]) => `${k}: ${v.hidden}/${v.units} (${pct(v.hidden, v.units)}) on ${v.pages} pages`)
    .join(' · ');
  const layers = Object.entries(s.layers)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${esc(k)} ${v}`)
    .join(' · ');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Labelled-unit recall</title>
<style>
:root{--bg:#f6f7f6;--fg:#1d2321;--muted:#5d6763;--card:#fff;--line:#d9dedb;--miss:#b3261e;--part:#8a5a00;--ok:#2f6b4f;--other:#4a5bb3}
@media (prefers-color-scheme:dark){:root{--bg:#141716;--fg:#e8ecea;--muted:#a3aca8;--card:#1d2120;--line:#333a37;--miss:#ff8a80;--part:#f2c063;--ok:#8fd3b0;--other:#9fb0ff}}
body{margin:0;padding:16px;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,sans-serif}
h1{font-size:20px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 4px;border-top:1px solid var(--line);padding-top:16px}h3{font-size:14px;margin:14px 0 6px}
.meta,.muted{color:var(--muted)}table{border-collapse:collapse;width:100%;background:var(--card)}td,th{border:1px solid var(--line);padding:4px 6px;text-align:left}
tr.skip td{color:var(--muted)}a{color:inherit}.err{color:var(--miss)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}.pair img{width:100%}.pair figure{margin:0}
.card{margin:0;background:var(--card);border:1px solid var(--line);border-left:4px solid var(--ok);border-radius:6px;overflow:hidden}
.card.miss{border-left-color:var(--miss)}.card.part{border-left-color:var(--part)}.card.other{border-left-color:var(--other)}
.card img{display:block;max-width:100%;max-height:240px;margin:0 auto;background:#fff}.nocrop{padding:20px;color:var(--muted)}
figcaption{padding:8px;font-size:12.5px}pre{white-space:pre-wrap;font-size:11.5px;margin:4px 0 0}
</style></head><body>
<h1>Labelled-unit recall</h1>
<p class="meta">${esc(meta.when)} · build ${esc(meta.dist)} · ${esc(meta.list)} · ${meta.headless ? 'headless' : 'headed'} Chromium, throwaway profile · manual mode, “Hide ads”, ${meta.steps} scroll steps</p>
<p><b>${s.tot.hidden} of ${s.tot.units}</b> labelled units wholly hidden (${pct(s.tot.hidden, s.tot.units)}) on ${s.tot.pages} pages · ${s.tot.partly} partly · ${s.tot.visible} visible · organic neighbours hidden <b>${s.tot.neighHidden}</b> of ${s.tot.neighbours} · other hides ${s.tot.other} (${s.tot.otherNeighbour} on a neighbour) · section-wide hides ${s.tot.wide}</p>
<p class="meta">By category: ${esc(cats)}</p><p class="meta">Where the misses were lost: ${layers || '–'}</p>
<table><thead><tr><th>#</th><th>page</th><th>labelled</th><th>hidden</th><th>partly</th><th>visible</th><th>neighbours hidden</th><th>other hides</th><th>first hide ms</th></tr></thead><tbody>${rows}</tbody></table>
${sections}</body></html>`;
}

async function main() {
  // Positional arguments are URLs or list files (one URL a line); none means the default list.
  let urls = [];
  for (const a of positional.length ? positional : [path.join(root, 'audit/labelled.txt')]) {
    if (/^https?:\/\//.test(a)) urls.push(a);
    else
      urls.push(
        ...(await readFile(a, 'utf8'))
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('#')),
      );
  }
  if (flags.only) urls = urls.filter((u) => u.includes(flags.only));
  // --shard k/n: every n-th URL from the k-th (1-based), to run several processes side by side.
  if (flags.shard) {
    const [k, n] = flags.shard.split('/').map(Number);
    urls = urls.filter((_, i) => i % n === k - 1);
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = path.join(root, 'labelled-results', flags.out ?? stamp);
  await mkdir(outDir, { recursive: true });
  const launch = async () => {
    // Pages are loaded the way a person's browser gets them (a normal browser identity, no automation switch, an
    // ordinary locale): search engines and shops serve fewer paid units to automation.
    const a = await launchWithExtension({ headless: HEADLESS, realistic: flags.plain !== 'true', ...(DIST ? { dist: DIST } : {}) });
    await configure(a.sw, { schema: 2, mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: false, debug: true, labelLog: false, backend: { kind: 'builtin', hybrid: false } });
    return a;
  };
  let app = await launch();
  const pages = [];
  const meta = { when: new Date().toISOString(), dist: path.relative(root, DIST ?? path.join(root, 'dist')) || 'dist', list: (positional.length ? positional : ['audit/labelled.txt']).map((a) => (/^https?:/.test(a) ? a : path.relative(root, path.resolve(a)))).join(' '), headless: HEADLESS, steps: SCROLL_STEPS };
  if (flags['context-crops'] === 'true') meta.contextCrops = true;
  const save = async () => {
    await writeFile(path.join(outDir, 'report.json'), JSON.stringify({ meta, summary: summarise(pages), pages }, null, 2));
    await writeFile(path.join(outDir, 'report.html'), html(meta, pages));
  };
  try {
    for (const [i, url] of urls.entries()) {
      process.stdout.write(`[${i + 1}/${urls.length}] ${url} … `);
      let rec;
      try {
        // A page that never settles (money.pl in round 6) must not stall the run.
        let timer;
        rec = await Promise.race([measurePage(app, url, outDir, i), new Promise((_, no) => (timer = setTimeout(() => no(new Error('page timed out after 240 s')), 240000)))]).finally(() => clearTimeout(timer));
      } catch (e) {
        await app.close().catch(() => {});
        app = await launch();
        rec = { url, skipped: `browser crashed (${String(e.message ?? e).slice(0, 80)})`, units: [], neighbours: [], other: [], wide: [], errors: [] };
      }
      pages.push(rec);
      if (rec.skipped) console.log(`skipped: ${rec.skipped}`);
      else {
        const h = rec.units.filter((u) => u.state === 'hidden').length;
        const gone = rec.units.filter((u) => ['removed', 'invisible'].includes(u.state)).length;
        console.log(`${rec.units.length - gone} labelled${gone ? ` (+${gone} the page removed itself)` : ''}, ${h} hidden, ${rec.units.filter((u) => u.state === 'partly').length} partly; neighbours hidden ${rec.neighbours.filter((n) => n.state !== 'visible').length}/${rec.neighbours.length}; other hides ${rec.other.length}`);
      }
      await save();
    }
  } finally {
    await app.close().catch(() => {});
  }
  const s = summarise(pages);
  console.log(`\n${s.tot.hidden}/${s.tot.units} labelled units hidden (${s.tot.gone} more removed by the page itself, not counted); partly ${s.tot.partly}; neighbours hidden ${s.tot.neighHidden}/${s.tot.neighbours}; other hides ${s.tot.other}`);
  if (s.ci) console.log(`95% interval (bootstrap over ${s.ci.pages} pages with labelled units): ${(s.ci.lo * 100).toFixed(1)}–${(s.ci.hi * 100).toFixed(1)}%`);
  console.log('by category', JSON.stringify(s.byCat));
  console.log('misses by layer', JSON.stringify(s.layers));
  console.log(`report: ${path.relative(root, path.join(outDir, 'report.html'))}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
