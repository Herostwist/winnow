// Train/serve parity: the shipped TypeScript scorer (src/shared/builtinModel.ts, the same code
// the service worker runs) must reproduce the Python-trained probabilities.
// usage: node --experimental-strip-types training/train/parity.mjs [gbm|lr]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BuiltinModel } from '../../src/shared/builtinModel.ts';
const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const kind = process.argv[2] || 'gbm';
const W = JSON.parse(fs.readFileSync(path.join(REPO, 'assets', 'model', `winnow-${kind}.json`), 'utf8'));
const model = new BuiltinModel(W);
const rows = fs.readFileSync(path.join(REPO, 'training', 'data', 'dataset.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const buf = fs.readFileSync(path.join(REPO, 'training', 'results', `p_${kind}.npy`));
const hl = buf.readUInt16LE(8);
const py = new Float64Array(buf.buffer.slice(buf.byteOffset + 10 + hl, buf.byteOffset + buf.length));
if (py.length !== rows.length) throw new Error(`row count mismatch: ${py.length} python vs ${rows.length} dataset`);
let maxd = 0;
let flips = 0;
const raw = [];
const t0 = performance.now();
for (let i = 0; i < rows.length; i++) {
  const s = model.score(rows[i].desc, rows[i].context);
  raw.push(s);
  maxd = Math.max(maxd, Math.abs(s.p - py[i]));
  if ((s.p >= W.adAt) !== (py[i] >= W.adAt)) flips++;
}
const us = ((performance.now() - t0) / rows.length) * 1000;
console.log(`${kind}: rows ${rows.length}  max |p_js - p_py| = ${maxd.toExponential(2)}  ad-verdict flips ${flips}  ${us.toFixed(1)} µs/region in Node`);
if (!Number.isFinite(maxd) || maxd > 1e-4 || flips) process.exit(1);

// Compare the live safety adjustment separately. A lower ad probability is
// allowed only after the original raw probability check above has passed.
let capped = 0, liveMax = 0, changed = 0;
for (const [i, row] of rows.entries()) {
  const s = model.scoreForPage(row.desc, row.context);
  if (!Number.isFinite(s.p) || s.p > raw[i].p) throw new Error('invalid live score at row ' + i);
  if (s.p < raw[i].p) capped++;
  if (s.verdict !== raw[i].verdict) changed++;
  liveMax = Math.max(liveMax, Math.abs(s.p - py[i]));
}
console.log(`Live guard reduced ${capped} probabilities and changed ${changed} verdicts. Max |p_live - p_py| = ${liveMax.toExponential(2)}`);
