#!/usr/bin/env node
// Negative-control run: real pages where ad words are ordinary content (reference works,
// dictionaries, documentation, forums, rate cards, sports tables) or front pages whose ad
// slots sit among the site's own stories. Every region Winnow hides here is a WRONG-HIDE
// CANDIDATE to look at by hand.
//
//   npm run control                              # audit/control-words.txt, both modes
//   npm run control -- audit/control-main.txt    # another list
//   npm run control -- --mode auto|audit         # one mode only
//   npm run control -- --adfree [train|test|all] # the ad-free corpus (audit/adfree, round 6): every
//                                                # hide outside audit/adfree/allow.json is wrong
//
//   auto   the shipped default: automatic mode, hides applied (what a person sees)
//   audit  highlight-only after "Hide ads" (what the audit tool would show)
//
// Always headless with a realistic browser identity; never signs in or submits a form.
// Pages answering 4xx/5xx or a bot challenge are listed as not measurable.
// Output: eval-results/control-<list>-<mode>.json and a summary on stdout.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { configure, launchWithExtension, runOnTabId, scrollThrough, tabIdForPage, waitForQuiet } from '../tests/harness.mjs';

const argv = process.argv.slice(2);
const flags = {};
const files = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) {
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) flags[a.slice(2)] = 'true';
    else (flags[a.slice(2)] = next), i++;
  } else files.push(a);
}
if (flags.adfree) {
  // The ad-free corpus: real pages from sites that carry no ads, whose content uses the label
  // words (scripts/adfree-urls.mjs). Runs scripts/corpus.mjs (automatic mode, crops of hides)
  // and counts hides not on the allow-list of true sponsor units.
  const { spawnSync } = await import('node:child_process');
  const which = flags.adfree === 'true' ? 'test' : flags.adfree;
  const out = `control-adfree-${which}`;
  const args = ['scripts/corpus.mjs', `audit/adfree/${which}.txt`, '--out', out, '--crops', 'hides', '--conc', flags.conc ?? '5'];
  if (flags.resume) args.push('--resume');
  if (process.env.WINNOW_DIST) args.push('--dist', process.env.WINNOW_DIST);
  const r = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (r.status) process.exit(r.status);
  let units = [];
  try {
    units = JSON.parse(await readFile('audit/adfree/allow.json', 'utf8')).units ?? [];
  } catch {
    /* no allow-list */
  }
  const allowed = (url, h) => units.some((u) => new RegExp(u.urlRe).test(url) && new RegExp(u.textRe).test(h.text ?? '') && (!u.rule || u.rule === h.rule) && (!u.maxW || h.w <= u.maxW));
  let allowedN = 0;
  const pages = (await readFile(`corpus-results/${out}/pages.jsonl`, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
  let hides = 0;
  let measured = 0;
  const rows = [];
  for (const p of pages) {
    if (p.skipped) continue;
    measured++;
    for (const h of p.hides) {
      if (allowed(p.url, h)) {
        allowedN++;
        continue;
      }
      hides++;
      rows.push(`  ${p.url}  ${h.rule}  ${h.label?.text ?? '-'}  ${h.w}×${h.h}  ${(h.text ?? '').slice(0, 60)}  crops/${h.crop ?? '-'}`);
    }
  }
  console.log(`\nad-free ${which}: ${measured} pages measured, ${pages.length - measured} not measurable, ${hides} wrong hide(s), ${allowedN} true sponsor unit(s) on the allow-list`);
  for (const r of rows) console.log(r);
  process.exit(hides ? 1 : 0);
}
const LIST = files[0] ?? 'audit/control-words.txt';
const MODES = flags.mode ? [flags.mode] : ['auto', 'audit'];
const CHALLENGE = /just a moment|attention required|access denied|are you a robot|verify you are human|captcha|request blocked|pardon our interruption|unusual traffic|bot detection|forbidden|service unavailable/i;

const urls = (await readFile(LIST, 'utf8')).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

async function one(app, url, mode) {
  const page = await app.context.newPage();
  const rec = { url, skipped: null, hides: [] };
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
    const body = await page.evaluate(() => (document.body?.innerText ?? '').slice(0, 600)).catch(() => '');
    if (status >= 400) return ((rec.skipped = `HTTP ${status}`), rec);
    if (CHALLENGE.test(title) || (body.length < 400 && CHALLENGE.test(body))) return ((rec.skipped = 'bot challenge'), rec);
    const tabId = await tabIdForPage(app.sw, page);
    if (tabId < 0) return ((rec.skipped = 'no unique tab for page'), rec);
    rec.tabVerified = true;
    if (mode === 'audit' && !(await runOnTabId(app.sw, tabId))) return ((rec.skipped = 'extension could not run'), rec);
    await scrollThrough(page, 200);
    await waitForQuiet(app.sw, tabId, { quietMs: 1500, timeoutMs: 60000 }).catch(() => {});
    const dump = await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }).catch(() => null), tabId);
    if (!Array.isArray(dump)) return ((rec.skipped = 'missing extension dump'), rec);
    rec.hides = dump
      .filter((r) => r.decision?.action === 'hide')
      .map((r) => ({ rule: r.decision.rule, reason: r.decision.reason, tag: r.desc?.tag, w: r.desc?.w, h: r.desc?.h, label: r.desc?.label?.text ?? null, placement: r.desc?.facts?.placement ?? null, text: (r.desc?.text ?? '').slice(0, 140) }));
    if (mode === 'auto') rec.applied = await page.evaluate(() => document.querySelectorAll('[data-winnow="hide"],[data-winnow="hold"]').length).catch(() => null);
  } finally {
    await page.close().catch(() => {});
  }
  return rec;
}

await mkdir('eval-results', { recursive: true });
const base = path.basename(LIST, '.txt');
for (const mode of MODES) {
  const app = await launchWithExtension({ headless: true, realistic: flags.plain !== 'true' });
  await configure(app.sw, mode === 'auto' ? { mode: 'auto', highlightOnly: false, debug: true } : { mode: 'manual', highlightOnly: true, debug: true });
  const pages = [];
  for (const url of urls) {
    const rec = await one(app, url, mode).catch((e) => ({ url, skipped: `error ${String(e.message).slice(0, 80)}`, hides: [] }));
    pages.push(rec);
    const tag = rec.skipped ? `not measurable: ${rec.skipped}` : `${rec.hides.length} hide(s)`;
    console.log(`[${mode}] ${url}  ${tag}`);
    for (const h of rec.hides) console.log(`    CANDIDATE ${h.rule} ${h.tag} ${h.w}x${h.h} label=${h.label ?? '-'} placement=${h.placement ?? '-'} "${h.text}"`);
  }
  await app.close().catch(() => {});
  const measured = pages.filter((p) => !p.skipped);
  const n = measured.reduce((s, p) => s + p.hides.length, 0);
  const out = path.join('eval-results', `control-${base}-${mode}.json`);
  await writeFile(out, JSON.stringify({ when: new Date().toISOString(), list: LIST, mode, measured: measured.length, skipped: pages.length - measured.length, candidates: n, pages }, null, 2));
  console.log(`\n[${mode}] ${measured.length} pages measured, ${pages.length - measured.length} not measurable, ${n} wrong-hide candidate(s) → ${out}\n`);
}
