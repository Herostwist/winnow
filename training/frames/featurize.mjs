// Run the extension's frame features (src/shared/frameModel.ts) over crawled frame regions.
// usage: node --experimental-strip-types training/frames/featurize.mjs <corpus name>... > out.jsonl
// One line per frame region: {set, url, idx, i, key, x, self:bool}
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { frameVector, FRAME_NAMES, FRAME_VERSION } from '../../src/shared/frameModel.ts';
import { forbidden, frameModelAd } from '../../src/shared/policy.ts';
const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = [];
// L4's structural conditions, as if the frame model said yes (the threshold is chosen afterwards).
const J = (r) => ({ verdict: 'unsure', p: 0.5, pAd: r.p ?? 0, source: 'builtin', frame: { p: 1, at: 0 } });
for (const name of process.argv.slice(2)) {
  const f = path.join(REPO, 'corpus-results', name, 'pages.jsonl');
  if (!fs.existsSync(f)) continue;
  for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
    let p;
    try { p = JSON.parse(l); } catch { continue; }
    const seen = new Set();
    for (const r of p.frames ?? []) {
      if (!r.desc || seen.has(r.i)) continue;
      seen.add(r.i);
      out.push(JSON.stringify({ set: name, url: p.finalUrl ?? p.url, idx: p.idx, i: r.i, key: `${p.idx}-${r.i}`, action: r.action, rule: r.rule, fRule: forbidden(r.desc, J(r))?.[0] ?? null, elig: !forbidden(r.desc, J(r)) && frameModelAd(r.desc, J(r)), w: r.w, h: r.h, x: frameVector(r.desc, r.p ?? -1), self: !!r.desc.frame?.self, crop: r.crop ?? null }));
    }
  }
}
process.stdout.write(out.join('\n') + '\n');
process.stderr.write(`featurized ${out.length} frame regions, ${FRAME_NAMES.length} features, ${FRAME_VERSION}\n`);
