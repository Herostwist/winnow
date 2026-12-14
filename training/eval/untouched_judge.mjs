// Round 8, evaluation only: cloud judging of every hide on an untouched crawl, for wrong hides
// per 1,000 (training/gate/wrong_hides.py --judge judge-untouched.jsonl). Nothing here feeds
// training: the items and verdicts stay in corpus-results/<corpus>/ and corpus-results/cloud/
// under names no training script reads (cloud_agree.mjs reads only its own sets).
//
//   node --experimental-strip-types training/eval/untouched_judge.mjs items <corpus>
//       → corpus-results/cloud/untouched-items.jsonl (every hide with a crop)
//   node training/calib/batch.mjs grok corpus-results/cloud/untouched-items.jsonl corpus-results/cloud/untouched-grok.jsonl
//   node --experimental-strip-types training/eval/untouched_judge.mjs luna-items <corpus>
//       → corpus-results/cloud/untouched-luna-items.jsonl: every hide Grok did not call an advert,
//         plus a fixed 10% sample (sha256 of the cid) of those it did, to measure what Grok misses
//   node training/calib/batch.mjs codex corpus-results/cloud/untouched-luna-items.jsonl corpus-results/cloud/untouched-codex.jsonl
//   node --experimental-strip-types training/eval/untouched_judge.mjs combine <corpus>
//       → corpus-results/<corpus>/judge-untouched.jsonl {key, v} and a summary:
//         Luna's verdict where it judged, else Grok's; a hide both call MUST STAY is wrong;
//         Grok "not" against Luna "advert" is 'unsure' (reviewed by eye, as wrong_hides.py lists)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const [cmd, corpus] = process.argv.slice(2);
if (!cmd || !corpus) throw new Error('usage: untouched_judge.mjs items|luna-items|combine <corpus>');
const CLOUD = path.join(REPO, 'corpus-results', 'cloud');
const DIR = path.join(REPO, 'corpus-results', corpus);
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const write = (f, rows) => fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
const ITEMS = path.join(CLOUD, 'untouched-items.jsonl');
const AUDIT = 0.1;
const HIDE = new Set(['advert', 'empty', 'house']); // hideable, or MAY HIDE: never a wrong hide

if (cmd === 'items') {
  const out = [];
  for (const l of fs.readFileSync(path.join(DIR, 'pages.jsonl'), 'utf8').split('\n')) {
    let p;
    try { p = JSON.parse(l); } catch { continue; }
    if (p.skipped) continue;
    for (const r of p.hides ?? []) {
      if (!r.crop) continue;
      out.push({ cid: `${corpus}|${p.idx}-${r.i}`, set: corpus, key: `${p.idx}-${r.i}`, split: 'untouched', host: new URL(p.finalUrl ?? p.url).hostname, title: (p.title ?? '').slice(0, 120), label: r.gateLabel?.text ?? r.desc?.label?.text ?? null, desc: r.desc ?? { text: (r.text ?? '').slice(0, 300) }, w: r.w, h: r.h, crop: path.join('corpus-results', corpus, 'crops', r.crop) });
    }
  }
  write(ITEMS, out);
  console.log(`${out.length} hides with a crop → ${path.relative(REPO, ITEMS)}`);
}

if (cmd === 'luna-items') {
  const grok = new Map(read(path.join(CLOUD, 'untouched-grok.jsonl')).map((r) => [r.cid, r.v]));
  const audit = (cid) => parseInt(crypto.createHash('sha256').update(cid).digest('hex').slice(0, 8), 16) / 0xffffffff < AUDIT;
  const out = read(ITEMS).filter((r) => grok.has(r.cid) && (grok.get(r.cid) !== 'advert' || audit(r.cid)));
  write(path.join(CLOUD, 'untouched-luna-items.jsonl'), out);
  console.log(`${out.length} items for Luna (of ${grok.size} judged by Grok)`);
}

if (cmd === 'combine') {
  const grok = new Map(read(path.join(CLOUD, 'untouched-grok.jsonl')).map((r) => [r.cid, r.v]));
  const luna = new Map(read(path.join(CLOUD, 'untouched-codex.jsonl')).map((r) => [r.cid, r.v]));
  const rows = [];
  const s = { judged: 0, grokOnly: 0, both: 0, wrong: 0, disputed: 0, auditN: 0, auditMiss: 0 };
  for (const it of read(ITEMS)) {
    const g = grok.get(it.cid);
    if (!g) continue;
    const l = luna.get(it.cid);
    let v;
    if (l === undefined) { v = g; s.grokOnly++; }
    else {
      s.both++;
      if (g === 'advert') { s.auditN++; if (!HIDE.has(l)) s.auditMiss++; v = HIDE.has(l) ? 'advert' : 'unsure'; }
      else if (HIDE.has(g) && HIDE.has(l)) v = l;
      else if (!HIDE.has(g) && !HIDE.has(l)) v = g === l ? g : 'not';
      else { v = 'unsure'; s.disputed++; }
    }
    if (v === 'not' || v === 'part') s.wrong++;
    s.judged++;
    rows.push({ key: it.key, v, grok: g, luna: l ?? null });
  }
  write(path.join(DIR, 'judge-untouched.jsonl'), rows);
  console.log(JSON.stringify({ ...s, grokMissRateInAudit: s.auditN ? s.auditMiss / s.auditN : null }));
}
