// Round 8: evaluation rows for the reader (never training rows): every label unit on the given
// corpora, as the extension would build its text, with the gate's score and why its label was
// dropped. Written under training/data/reader-eval/ (gitignored), never into the rows that train.
//
//   node --experimental-strip-types training/reader/eval_rows.mjs --as <name> [--judge judge-cloud.jsonl] [--all-negative] <corpus>...
//
// --all-negative: an ad-free corpus (the ad-free test hosts): every unit is y = 0, no judge.
// Otherwise y comes from the cloud judges' agreement in <corpus>/<judge> ('eval' class first);
// rows without an agreed class keep y = null and are only counted.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readerInput } from '../../src/shared/readerInput.ts';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d);
const AS = opt('as');
if (!AS) throw new Error('--as <name> is required');
const JUDGE = opt('judge', 'judge-cloud.jsonl');
const NEG = argv.includes('--all-negative');
const VALUED = new Set(['--as', '--judge']);
const NAMES = argv.filter((a, i) => !a.startsWith('--') && !VALUED.has(argv[i - 1]));
const Y = { advert: 1, empty: 1, not: 0, part: 0 };
const OUT = path.join(REPO, 'training', 'data', 'reader-eval');
fs.mkdirSync(OUT, { recursive: true });
const out = [];
for (const name of NAMES) {
  const dir = path.join(REPO, 'corpus-results', name);
  const lab = new Map();
  const jf = path.join(dir, JUDGE);
  if (!NEG && fs.existsSync(jf))
    for (const l of fs.readFileSync(jf, 'utf8').split('\n').filter(Boolean)) {
      const r = JSON.parse(l);
      const v = typeof r.eval === 'object' && r.eval?.v ? r.eval.v : r.v;
      lab.set(r.key, v);
    }
  for (const l of fs.readFileSync(path.join(dir, 'pages.jsonl'), 'utf8').split('\n')) {
    let p;
    try { p = JSON.parse(l); } catch { continue; }
    if (p.skipped) continue;
    const seen = new Set();
    for (const r of [...(p.hides ?? []), ...(p.labels ?? [])]) {
      if (!r.desc || seen.has(r.i)) continue;
      const f = r.desc.facts ?? {};
      if (!f.gateLabel && !r.gateLabel) continue;
      seen.add(r.i);
      let text;
      try { text = readerInput(r.desc, { lang: p.lang ?? '', title: p.title ?? '' }); } catch { continue; }
      const key = `${p.idx}-${r.i}`;
      const v = NEG ? 'not' : lab.get(key);
      out.push({ cid: `${name}|${key}`, set: AS, host: new URL(p.url).hostname, text, gate: f.gate ?? null, drop: f.labelDrop ?? null, hidden: r.hidden !== 'no', rule: r.rule ?? null, y: v in Y ? Y[v] : null });
    }
  }
}
fs.writeFileSync(path.join(OUT, `${AS}.jsonl`), out.map((r) => JSON.stringify(r)).join('\n') + '\n');
const c = (f) => out.filter(f).length;
process.stderr.write(`${AS}: ${out.length} label units (${c((r) => r.y === 1)} advert, ${c((r) => r.y === 0)} not, ${c((r) => r.y == null)} unlabelled); band ${c((r) => r.drop === 'gate')}, vetoed ${c((r) => r.drop && r.drop !== 'gate')} → ${path.relative(REPO, path.join(OUT, AS + '.jsonl'))}\n`);
