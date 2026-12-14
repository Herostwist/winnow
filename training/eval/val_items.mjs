// Round 9, evaluation only: a fixed-seed sample of unlabelled banners, frames and link blocks on
// the val crawl for the cloud judges (then training/gate/banner_recall.py). Nothing here feeds
// training or tuning. At most N regions per page, group and state (hidden / not hidden).
//   node training/eval/val_items.mjs items <corpus> [N=2]   → corpus-results/cloud/<corpus>-items.jsonl
//   node training/eval/val_items.mjs combine <corpus>       → corpus-results/<corpus>/judge.jsonl
//        Luna (sees the crop) where it answered, else Grok (text only); prints how often they agree.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const [cmd, corpus, n = '2'] = process.argv.slice(2);
const C = 'corpus-results/cloud', D = `corpus-results/${corpus}`;
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const group = (r) => (['banner', 'iframe'].includes(r.kind) ? 'banner' : r.kind === 'link-block' ? 'link-block' : null);
if (cmd === 'items') {
  const cells = new Map();
  for (const p of read(`${D}/pages.jsonl`)) {
    if (p.skipped) continue;
    for (const [list, st] of [[(p.hides ?? []).filter((r) => !r.gateLabel), 'hidden'], [p.others ?? [], 'kept']])
      for (const r of list) {
        const g = group(r);
        if (!g || !r.crop || !fs.existsSync(`${D}/crops/${r.crop}`)) continue;
        const key = `${p.idx}-${r.i}`, k = `${p.idx}|${g}|${st}`;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push({ h: crypto.createHash('sha256').update(`9|${key}`).digest('hex'), row: { cid: `${corpus}|${key}`, set: corpus, key, split: 'val', host: new URL(p.finalUrl ?? p.url).hostname, title: (p.title ?? '').slice(0, 120), label: null, desc: r.desc ?? { text: (r.text ?? '').slice(0, 300) }, w: r.w, h: r.h, crop: `${D}/crops/${r.crop}` } });
      }
  }
  // Round-robin over a fixed random order, so a partial run is still a fair sample.
  const rows = [...cells.values()].flatMap((c) => c.sort((a, b) => (a.h < b.h ? -1 : 1)).slice(0, Number(n))).sort((a, b) => (a.h < b.h ? -1 : 1)).map((x) => x.row);
  fs.mkdirSync(C, { recursive: true });
  fs.writeFileSync(`${C}/${corpus}-items.jsonl`, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  console.log(rows.length, 'items');
} else {
  const G = new Map(read(`${C}/${corpus}-grok.jsonl`).map((r) => [r.cid, r.v])), L = new Map(read(`${C}/${corpus}-luna.jsonl`).map((r) => [r.cid, r.v]));
  const ad = (v) => ['advert', 'empty'].includes(v);
  let both = 0, same = 0;
  for (const [c, v] of L) if (G.has(c)) { both++; same += ad(v) === ad(G.get(c)); }
  const all = new Map([...G, ...L]);
  fs.writeFileSync(`${D}/judge.jsonl`, [...all].map(([c, v]) => JSON.stringify({ key: c.split('|')[1], v })).join('\n') + '\n');
  console.log(`Luna ${L.size}, Grok ${G.size}; both ${both}, agree on advert-or-slot ${same} (${(100 * same / Math.max(1, both)).toFixed(0)}%)`);
}
