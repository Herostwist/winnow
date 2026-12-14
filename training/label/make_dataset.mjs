// candidates.jsonl + teacher_labels.jsonl (+ teacher_vision.jsonl) -> dataset.jsonl, split by SITE.
// A vision label (the teacher also saw the region's screenshot) replaces the text label: it was
// run on image-only regions, where the description alone can't tell a house promo from an ad.
// Whole languages held out for test: it, ja (never seen in training, not even other sites).
// Remaining sites: a fixed hash of the BRAND (amazon.de and amazon.fr are one brand) puts ~22% in
// test; the rest are dev (cross-validated by brand).
// Brands on the untouched final labelled list (audit/labelled-final.txt) are dropped entirely, so
// that list stays unseen by training. Sites marked `r4` in sites.tsv were first crawled in round 4
// and never consulted while the rules were tuned: their test rows are also scored on their own.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brandOf, FINAL_BRANDS } from './brands.mjs';
import { signature } from '../../src/shared/descriptor.ts';
const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
export const HOLDOUT_LANGS = ['it', 'ja'];
const rd = (f) => fs.readFileSync(path.join(DATA, f), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const labels = new Map(rd('teacher_labels.jsonl').map((r) => [r.uid, r]));
if (fs.existsSync(path.join(DATA, 'teacher_vision.jsonl'))) for (const r of rd('teacher_vision.jsonl')) if (labels.has(r.uid)) labels.set(r.uid, r);
// Human corrections from the spot-check (training/results/spotcheck.json) win over the teacher.
const HUMAN = path.join(path.dirname(fileURLToPath(import.meta.url)), 'human_labels.jsonl');
// Human rows carry the region's site and content signature, so they still apply after a re-crawl
// gives the same region a new uid.
const humanBySig = new Map();
if (fs.existsSync(HUMAN))
  for (const l of fs.readFileSync(HUMAN, 'utf8').trim().split('\n').filter(Boolean)) {
    const r = JSON.parse(l);
    if (r.sig) humanBySig.set(`${r.site}|${r.sig}`, r);
    if (labels.has(r.uid)) labels.set(r.uid, { uid: r.uid, v: r.v, conf: 1, mode: 'human' });
  }
const REPO = path.join(DATA, '..', '..');
const fresh = new Set(
  fs.readFileSync(path.join(REPO, 'training/collect/sites.tsv'), 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.split('\t'))
    .filter((c) => (c[3] ?? '').trim() === 'r4').map((c) => new URL(c[0]).hostname.replace(/^www\./, '')),
);
const h = (s) => { let x = 2166136261; for (const c of s) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619); } return (x >>> 0) / 2 ** 32; };
export const splitOf = (site, lang) => (HOLDOUT_LANGS.includes(lang) ? 'test' : h(`winnow-r4:${brandOf(site)}`) < 0.22 ? 'test' : 'dev');
let dropped = 0;
const cands = rd('candidates.jsonl');
for (const r of cands) {
  const hm = humanBySig.get(`${r.site}|${signature(r.desc)}`);
  if (hm) labels.set(r.uid, { uid: r.uid, v: hm.v, conf: 1, mode: 'human' });
}
const out = cands
  .filter((r) => labels.has(r.uid))
  .filter((r) => !(FINAL_BRANDS.has(brandOf(r.site)) && ++dropped))
  .map((r) => ({ ...r, brand: brandOf(r.site), fresh: fresh.has(r.site), v: labels.get(r.uid).v, conf: labels.get(r.uid).conf, labelMode: labels.get(r.uid).mode ?? 'text', split: splitOf(r.site, r.lang), fRule: r.rule && /^F/.test(r.rule) ? r.rule : null }));
console.log('final-list brands left out:', [...FINAL_BRANDS].sort().join(' '), `(${dropped} labelled rows)`);
fs.writeFileSync(path.join(DATA, 'dataset.jsonl'), out.map((r) => JSON.stringify(r)).join('\n') + '\n');
const st = {};
for (const r of out) {
  const k = `${r.split}${r.fRule ? ' (F-settled)' : ''}`;
  st[k] ??= { rows: 0, sites: new Set(), ad: 0, keep: 0, unsure: 0, langs: new Set(), fresh: new Set() };
  st[k].rows++; st[k].sites.add(r.site); st[k][r.v]++; st[k].langs.add(r.lang);
  if (r.fresh) st[k].fresh.add(r.site);
}
for (const [k, v] of Object.entries(st)) console.log(k.padEnd(18), v.rows, 'rows', v.sites.size, 'sites', 'ad', v.ad, 'keep', v.keep, 'unsure', v.unsure, 'fresh sites', v.fresh.size, [...v.langs].sort().join(','));
