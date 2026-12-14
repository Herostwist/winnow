// Score saved descriptors under the frozen policy, without touching any browser.
import fs from 'node:fs';
import { BuiltinModel } from '../../.build-src-r11c/src/shared/builtinModel.ts';
import { decide, precheck, forbidden } from '../../.build-src-r11c/src/shared/policy.ts';
import { frameVector, FRAME_VERSION } from '../../.build-src-r11c/src/shared/frameModel.ts';
import { scoreTrees } from '../../.build-src-r11c/src/shared/gateScore.ts';
const weights = (name) => JSON.parse(fs.readFileSync('.build-src-r11c/assets/model/winnow-' + name + '.json'));
const model = new BuiltinModel(weights('gbm')),
  frame = weights('frame');
if (frame.version !== FRAME_VERSION) throw Error('frame features changed');
const root = 'training/data/compare/';
const rows = fs
  .readFileSync(root + 'rows.jsonl', 'utf8')
  .trim()
  .split('\n')
  .map(JSON.parse);
const output = {};
const start = performance.now();
for (const { id, d, ctx, eligible, group } of rows) {
  if (group === 'train') continue;
  const { p, verdict } = model.score(d, ctx);
  const judge = {
    source: 'builtin',
    pAd: p,
    p: verdict === 'keep' ? 1 - p : verdict === 'ad' ? p : 0.5,
    verdict,
  };
  if (d.frame) judge.frame = { p: scoreTrees(frame.base, frame.trees, frameVector(d, p)), at: frame.at };
  const decision = precheck(d, 'builtin') ?? decide(d, judge, 1);
  output[id] = {
    p,
    hide: decision.action === 'hide',
    ask: eligible && !forbidden(d, judge) && decision.action === 'unsure',
  };
}
console.log(
  'baseline replay',
  Object.keys(output).length,
  'units',
  Math.round(performance.now() - start),
  'ms',
);
fs.writeFileSync(root + 'baseline.json', JSON.stringify(output));
