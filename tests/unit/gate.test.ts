// Round 6: the label gate's JS scorer and its absolute guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { scoreTrees } from '../../src/shared/gateScore.ts';
import { fieldValue, nativeWord, ownMerits, titleWord } from '../../src/shared/gateGuards.ts';
import { GATE_NAMES, GATE_VERSION } from '../../src/shared/gateNames.ts';

const W = JSON.parse(readFileSync(new URL('../../assets/model/winnow-gate.json', import.meta.url), 'utf8'));
const vec = (o: Record<string, number>) => GATE_NAMES.map((n) => o[n] ?? 0);

test('shipped gate weights match the feature list', () => {
  assert.equal(W.version, GATE_VERSION);
  assert.deepEqual(W.names, GATE_NAMES);
  assert.ok(W.trees.length > 0 && W.adAt > 0.5 && W.adAt < 1);
});

test('JS scorer reproduces LightGBM on the parity sample', { skip: !existsSync(new URL('../../assets/model/winnow-gate-parity.json', import.meta.url)) }, () => {
  const P = JSON.parse(readFileSync(new URL('../../assets/model/winnow-gate-parity.json', import.meta.url), 'utf8'));
  let worst = 0;
  P.x.forEach((x: number[], i: number) => (worst = Math.max(worst, Math.abs(scoreTrees(W.base, W.trees, x) - P.p[i]))));
  assert.ok(worst < 1e-4, `worst difference ${worst}`);
});

test('field-value guard: a word that repeats and varies across look-alikes is a field', () => {
  assert.equal(fieldValue(vec({ pl_fieldChecked: 1, pl_fieldSame: 0.43, pl_fieldWords: 0.57 }), 4), true); // museum "type" field
  assert.equal(fieldValue(vec({ pl_fieldChecked: 1, pl_fieldSame: 0.5, pl_fieldWords: 0.5 }), 1), false); // "Ad" / "You may also like"
  assert.equal(fieldValue(vec({ pl_fieldChecked: 1, pl_fieldSame: 0, pl_fieldWords: 0.88 }), 5), false); // native ad where stories have kickers
  assert.equal(fieldValue(vec({ pl_fieldChecked: 1, pl_fieldSame: 1, pl_fieldWords: 0 }), 0), false); // every card sponsored
});

test('title-word guard: the label is the heading where look-alikes have other titles', () => {
  assert.equal(titleWord(vec({ g_inHeading: 1, pl_fieldChecked: 1, pl_fieldWords: 1 })), true);
  assert.equal(titleWord(vec({ g_inHeading: 0, pl_fieldChecked: 1, pl_fieldWords: 1 })), false);
});

test('native-word guard: bare "ad" on Turkish or Hungarian pages', () => {
  assert.equal(nativeWord('Ad', 'tr'), true);
  assert.equal(nativeWord('ad', 'hu-HU'), true);
  assert.equal(nativeWord('Ad', 'fr'), false);
  assert.equal(nativeWord('Reklam', 'tr'), false);
});

test('own merits (F9): the count of look-alikes stops counting for an explicit label over an off-site link, and only there', () => {
  const at = (x: readonly number[], n: string) => x[GATE_NAMES.indexOf(n)];
  const many = { g_sameWordOnPage: 60, pl_peers: 12, pl_peersWithWord: 1 };
  const ad = ownMerits('Advertisement', vec({ ...many, u_offHosts: 1 }));
  assert.equal(at(ad, 'g_sameWordOnPage'), 8);
  assert.equal(at(ad, 'pl_peers'), 3);
  for (const [word, off] of [['Ad', 1], ['Ads', 1], ['Promoted', 1], ['annonce', 1], ['Advertisement', 0]] as const) {
    const x = ownMerits(word, vec({ ...many, u_offHosts: off }));
    assert.equal(at(x, 'g_sameWordOnPage'), 60, `${word} ${off}`);
    assert.equal(at(x, 'pl_peers'), 12, `${word} ${off}`);
  }
  // A labelled item among neighbours that do not carry the word keeps its neighbours.
  assert.equal(at(ownMerits('Sponsored', vec({ ...many, pl_peersWithWord: 0.1, u_offHosts: 1 })), 'pl_peers'), 12);
});
