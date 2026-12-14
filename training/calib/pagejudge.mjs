// Round 7: end-to-end recall over every advert a judge can see on the page, including ones Winnow
// never proposed as a candidate.
//   node training/calib/pagejudge.mjs capture --dist <build> --out <dir> <url>...   (headless)
//   node training/calib/pagejudge.mjs judge --out <dir>                            (GPT-6 Luna)
// capture: each page is loaded once in a fresh headless browser with the extension in Manual
// mode (nothing runs). Up to 8 screens (1360×900) are photographed from the top, waiting 0.8 s
// on each for late adverts; then "Hide ads" is pressed, Winnow is left to finish, and the same
// screens are photographed again. Both sets come from the same page load, so the adverts are
// the same ones.
// Consent (owner's rule, 11 December; training/calib/consent.mjs): a reject choice is taken where
// offered (also one level down, behind "Manage options"); a plain accept-only banner is accepted;
// where the only ways on are accept or pay, or a consent box still covers the screen, the page is
// recorded as unusable and never photographed. Bot challenges are unusable too.
// Settling: before the first photograph the page is scrolled through once and left until its
// height and its visible frames stop changing (at most 15 s); each screen waits until the frames
// in view stop changing (0.8–4 s). The "after" set uses the same path.
//   capture ... [--conc N]   N browsers, one page each (default 1)
//   node training/calib/pagejudge.mjs report --out <dir>   recall, with a cluster bootstrap by site
// judge: Luna sees one set at a time (before, or after, never both, and in shuffled order), and
// lists each distinct advert it can see once (sticky bars repeat across screens), as MUST HIDE
// (paid third-party placement) or as an empty ad slot. Recall on a page = 1 − after / before.
// Public page content only goes to the judge; runs as training/calib/batch.mjs does (empty
// directory, read-only sandbox, hard timeout, answers cached by input hash, at most 2 calls).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../../tests/harness.mjs';
import { dismissPrompts, handleConsent, wallLeft } from './consent.mjs';

const argv = process.argv.slice(2);
const cmd = argv[0];
const opt = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d);
const OUT = opt('out');
const URLS = argv.filter((a) => /^https?:/.test(a));
fs.mkdirSync(OUT, { recursive: true });

