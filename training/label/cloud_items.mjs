// Round 7: items for the cloud judges (training/calib/batch.mjs), from crawled corpora.
//
//   node --experimental-strip-types training/label/cloud_items.mjs --what gate|banners|frames \
//        --split seen,tune <corpus>... > items.jsonl
//
// Rows: {cid, set, key, split, host, title, label, desc, w, h, crop}; cid = "<corpus>|<key>".
// Only public page content goes into an item (what the crawl saw on the page and its
// screenshot crop). Sites are assigned to splits by audit/adsites/sites-split.json (as in
// training/gate/train_gate.py); rows of other splits are never emitted, so the val, untouched
// and fresh sets are not sent anywhere or looked at. Corpora crawled from a list that is a split
// of its own (checker5-dev, pooltune, shops, frames-train → seen; frames-tune → tune) take that
// split for sites the map doesn't know.
//
// --what gate --all takes every label unit (round 7: the gate trains on all of them);
// --what gate alone takes the same diverse sample as training/label/judge.mjs (at most 2 look-alike
// units per site, word, tag, rule and size class, 5 per page), interleaved by site so that a
// partial run covers every site.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { regDomain } from './sites.mjs';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d);
const WHAT = opt('what', 'gate');
const SPLITS = new Set(opt('split', 'seen,tune').split(','));
const NAMES = argv.filter((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
if (SPLITS.has('val') || SPLITS.has('untouched') || SPLITS.has('fresh')) throw new Error('evaluation splits are not sent to judges from here');

const splitOf = JSON.parse(fs.readFileSync(path.join(REPO, 'audit', 'adsites', 'sites-split.json'), 'utf8'));
// embeds-train: the ad-free embed list's train half (judged so that only frames both judges call
// MUST STAY become negatives); embeds-test is never sent (any hide there is wrong, no label needed).
const LIST_SPLIT = (name) => (/embeds-test/.test(name) ? 'never' : /frames-tune/.test(name) ? 'tune' : /checker5|pooltune|shops|frames-train|embeds-train/.test(name) ? 'seen' : null);

const out = [];
for (const name of NAMES) {
  const dir = path.join(REPO, 'corpus-results', name);
  const jobs = [];
  for (const l of fs.readFileSync(path.join(dir, 'pages.jsonl'), 'utf8').split('\n')) {
    let p;
    try {
      p = JSON.parse(l);
    } catch {
      continue;
    }
    let host = '';
    try {
      host = new URL(p.finalUrl ?? p.url).hostname;
    } catch {
      continue;
    }
    const split = splitOf[regDomain(new URL(p.url).hostname)] ?? LIST_SPLIT(name);
    if (!split || !SPLITS.has(split)) continue;
    const regs =
      WHAT === 'frames' ? p.frames ?? [] : WHAT === 'banners' ? [...(p.hides ?? []).filter((r) => ['banner', 'iframe', 'link-block'].includes(r.kind) && !r.gateLabel), ...(p.others ?? [])] : [...(p.hides ?? []), ...(p.labels ?? [])];
    const seen = new Set();
    for (const r of regs) {
      if (!r.crop || seen.has(r.i)) continue;
      if (WHAT === 'gate' && !r.gateX) continue;
      if (WHAT === 'banners' && r.gateX) continue; // label units are the gate's set
      seen.add(r.i);
      jobs.push({ p, r, host, split, key: `${p.idx}-${r.i}` });
    }
  }
  let chosen = jobs;
  if (WHAT === 'gate' && !argv.includes('--all')) {
    const per = new Map();
    const perPage = new Map();
    const bySite = new Map();
    for (const j of jobs) {
      const site = regDomain(j.host);
      const k = [site, j.r.gateLabel?.text, j.r.tag, j.r.rule, Math.round(j.r.w / 80), Math.round(j.r.h / 80)].join('|');
      if ((per.get(k) ?? 0) >= 2 || (perPage.get(j.p.idx) ?? 0) >= 5) continue;
      per.set(k, (per.get(k) ?? 0) + 1);
      perPage.set(j.p.idx, (perPage.get(j.p.idx) ?? 0) + 1);
      if (!bySite.has(site)) bySite.set(site, []);
      bySite.get(site).push(j);
    }
    chosen = [];
    const lists = [...bySite.values()];
    for (let i = 0; lists.some((x) => i < x.length); i++) for (const x of lists) if (i < x.length) chosen.push(x[i]);
  }
  for (const j of chosen) {
    out.push({
      cid: `${name}|${j.key}`,
      set: name,
      key: j.key,
      split: j.split,
      host: j.host,
      title: (j.p.title ?? '').slice(0, 120),
      label: j.r.gateLabel?.text ?? null,
      desc: j.r.desc ?? { text: (j.r.text ?? '').slice(0, 300) },
      w: j.r.w,
      h: j.r.h,
      crop: path.join('corpus-results', name, 'crops', j.r.crop),
    });
  }
  process.stderr.write(`${name}: ${chosen.length} of ${jobs.length} ${WHAT} units\n`);
}
process.stdout.write(out.map((r) => JSON.stringify(r)).join('\n') + '\n');
