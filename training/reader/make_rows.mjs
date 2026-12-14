// Round 7: the reader's rows, as text the extension would build (src/shared/readerInput.ts).
//
//   node --experimental-strip-types training/reader/make_rows.mjs [--judge judge-cloud.jsonl] \
//        --split seen,tune [--adfree r6-adfree-base,r6-adfree-extra] <corpus>... > rows.jsonl
//
// One row per unit: {cid, set, key, split, text, y}. The units are the union of the gate's
// label units and the banner, frame and link-block regions (training/label/cloud_items.mjs picks
// the same ones). y = 1 for advert or empty ad slot, 0 for not/part (MUST STAY), none for house/out, from the --judge file in each corpus
// (the cloud judges' agreement; disputed rows have no y and are left out of training). Rows of
// the val, untouched and fresh splits are never written here.
// --adfree: every label unit on the ad-free corpora's train sites is a negative (y = 0, split
// 'seen') without a judge, minus the allow-list of true sponsor units, as train_gate.py does;
// ad-free test sites are never read.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readerInput } from '../../src/shared/readerInput.ts';
import { readerCase } from '../../src/shared/policy.ts';
import { regDomain } from '../label/sites.mjs';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d);
const SPLITS = new Set(opt('split', 'seen,tune').split(','));
if (['val', 'untouched', 'fresh'].some((s) => SPLITS.has(s))) throw new Error('evaluation splits are built by the evaluation step, not here');
const JUDGE = opt('judge', '');
const NAMES = argv.filter((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
const splitOf = JSON.parse(fs.readFileSync(path.join(REPO, 'audit', 'adsites', 'sites-split.json'), 'utf8'));
const LIST_SPLIT = (name) => (/frames-tune/.test(name) ? 'tune' : /checker5|pooltune|shops|frames-train/.test(name) ? 'seen' : null);
// Training classes (training/label/classes.mjs): advert and empty ad slot = 1 (hiding a slot is
// right filled or empty), part/not = 0; house adverts, affiliate boxes and sponsor strips are in
// neither set.
const Y = { advert: 1, empty: 1, not: 0, part: 0 };

const ADFREE = opt('adfree', '').split(',').filter(Boolean);
// --extra <file.jsonl>: rows written elsewhere in this format (the adversarial train pages, scripts/adversarial.mjs --rows); only split 'seen'.
const EXTRA = opt('extra', '');
const hostOf = (u) => regDomain(new URL(u).hostname);
const urlList = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split(/\s+/).filter(Boolean).map(hostOf) : []);
const adfreeTest = new Set(urlList(path.join(REPO, 'audit', 'adfree', 'test.txt')));
const adfreeTrain = new Set([...urlList(path.join(REPO, 'audit', 'adfree', 'train.txt')), ...urlList(path.join(REPO, 'audit', 'adfree', 'extra-train.txt')).filter((h) => !adfreeTest.has(h))]);
const allowP = path.join(REPO, 'audit', 'adfree', 'allow.json');
const ALLOW = fs.existsSync(allowP) ? JSON.parse(fs.readFileSync(allowP, 'utf8')).units : [];
const allowed = (url, e) =>
  ALLOW.some((u) => new RegExp(u.urlRe).test(url) && new RegExp(u.textRe).test(e.text || '') && (!u.rule || u.rule === e.rule) && (!u.maxW || e.w <= u.maxW));

let n = 0;
for (const name of ADFREE) {
  for (const l of fs.readFileSync(path.join(REPO, 'corpus-results', name, 'pages.jsonl'), 'utf8').split('\n')) {
    let p;
    try {
      p = JSON.parse(l);
    } catch {
      continue;
    }
    const host = hostOf(p.url);
    if (!adfreeTrain.has(host) || adfreeTest.has(host) || !SPLITS.has('seen')) continue;
    const seen = new Set();
    for (const r of [...(p.hides ?? []), ...(p.labels ?? [])]) {
      if (!r.gateX || !r.desc || seen.has(r.i) || allowed(p.url, r)) continue;
      seen.add(r.i);
      let text;
      try {
        text = readerInput(r.desc, { lang: p.lang ?? '', title: p.title ?? '' });
      } catch {
        continue;
      }
      const focus = readerCase(r.desc);
      process.stdout.write(JSON.stringify({ cid: `${name}|${p.idx}-${r.i}`, set: name, key: `${p.idx}-${r.i}`, split: 'seen', text, y: 0, adfree: true, ...(focus ? { focus } : {}) }) + '\n');
      n++;
    }
  }
}
for (const name of NAMES) {
  const dir = path.join(REPO, 'corpus-results', name);
  const labels = new Map();
  if (JUDGE && fs.existsSync(path.join(dir, JUDGE)))
    for (const l of fs.readFileSync(path.join(dir, JUDGE), 'utf8').split('\n').filter(Boolean)) {
      const r = JSON.parse(l);
      labels.set(r.key, r.v);
    }
  for (const l of fs.readFileSync(path.join(dir, 'pages.jsonl'), 'utf8').split('\n')) {
    let p;
    try {
      p = JSON.parse(l);
    } catch {
      continue;
    }
    const split = splitOf[regDomain(new URL(p.url).hostname)] ?? LIST_SPLIT(name);
    if (!split || !SPLITS.has(split)) continue;
    const seen = new Set();
    const units = [
      ...[...(p.hides ?? []), ...(p.labels ?? [])].filter((r) => r.gateX),
      ...(p.hides ?? []).filter((r) => ['banner', 'iframe', 'link-block'].includes(r.kind) && !r.gateLabel && !r.gateX),
      ...(p.others ?? []),
      ...(p.frames ?? []),
    ];
    for (const r of units) {
      if (!r.desc || seen.has(r.i)) continue;
      seen.add(r.i);
      const key = `${p.idx}-${r.i}`;
      let text;
      try {
        text = readerInput(r.desc, { lang: p.lang ?? '', title: p.title ?? '' });
      } catch {
        continue; // a descriptor recorded without some field
      }
      const v = labels.get(key);
      // focus: the cases the reader decides (policy L5); train_reader.py --focus-weight weights them.
      const focus = readerCase(r.desc);
      process.stdout.write(JSON.stringify({ cid: `${name}|${key}`, set: name, key, split, text, ...(focus ? { focus } : {}), ...(v in Y ? { y: Y[v] } : {}) }) + '\n');
      n++;
    }
  }
}
if (EXTRA) for (const l of fs.readFileSync(EXTRA, 'utf8').split('\n').filter(Boolean)) {
  const r = JSON.parse(l);
  if (r.split !== 'seen') throw new Error('extra rows must be train rows');
  process.stdout.write(JSON.stringify(r) + '\n');
  n++;
}
process.stderr.write(`${n} rows\n`);
