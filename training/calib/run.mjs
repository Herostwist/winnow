// Run one judge over the calibration set (audit/calib/items.jsonl).
//   TEACHER_MODEL=<model id | deepseek> node training/calib/run.mjs <name> [--conc 3]
// Output: audit/calib/judge-<name>.jsonl  {cid, v, conf}; resumable.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { judge } from '../label/judge.mjs';
const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const name = process.argv[2];
const ci = process.argv.indexOf('--conc');
const CONC = ci > 0 ? Number(process.argv[ci + 1]) : 3;
const OUT = path.join(REPO, 'audit', 'calib', `judge-${name}.jsonl`);
const done = new Set(fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l).cid) : []);
const rows = fs.readFileSync(path.join(REPO, 'audit', 'calib', 'items.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => !done.has(r.cid));
const out = fs.createWriteStream(OUT, { flags: 'a' });
let n = 0;
const t0 = Date.now();
await Promise.all(Array.from({ length: CONC }, async () => {
  while (rows.length) {
    const r = rows.shift();
    const page = { url: `https://${r.host}/`, title: r.title };
    const reg = { gateLabel: r.label ? { text: r.label } : null, desc: r.desc, w: r.w, h: r.h, text: r.desc?.text ?? '' };
    const v = await judge(page, reg, path.join(REPO, r.crop));
    if (v) out.write(JSON.stringify({ cid: r.cid, ...v }) + '\n');
    if (++n % 20 === 0) console.log(`${n} judged, ${((n / (Date.now() - t0)) * 60000).toFixed(1)}/min`);
  }
}));
out.end();
console.log('done', n);