/** Frames and ad-sized boxes in view, and the page height: a fingerprint that stops changing when adverts have settled. */
const viewPrint = (page, all) => page.evaluate((all) => {
  const vh = innerHeight;
  const parts = [document.documentElement.scrollHeight];
  for (const f of document.querySelectorAll('iframe, ins, [id*="google_ads"], [id*="div-gpt"]')) {
    const r = f.getBoundingClientRect();
    if (r.width < 50 || r.height < 30) continue;
    if (!all && (r.bottom < 0 || r.top > vh)) continue;
    parts.push(`${Math.round(r.top + scrollY)}:${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  return parts.join('|');
}, all).catch(() => '');

async function stable(page, all, minMs, maxMs) {
  const t0 = Date.now();
  let last = await viewPrint(page, all), since = Date.now();
  await page.waitForTimeout(Math.min(minMs, 400));
  while (Date.now() - t0 < maxMs) {
    await page.waitForTimeout(400);
    const now = await viewPrint(page, all);
    if (now !== last) { last = now; since = Date.now(); continue; }
    if (Date.now() - since >= minMs && Date.now() - t0 >= minMs) return true;
  }
  return false;
}

/** Scroll through once so lazy slots load, back to the top, and wait until nothing moves. */
async function settle(page) {
  const H = 900;
  const total = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => H);
  const n = Math.min(8, Math.max(1, Math.ceil(total / H)));
  for (let i = 0; i < n; i++) { await page.evaluate((y) => scrollTo(0, y), i * H).catch(() => {}); await page.waitForTimeout(600); }
  await page.evaluate(() => scrollTo(0, 0)).catch(() => {});
  return stable(page, true, 2000, 15000);
}

const CHALLENGE = /just a moment|attention required|access denied|are you a robot|verify you are human|captcha|bot verification|pardon our interruption|request blocked/i;

async function shots(page, dir, tag) {
  const H = 900;
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  const n = Math.min(8, Math.max(1, Math.ceil(total / H)));
  for (let i = 0; i < n; i++) {
    await page.evaluate((y) => scrollTo(0, y), i * H);
    await stable(page, false, 800, 4000);
    await page.screenshot({ path: path.join(dir, `${tag}-${i + 1}.jpg`), type: 'jpeg', quality: 60 });
  }
  await page.evaluate(() => scrollTo(0, 0));
  return n;
}

if (cmd === 'capture') {
  const DIST = opt('dist');
  const done = fs.existsSync(path.join(OUT, 'pages.jsonl')) ? new Set(fs.readFileSync(path.join(OUT, 'pages.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).url)) : new Set();
  const queue = [...URLS.entries()].filter(([, url]) => !done.has(url));
  const record = (o) => fs.appendFileSync(path.join(OUT, 'pages.jsonl'), JSON.stringify(o) + '\n');
  await Promise.all(Array.from({ length: Math.max(1, +opt('conc', 1)) }, async () => {
  for (let job = queue.shift(); job; job = queue.shift()) {
    const [k, url] = job;
    const id = crypto.createHash('sha1').update(url).digest('hex').slice(0, 10);
    const dir = path.join(OUT, id);
    fs.mkdirSync(dir, { recursive: true });
    const app = await launchWithExtension({ headless: true, realistic: true, dist: DIST });
    try {
      await configure(app.sw, { schema: 2, mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: false, debug: argv.includes('--boxes'), threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
      const page = await app.context.newPage();
      await page.setViewportSize({ width: 1360, height: 900 });
      const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => null);
      if (!res || res.status() >= 400) { record({ url, id, skipped: `HTTP ${res?.status() ?? 'none'}` }); continue; }
      await page.waitForTimeout(3000);
      const title = await page.title().catch(() => '');
      if (CHALLENGE.test(title)) { record({ url, id, skipped: 'bot challenge', title }); continue; }
      const consent = await handleConsent(page);
      if (consent.outcome === 'pay-wall' || consent.outcome === 'wall-left') { record({ url, id, skipped: `consent: ${consent.outcome}`, consent }); continue; }
      const prompt = await dismissPrompts(page);
      const settled = await settle(page);
      const prompt2 = await dismissPrompts(page);
      if (await wallLeft(page)) { record({ url, id, skipped: 'consent: wall-left (late)', consent }); continue; }
      const nb = await shots(page, dir, 'before');
      const tabId = await tabIdFor(app.sw, url);
      await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'run' }, { frameId: 0 }), tabId);
      await waitForQuiet(app.sw, tabId, { quietMs: 1500, timeoutMs: 60000 }).catch(() => null);
      // Scroll through once so lazy regions are judged too, then let it settle.
      await shots(page, dir, 'scan');
      await waitForQuiet(app.sw, tabId, { quietMs: 1500, timeoutMs: 30000 }).catch(() => null);
      for (const f of fs.readdirSync(dir).filter((f) => f.startsWith('scan-'))) fs.rmSync(path.join(dir, f));
      await stable(page, true, 1500, 10000);
      const na = await shots(page, dir, 'after');
      const hidden = await page.evaluate(() => document.querySelectorAll('[data-winnow="hide"],[data-winnow="hold"]').length);
      // --boxes: a third set with a numbered outline (drawn by this harness, not by Winnow) on
      // every candidate Winnow considered and left showing (none larger than half a screen: page
      // wrappers would contain everything), and Winnow's hides shown again with a green outline,
      // all in one instant, so the judge can say which adverts Winnow hid, which it proposed and
      // kept, and which it never saw, with no ad rotation between two photographs.
      let nx = 0;
      if (argv.includes('--boxes')) {
        const dump = (await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }).catch(() => null), tabId)) ?? [];
        const boxes = dump.filter((r) => (r.hidden ?? 'no') === 'no' && r.rect && r.rect.w >= 20 && r.rect.h >= 15 && r.rect.w * r.rect.h <= 0.5 * 1360 * 900).map((r, i) => ({ n: i + 1, ...r.rect, fixed: !!r.fixed }));
        fs.writeFileSync(path.join(dir, 'boxes.json'), JSON.stringify(dump.map((r) => ({ rect: r.rect, hidden: r.hidden, kind: r.kind, action: r.decision?.action ?? null, why: r.decision?.why ?? r.decision?.reason ?? null }))));
        // Same instant: Winnow's hides are shown again (its own chips hidden, so nothing on the
        // screen says "ad"), each outlined in green with a G tab; kept candidates in magenta
        // with an M tab. The judge is not told what the colours mean.
        await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'reveal', on: true }, { frameId: 0 }).catch(() => null), tabId);
        await page.waitForTimeout(1000);
        await page.evaluate((bs) => {
          const st = document.createElement('style');
          st.textContent = 'winnow-overlay{display:none!important}';
          document.documentElement.appendChild(st);
          const layer = document.createElement('div');
          layer.id = '__pj_boxes';
          layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none';
          const draw = (b, tag, colour) => {
            const d = document.createElement('div');
            d.style.cssText = `position:${b.fixed ? 'fixed' : 'absolute'};left:${b.x - (b.fixed ? scrollX : 0)}px;top:${b.y - (b.fixed ? scrollY : 0)}px;width:${b.w}px;height:${b.h}px;outline:3px dashed ${colour};outline-offset:-2px;box-sizing:border-box`;
            const t = document.createElement('span');
            t.textContent = tag;
            t.style.cssText = `position:absolute;left:0;top:0;background:${colour};color:#fff;font:bold 13px sans-serif;padding:0 4px`;
            d.appendChild(t);
            layer.appendChild(d);
          };
          for (const b of bs) draw(b, `M${b.n}`, '#ff00cc');
          let g = 0;
          for (const e of document.querySelectorAll('[data-winnow="reveal"]')) {
            const r = e.getBoundingClientRect();
            if (r.width < 10 || r.height < 10) continue;
            const fixed = getComputedStyle(e).position === 'fixed';
            draw({ x: r.left + (fixed ? 0 : scrollX), y: r.top + (fixed ? 0 : scrollY), w: r.width, h: r.height, fixed }, `G${++g}`, '#00a050');
          }
          document.body.appendChild(layer);
        }, boxes);
        await stable(page, true, 1000, 5000);
        nx = await shots(page, dir, 'boxes');
      }
      record({ url, id, before: nb, after: na, boxes: nx, hidden, consent: consent.outcome, clicked: consent.clicked, settled, ...((prompt || prompt2) ? { prompt: prompt ?? prompt2 } : {}) });
      console.log(`[${k + 1}/${URLS.length}] ${url} ${nb}/${na} screens, ${hidden} hidden`);
    } catch (e) {
      console.log(`[${k + 1}/${URLS.length}] ${url} error ${String(e).slice(0, 120)}`);
    } finally {
      await app.close();
    }
  }
  }));
}

