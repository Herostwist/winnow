/**
 * Round 7: the frame model's scorer (gradient-boosted trees over src/shared/frameModel.ts's
 * features), bundled into the service worker: no fetch, no WASM. Trained by
 * training/frames/train_frames.py; weights trained on another feature list are not applied.
 */
import W from '../../../assets/model/winnow-frame.json';
import { FRAME_NAMES, FRAME_VERSION, frameVector } from '../../shared/frameModel.ts';
import { scoreTrees, type GateNode } from '../../shared/gateScore.ts';
import type { CandidateDescriptor } from '../../shared/types.ts';

interface FrameWeights {
  type: 'frame';
  version: string;
  names: string[];
  base: number;
  trees: GateNode[];
  /** Hide threshold (rule L4), chosen on the tune split. */
  at: number;
}

const w = W as unknown as FrameWeights;
export const FRAME_ON = w.trees.length > 0 && w.version === FRAME_VERSION && w.names.length === FRAME_NAMES.length && w.names.every((n, i) => n === FRAME_NAMES[i]);
export const FRAME_AT = w.at;

/** The frame model's probability that this frame region is an ad slot; undefined without a frame or a model. */
export function frameScore(d: CandidateDescriptor, pAd: number): number | undefined {
  if (!FRAME_ON || !d.frame) return undefined;
  return scoreTrees(w.base, w.trees, frameVector(d, pAd));
}
