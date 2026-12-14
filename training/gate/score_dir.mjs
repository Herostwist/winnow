// Score the label units of a corpus run with the shipped gate (dev diagnostics).
//   node --experimental-strip-types training/gate/score_dir.mjs corpus-results/<name>
import { readFileSync } from 'node:fs';
import { scoreTrees } from '../../src/shared/gateScore.ts';
import { fieldValue, titleWord } from '../../src/shared/gateGuards.ts';
const W = JSON.parse(readFileSync(new URL('../../assets/model/winnow-gate.json', import.meta.url), 'utf8'));
for (const l of readFileSync(`${process.argv[2]}/pages.jsonl`, 'utf8').split('\n').filter(Boolean)) {
  const p = JSON.parse(l);
  for (const e of [...p.hides, ...p.labels]) {
    if (!e.gateX) continue;
    const g = scoreTrees(W.base, W.trees, e.gateX);
    console.log(p.url.slice(8, 40), e.rule, e.hidden, e.gateLabel?.text, g.toFixed(3), fieldValue(e.gateX) ? 'FIELD' : '', titleWord(e.gateX) ? 'TITLE' : '', `${e.w}x${e.h}`, (e.text ?? '').slice(0, 40).replace(/\n/g, ' '));
  }
}
