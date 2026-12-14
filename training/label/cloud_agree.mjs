// Round 7: labels from the two cloud judges (Grok + Luna) under the product definition
// (training/label/classes.mjs).
//   node training/label/cloud_agree.mjs [--third judge-local.jsonl]
// Reads corpus-results/cloud/<set>-{grok,codex}.jsonl (and <set>2-*.jsonl, the re-asks under the
// three-class prompt, which replace the first answers) and writes:
//   corpus-results/<corpus>/judge-cloud.jsonl  {key, v, cls, by, eval}
//     cls 'hide' / 'stay' train the hide decision; v 'empty' on a 'hide' row means both judges
//     saw an empty ad slot (trainers weight it with --empty-weight); cls 'may' (house adverts,
//     affiliate boxes, sponsor strips) and 'out' are in neither set.
//     eval: the evaluation label (filled against empty decided by the screenshot judge), or
//     {review: reason} for a look by eye on evaluation sets.
//   corpus-results/cloud/disputed.jsonl  the third vote's queue: hideable against MUST STAY,
//     advert against house, or a verdict without a class (unsure).
// --third <file> (per corpus, {key, v}): a disputed row whose third verdict has the same training
// class as one of the two cloud verdicts takes it (by '2of3'); a row still split stays out.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeTrain, mergeEval, TRAIN_CLASS } from './classes.mjs';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLOUD = path.join(REPO, 'corpus-results', 'cloud');
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const ai = process.argv.indexOf('--third');
const THIRD = ai > 0 ? process.argv[ai + 1] : '';
const thirds = new Map();
const third = (corpus) => {
  if (!THIRD) return new Map();
  if (!thirds.has(corpus)) thirds.set(corpus, new Map(read(path.join(REPO, 'corpus-results', corpus, THIRD)).map((r) => [r.key, r.v])));
  return thirds.get(corpus);
};

const byCorpus = new Map();
const disputed = [];
const stats = {};
const reasked = {};
for (const set of ['gate', 'gate3', 'banner', 'frame', 'frame4', 'embed', 'tune7', 'tune7v']) {
  const items = read(path.join(CLOUD, `${set}-items.jsonl`));
  const ans = (j) => {
    const m = new Map(read(path.join(CLOUD, `${set}-${j}.jsonl`)).map((r) => [r.cid, r]));
    const r2 = read(path.join(CLOUD, `${set}2-${j}.jsonl`));
    reasked[`${set}-${j}`] = r2.length;
    for (const r of r2) m.set(r.cid, r);
    return m;
  };
  const g = ans('grok');
  const c = ans('codex');
  const s = (stats[set] = { items: items.length, hideFilled: 0, hideEmptyBoth: 0, stay: 0, may: 0, out: 0, disputed: {}, pending: 0, byThirdVote: 0 });
  for (const it of items) {
    const a = g.get(it.cid), b = c.get(it.cid);
    if (!a || !b) { s.pending++; continue; }
    const corpus = it.cid.slice(0, it.cid.indexOf('|'));
    const key = it.cid.slice(it.cid.indexOf('|') + 1);
    const put = (row) => {
      if (!byCorpus.has(corpus)) byCorpus.set(corpus, new Map());
      byCorpus.get(corpus).set(key, { key, split: it.split, ...row, eval: mergeEval(a.v, b.v) });
    };
    let m = mergeTrain(a.v, b.v);
    if (m.disputed) {
      const tv = third(corpus).get(key), ct = TRAIN_CLASS[tv];
      if (ct && (ct === TRAIN_CLASS[a.v] || ct === TRAIN_CLASS[b.v])) {
        s.byThirdVote++;
        const agreeWith = ct === TRAIN_CLASS[a.v] ? a.v : b.v;
        m = { cls: ct, v: ct === 'hide' ? (tv === 'advert' || agreeWith === 'advert' ? 'advert' : 'empty') : agreeWith, by: '2of3' };
      } else {
        s.disputed[m.disputed] = (s.disputed[m.disputed] ?? 0) + 1;
        disputed.push({ cid: it.cid, set, split: it.split, why: m.disputed, grok: a.v, luna: b.v });
        continue;
      }
    }
    if (m.cls === 'hide') m.v === 'empty' ? s.hideEmptyBoth++ : s.hideFilled++;
    else s[m.cls]++;
    put({ v: m.v, cls: m.cls, by: m.by ?? 'grok+luna' });
  }
}
for (const [corpus, m] of byCorpus)
  fs.writeFileSync(path.join(REPO, 'corpus-results', corpus, 'judge-cloud.jsonl'), [...m.values()].map((r) => JSON.stringify(r)).join('\n') + '\n');
fs.writeFileSync(path.join(CLOUD, 'disputed.jsonl'), disputed.map((r) => JSON.stringify(r)).join('\n') + (disputed.length ? '\n' : ''));
console.log(JSON.stringify(stats, null, 1));
console.log('re-asked answers in use:', JSON.stringify(reasked));
