/**
 * The label gate's scorer (round 6): gradient-boosted trees over gate.ts's features of one
 * (label, unit) pair, answering "is this label a disclosure for this unit?". The weights are
 * trained by training/gate/train_gate.py and bundled into the content script: no fetch, no
 * WASM. describe.ts combines this score with placement evidence and absolute exclusions.
 * Preserving a label for classification is separate from deciding to hide its unit.
 */
import W from '../../assets/model/winnow-gate.json';
import { GATE_NAMES, GATE_VERSION } from '../shared/gateNames.ts';
import { scoreTrees, type GateNode } from '../shared/gateScore.ts';
export { bareWordNoEvidence, fieldValue, nativeWord, ownMerits, polysemousNotSlot, titleWord } from '../shared/gateGuards.ts';

interface GateWeights {
  type: 'gate';
  version: string;
  names: string[];
  base: number;
  trees: GateNode[];
  adAt: number;
  /** Lower threshold: a label between midAt and adAt needs the built-in model's 'ad' too. */
  midAt?: number;
  dropAt: number;
  /** Round 7: a second tree set (the round-6 gate); the score is the mean of the two. */
  partner?: { base: number; trees: GateNode[] };
}

const w = W as unknown as GateWeights;
// Weights trained on another feature list must not be applied to this one.
const usable = w.trees.length > 0 && w.version === GATE_VERSION && w.names.length === GATE_NAMES.length && w.names.every((n, i) => n === GATE_NAMES[i]);

/** Is a trained gate bundled (otherwise the round-5 placement rules decide)? */
export const GATE_ON = usable;
export const GATE_AD_AT = w.adAt;
export const GATE_MID_AT = Math.min(w.adAt, w.midAt ?? w.adAt);

/** The gate's probability that the label discloses this unit as paid; undefined without a gate. */
export function gateScore(x: readonly number[]): number | undefined {
  if (!usable) return undefined;
  const a = scoreTrees(w.base, w.trees, x);
  return w.partner ? (a + scoreTrees(w.partner.base, w.partner.trees, x)) / 2 : a;
}

