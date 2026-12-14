/**
 * The built-in model's scorer: gradient-boosted trees (or logistic regression) over the
 * features in features.ts, evaluated in plain JavaScript. No WASM, no WebGPU, no network:
 * the weights are one JSON file inside the extension package.
 *
 * Used by the service worker (backends/builtin.ts) and by the training pipeline's parity
 * check and offline evaluation (training/), which run this same file in Node.
 */
import { ALL_TOKENS, dense, DENSE_NAMES, inlineLabel, FEATURE_VERSION, tokens, type TokenOpts } from './features.ts';
import type { CandidateDescriptor, PageContext } from './types.ts';
import { adEvidence, EVIDENCE_AT } from './evidence.ts';

/** A tree node: [leafValue] or [feature, threshold, defaultLeft, left, right]. */
type Node = [number] | [number, number, number, Node, Node];

export interface GbmWeights {
  type: 'gbm';
  featureVersion: string;
  hashBits: number;
  nDense: number;
  trees: Node[];
  /** p ≥ adAt → 'ad'; p ≤ keepAt → 'keep'; otherwise 'unsure'. */
  adAt: number;
  /**
   * The threshold for a region WITHOUT a strong disclosure label (absent = adAt). The model's
   * confidence alone carries over to unseen sites less well than a publisher's label does.
   */
  adAtNoLabel?: number;
  keepAt: number;
  /** The thresholds were chosen for hides that also need a PERMIT rule (shared/policy.ts). */
  requiresPermit?: boolean;
  /** The raw-name token set the weights were trained with (features.ts); absent = all. */
  tokenOpts?: TokenOpts;
  /** Free-form provenance (dataset size, date). */
  meta?: Record<string, unknown>;
}

export interface LrWeights {
  type: 'lr';
  featureVersion: string;
  hashBits: number;
  nDense: number;
  bias: number;
  wDense: number[];
  wSparse: Record<string, number>;
  adAt: number;
  adAtNoLabel?: number;
  keepAt: number;
  requiresPermit?: boolean;
  tokenOpts?: TokenOpts;
  meta?: Record<string, unknown>;
}

export type Weights = GbmWeights | LrWeights;

export interface Scored {
  /** Probability (0..1) that the region is an advert. */
  p: number;
  verdict: 'ad' | 'keep' | 'unsure';
}

const INLINE = DENSE_NAMES.indexOf('text_label_inline');

/** Flatten once per worker. In preorder the left child follows a split,
 * so only the right branch needs an address. Remap only the hashed
 * features used by this forest into slots after the dense features. */
class Forest {
  private readonly roots: Int32Array;
  private readonly features: Int32Array;
  private readonly right: Int32Array;
  private readonly values: Float64Array;
  private readonly slots = new Map<number, number>();

  constructor(trees: Node[]) {
    const features: number[] = [], right: number[] = [], values: number[] = [];
    const add = (node: Node): number => {
      const index = features.length;
      if (node.length === 1) {
        features.push(-1);
        right.push(0);
        values.push(node[0]);
        return index;
      }
      const [feature, threshold, , left, other] = node;
      const key = feature - DENSE_NAMES.length;
      if (key >= 0 && !this.slots.has(key)) this.slots.set(key, DENSE_NAMES.length + this.slots.size);
      features.push(key < 0 ? feature : this.slots.get(key)!);
      right.push(0);
      values.push(threshold);
      add(left);
      right[index] = add(other);
      return index;
    };
    this.roots = Int32Array.from(trees, add);
    this.features = Int32Array.from(features);
    this.right = Int32Array.from(right);
    this.values = Float64Array.from(values);
  }

