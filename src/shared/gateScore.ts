/** The label gate's tree walk (LightGBM dump, slimmed by training/gate/train_gate.py). */
export type GateNode = [number] | [number, number, number, GateNode, GateNode];

/** Probability from a sum of trees: node = [leaf] or [feature, threshold, defaultLeft, left, right]. */
export function scoreTrees(base: number, trees: readonly GateNode[], x: readonly number[]): number {
  let z = base;
  for (const t of trees) {
    let n: GateNode = t;
    while (n.length > 1) {
      const [f, th, , l, r] = n as [number, number, number, GateNode, GateNode];
      n = Math.fround(x[f] ?? 0) <= th ? l : r;
    }
    z += n[0];
  }
  return 1 / (1 + Math.exp(-z));
}
