/** Small latency helpers for the debug panel and eval. */
export function percentile(values: readonly number[], q: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[idx]!;
}

export class Ring {
  private buf: number[] = [];
  private readonly size: number;
  constructor(size = 200) {
    this.size = size;
  }
  push(...v: number[]): void {
    this.buf.push(...v);
    if (this.buf.length > this.size) this.buf.splice(0, this.buf.length - this.size);
  }
  values(): number[] {
    return [...this.buf];
  }
  summary(): { n: number; p50: number | null; p95: number | null } {
    return { n: this.buf.length, p50: percentile(this.buf, 0.5), p95: percentile(this.buf, 0.95) };
  }
}