  evaluate(dense: number[], sparse: Map<number, number>): number {
    // LightGBM rounds inputs to float32. Thresholds and leaf contributions
    // remain doubles. Each candidate starts with its own zeroed vector.
    const x = new Float32Array(DENSE_NAMES.length + this.slots.size);
    x.set(dense);
    for (const [key, count] of sparse) {
      const index = this.slots.get(key);
      if (index !== undefined) x[index] = 1 + Math.log(count);
    }
    let sum = 0;
    for (let i = 0; i < this.roots.length; i++) {
      let node = this.roots[i]!;
      while (this.features[node]! >= 0) {
        node = x[this.features[node]!]! <= this.values[node]! ? node + 1 : this.right[node]!;
      }
      sum += this.values[node]!;
    }
    return sum;
  }
}

export class BuiltinModel {
  private readonly weights: Omit<GbmWeights, 'trees'> | LrWeights;
  private readonly forest?: Forest;
  private sparse: Map<number, number> | null = null;

  constructor(w: Weights) {
    if (w.featureVersion !== FEATURE_VERSION) throw new Error(`built-in model weights are for features ${w.featureVersion}, this build computes ${FEATURE_VERSION}`);
    if (w.type !== 'gbm' && w.type !== 'lr') throw new Error(`unknown built-in model type ${(w as { type: string }).type}`);
    if (w.type === 'gbm') {
      if (w.nDense !== DENSE_NAMES.length) throw new Error('incompatible built-in feature count');
      // Retain the compact representation only. The parsed tree arrays
      // can be collected after model loading.
      const { trees, ...params } = w;
      this.weights = params;
      this.forest = new Forest(trees);
    } else {
      this.weights = w;
      this.sparse = new Map(Object.entries(w.wSparse).map(([k, v]) => [Number(k), v]));
    }
  }

  get name(): string {
    return `winnow-${this.weights.type}-${this.weights.featureVersion}`;
  }

  /** Raw margin (log-odds). */
  margin(d: CandidateDescriptor, ctx?: Partial<PageContext>): number {
    const x = dense(d, ctx);
    const sp = tokens(d, ctx, this.weights.tokenOpts ?? ALL_TOKENS);
    return this.evaluate(x, sp);
  }

  private evaluate(x: number[], sp: Map<number, number>): number {
    const w = this.weights;
    if (w.type === 'lr') {
      let z = w.bias;
      for (let i = 0; i < x.length; i++) z += w.wDense[i]! * x[i]!;
      for (const [k, c] of sp) {
        const wt = this.sparse!.get(k);
        if (wt !== undefined) z += wt * (1 + Math.log(c));
      }
      return z;
    }
    return this.forest!.evaluate(x, sp);
  }

  score(d: CandidateDescriptor, ctx?: Partial<PageContext>): Scored {
    return this.classify(d, this.margin(d, ctx));
  }

  /** Preserve the trained raw score for parity. For a live decision a
   * retired disclosure match must never raise confidence, including
   * the confidence supplied to the frame model. Reuse the same tokens. */
  scoreForPage(d: CandidateDescriptor, ctx?: Partial<PageContext>): Scored {
    const x = dense(d, ctx);
    const sp = tokens(d, ctx, this.weights.tokenOpts ?? ALL_TOKENS);
    let z = this.evaluate(x, sp);
    if (x[INLINE] && !inlineLabel(d.text || '', true)) {
      x[INLINE] = 0;
      z = Math.min(z, this.evaluate(x, sp));
    }
    return this.classify(d, z);
  }

  private classify(d: CandidateDescriptor, margin: number): Scored {
    const p = 1 / (1 + Math.exp(-margin));
    const { adAt, adAtNoLabel, keepAt } = this.weights;
    // No strong label: near certainty, or a little less with structural ad evidence (evidence.ts).
    const noLabelAt = Math.max(adAt, adAtNoLabel ?? adAt);
    const at = d.label?.strength === 'strong' ? adAt : adEvidence(d) ? Math.min(noLabelAt, Math.max(adAt, EVIDENCE_AT)) : noLabelAt;
    return { p, verdict: p >= at ? 'ad' : p <= keepAt ? 'keep' : 'unsure' };
  }
}