if (cmd === 'judge') {
  const CACHE = path.resolve('.cache', 'judge-codex-page');
  const EMPTY = path.join(os.tmpdir(), 'wj-codex-page-empty');
  const TMP = path.join(os.tmpdir(), 'wj-codex-page');
  for (const d of [CACHE, EMPTY, TMP]) fs.mkdirSync(d, { recursive: true });
  if (fs.readdirSync(EMPTY).length) throw new Error('run directory is not empty');
  const run = (args) => new Promise((res, rej) => {
    const p = spawn('codex', args, { cwd: EMPTY, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    const t = setTimeout(() => p.kill('SIGKILL'), 15 * 60 * 1000);
    p.on('close', (c) => { clearTimeout(t); c === 0 ? res() : rej(new Error(`codex exit ${c}: ${err.slice(-300)}`)); });
  });
  const PROMPT = (n) => `This is a pure counting task. Do not run commands, read files or use any tool; answer from the images only.

The ${n} attached images are consecutive screens of one web page, from the top down (each screen is 900 px tall). Find every ADVERT you can see on the page and count each distinct one ONCE (a sticky bar or a fixed corner advert that appears on several screens is one advert).

An ADVERT is a paid placement by a third party: a display or video creative in an ad slot or ad frame; a sponsored, promoted or partner card, post or teaser; a recommendation vendor's block of paid links ("Around the web", "Promoted stories", "Paid content"); a paid search result or shopping ad; a sponsored product or sponsored brand group on a shop; an advertorial marked as paid ("Anzeige", "Publicidad", "Publicité", "PR"). A carousel or rail of several sponsored items under one disclosure counts as one advert.
Count separately EMPTY SLOTS: a visible box that is an unfilled ad slot (a blank area with an "Advertisement" caption, or the caption alone).
NOT adverts: the site's own promotions (subscribe, newsletter, app, own shop, own events), cookie or consent banners, paywalls, login prompts, sponsor acknowledgements on non-commercial pages, embeds (video players, maps, social posts), navigation, the site's own stories and listings. If an overlay hides most of a screen, say so in "covered".

Reply with only JSON: {"adverts":[{"screen":<1-${n}>,"what":"<a few words>"}],"empty":[{"screen":<n>,"what":"<a few words>"}],"covered":<number of screens mostly covered by an overlay>}`;
  const BOXPROMPT = (n) => PROMPT(n).replace('Reply with only JSON', `Some parts of the page carry a dashed outline, green or magenta, with a tab at its top-left corner holding a label such as G3 or M12. For every advert and every empty slot, give the label of the outline it is inside (or mostly inside), or null if it carries no outline. The outlines and their tabs are not adverts themselves.

Reply with only JSON`).replace('{"screen":<1-${n}>,"what":"<a few words>"}', '{"screen":<1-${n}>,"what":"<a few words>","box":"<label such as G3 or M12>" or null}').replace('{"screen":<n>,"what":"<a few words>"}', '{"screen":<n>,"what":"<a few words>","box":"<label>" or null}');
  async function judge(dir, tag, n) {
    const imgs = Array.from({ length: n }, (_, i) => path.join(dir, `${tag}-${i + 1}.jpg`));
    const bufs = imgs.map((f) => { const s = path.join(TMP, `${path.basename(dir)}-${path.basename(f)}`); execFileSync('sips', ['-Z', '1024', f, '--out', s], { stdio: 'ignore' }); return s; });
    const prompt = tag === 'boxes' ? BOXPROMPT(n) : PROMPT(n);
    const h = crypto.createHash('sha256').update('page-v2').update(prompt);
    for (const f of bufs) h.update(fs.readFileSync(f));
    const hash = h.digest('hex');
    const cached = path.join(CACHE, `${hash}.json`);
    if (fs.existsSync(cached)) { bufs.forEach((f) => fs.rmSync(f, { force: true })); return JSON.parse(fs.readFileSync(cached, 'utf8')); }
    const last = path.join(TMP, `${hash.slice(0, 12)}-answer.txt`);
    try {
      for (let a = 0, wait = 10000; a < 3; a++, wait *= 3) {
        try {
          await run(['exec', '-m', 'gpt-6-luna', '-c', 'model_reasoning_effort=low', '-s', 'read-only', '--skip-git-repo-check', '--ephemeral', '-o', last, '-i', ...bufs, '--', prompt]);
          const txt = fs.readFileSync(last, 'utf8');
          const o = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
          fs.writeFileSync(cached, JSON.stringify(o));
          return o;
        } catch (e) {
          console.error('retry', String(e).slice(0, 200));
          if (/usage limit|quota|insufficient|payment|billing|upgrade|subscribe|log ?in|sign ?in|not logged|unauthori[sz]ed|authenticat/i.test(String(e))) { console.error('STOPPED'); process.exit(3); }
          await new Promise((r) => setTimeout(r, wait));
        }
      }
      return null;
    } finally {
      for (const f of [...bufs, last]) fs.rmSync(f, { force: true });
    }
  }
  const pages = fs.readFileSync(path.join(OUT, 'pages.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((p) => !p.skipped);
  const outF = path.join(OUT, 'judged.jsonl');
  const done = new Set(fs.existsSync(outF) ? fs.readFileSync(outF, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).key) : []);
  // Before and after sets of different pages are interleaved, so the judge never sees one page's two sets in a row.
  const jobs = [];
  // --sets boxes,after: judge only these sets (the revealed set alone gives recall at one instant).
  const TAGS = opt('sets') ? opt('sets').split(',') : argv.includes('--boxes') ? ['before', 'after', 'boxes'] : ['before', 'after'];
  for (const p of pages) for (const tag of TAGS) if ((tag !== 'boxes' || p.boxes) && !done.has(`${p.id}:${tag}`)) jobs.push({ p, tag });
  jobs.sort((a, b) => crypto.createHash('md5').update(a.p.id + a.tag).digest('hex').localeCompare(crypto.createHash('md5').update(b.p.id + b.tag).digest('hex')));
  await Promise.all([0, 1].map(async () => {
    while (jobs.length) {
      const { p, tag } = jobs.shift();
      const o = await judge(path.join(OUT, p.id), tag, tag === 'before' ? p.before : tag === 'after' ? p.after : p.boxes);
      if (o) fs.appendFileSync(outF, JSON.stringify({ key: `${p.id}:${tag}`, url: p.url, tag, adverts: o.adverts?.length ?? 0, empty: o.empty?.length ?? 0, covered: o.covered ?? 0, raw: o }) + '\n');
      console.log(p.id, tag, o ? `${o.adverts?.length} adverts, ${o.empty?.length} empty` : 'FAILED');
    }
  }));
}

if (cmd === 'report') {
  // Usable page: captured, judged on both sets, and no set mostly covered by an overlay.
  const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const pages = read(path.join(OUT, 'pages.jsonl'));
  const judged = new Map(read(path.join(OUT, 'judged.jsonl')).map((j) => [j.key, j]));
  const why = {};
  const use = [];
  for (const p of pages) {
    const sets = ['before', 'after', 'boxes'].filter((t) => judged.has(`${p.id}:${t}`));
    const r = p.skipped ? p.skipped.replace(/ \(.*/, '') : !sets.length ? 'not judged' : sets.some((t) => judged.get(`${p.id}:${t}`).covered) ? 'covered by an overlay' : null;
    if (r) { why[r] = (why[r] ?? 0) + 1; continue; }
    const bx = judged.get(`${p.id}:boxes`);
    const boxed = bx?.raw?.adverts ?? null;
    use.push({ url: p.url, host: new URL(p.url).hostname.replace(/^www\./, ''), before: judged.get(`${p.id}:before`)?.adverts ?? null, after: judged.get(`${p.id}:after`)?.adverts ?? null, emptyBefore: judged.get(`${p.id}:before`)?.empty ?? null, emptyAfter: judged.get(`${p.id}:after`)?.empty ?? null, hiddenG: boxed ? boxed.filter((a) => /^G/i.test(String(a.box ?? ''))).length : null, keptM: boxed ? boxed.filter((a) => a.box != null && !/^G/i.test(String(a.box))).length : null, never: boxed ? boxed.filter((a) => a.box == null).length : null });
  }
  const sum = (xs, k) => xs.reduce((a, x) => a + (x[k] ?? 0), 0);
  const recall = (xs) => { xs = xs.filter((x) => x.before != null && x.after != null); const b = sum(xs, 'before'); return b ? Math.max(0, 1 - sum(xs, 'after') / b) : null; };
  // Cluster bootstrap over sites, fixed seed.
  const hosts = [...new Set(use.map((u) => u.host))];
  const by = new Map(hosts.map((h) => [h, use.filter((u) => u.host === h)]));
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const boots = [];
  for (let i = 0; i < 2000; i++) { const xs = []; for (let j = 0; j < hosts.length; j++) xs.push(...by.get(hosts[Math.floor(rnd() * hosts.length)])); const r = recall(xs); if (r != null) boots.push(r); }
  boots.sort((a, b) => a - b);
  const withBoxes = use.filter((u) => u.never != null);
  const out = {
    pages: pages.length, usable: use.length, sites: hosts.length, unusable: why,
    advertsBefore: sum(use, 'before'), advertsAfter: sum(use, 'after'), recall: recall(use),
    ci95: boots.length ? [boots[Math.floor(0.025 * boots.length)], boots[Math.floor(0.975 * boots.length)]] : null,
    emptyBefore: sum(use, 'emptyBefore'), emptyAfter: sum(use, 'emptyAfter'),
    // One instant (the revealed set): hidden (green), proposed and kept (magenta), never proposed.
    revealed: withBoxes.length ? { pages: withBoxes.length, hidden: sum(withBoxes, 'hiddenG'), keptProposed: sum(withBoxes, 'keptM'), neverProposed: sum(withBoxes, 'never'), recall: (() => { const h = sum(withBoxes, 'hiddenG'), t = h + sum(withBoxes, 'keptM') + sum(withBoxes, 'never'); return t ? h / t : null; })() } : null,
  };
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ ...out, perPage: use }, null, 1));
  console.log(JSON.stringify(out, null, 1));
}
