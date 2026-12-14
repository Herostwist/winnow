// Round 7: a local model's vote on the rows the two cloud judges disputed (the third vote).
//   TEACHER_MODEL=<model id> node training/label/third_vote.mjs <tag> [--conc 2]
// Reads corpus-results/cloud/disputed.jsonl and the item rows of each set, asks the local model
// (oMLX, thinking off, the three-class prompt JUDGE_SYSTEM with the crop), and appends
// {key, v, conf} to corpus-results/<corpus>/judge-local-<tag>.jsonl. Resumable.
// Local models are never the sole teacher: `combine` below keeps a local verdict only where the
// local models agree on the training class, and cloud_agree.mjs --third uses it only where it
// matches one of the two cloud judges.
//   node training/label/third_vote.mjs combine q27,q35   → judge-local.jsonl per corpus
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { judge } from './judge.mjs';
import { TRAIN_CLASS } from './classes.mjs';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLOUD = path.join(REPO, 'corpus-results', 'cloud');
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const [tag, arg2] = process.argv.slice(2);
const split = (cid) => [cid.slice(0, cid.indexOf('|')), cid.slice(cid.indexOf('|') + 1)];

if (tag === 'combine') {
  const tags = arg2.split(',');
  const corpora = new Set(read(path.join(CLOUD, 'disputed.jsonl')).map((r) => split(r.cid)[0]));
  for (const c of corpora) {
    const maps = tags.map((t) => new Map(read(path.join(REPO, 'corpus-results', c, `judge-local-${t}.jsonl`)).map((r) => [r.key, r.v])));
    const keys = new Set(maps.flatMap((m) => [...m.keys()]));
    const out = [];
    let agree = 0, split_ = 0;
    for (const k of keys) {
      const vs = maps.map((m) => m.get(k));
      const cs = vs.map((v) => TRAIN_CLASS[v]);
      if (cs.every((x) => x && x === cs[0])) {
        agree++;
        out.push({ key: k, v: cs[0] === 'hide' ? (vs.includes('advert') ? 'advert' : 'empty') : vs[0], by: tags.join('+') });
      } else split_++;
    }
    fs.writeFileSync(path.join(REPO, 'corpus-results', c, 'judge-local.jsonl'), out.map((r) => JSON.stringify(r)).join('\n') + (out.length ? '\n' : ''));
    console.log(c, { agree, split: split_ });
  }
  process.exit(0);
}

const ci = process.argv.indexOf('--conc');
const CONC = ci > 0 ? Number(process.argv[ci + 1]) : 2;
const items = new Map();
for (const f of fs.readdirSync(CLOUD).filter((f) => /-items\.jsonl$/.test(f))) for (const r of read(path.join(CLOUD, f))) items.set(r.cid, r);
const todo = [];
const done = new Map();
for (const d of read(path.join(CLOUD, 'disputed.jsonl'))) {
  const [c, k] = split(d.cid);
  if (!done.has(c)) done.set(c, new Set(read(path.join(REPO, 'corpus-results', c, `judge-local-${tag}.jsonl`)).map((r) => r.key)));
  if (!done.get(c).has(k) && items.has(d.cid)) todo.push(items.get(d.cid));
}
console.log(`${todo.length} disputed rows to judge with ${process.env.TEACHER_MODEL}`);
const outs = new Map();
const outFor = (c) => {
  if (!outs.has(c)) outs.set(c, fs.createWriteStream(path.join(REPO, 'corpus-results', c, `judge-local-${tag}.jsonl`), { flags: 'a' }));
  return outs.get(c);
};
let n = 0;
const t0 = Date.now();
await Promise.all(Array.from({ length: CONC }, async () => {
  while (todo.length) {
    const r = todo.shift();
    const [c, k] = split(r.cid);
    const v = await judge({ url: `https://${r.host}/`, title: r.title }, { gateLabel: r.label ? { text: r.label } : null, desc: r.desc, w: r.w, h: r.h, text: r.desc?.text ?? '' }, path.join(REPO, r.crop));
    if (v) outFor(c).write(JSON.stringify({ key: k, ...v }) + '\n');
    if (++n % 50 === 0) console.log(`${n} judged, ${((n / (Date.now() - t0)) * 60000).toFixed(1)}/min`);
  }
}));
for (const o of outs.values()) o.end();
console.log('done', n);
