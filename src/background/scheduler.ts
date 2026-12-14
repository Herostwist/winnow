/**
 * Batch scheduler with stale-answer rejection.
 *
 *  - Jobs are usually one region each (one model request). A global concurrency cap
 *    (default 4) keeps many tabs from swamping a local GPU while letting servers that
 *    batch concurrent requests (oMLX, llama.cpp --parallel, vLLM) work on several at
 *    once; the active tab's queue is served first, then tabs take turns.
 *  - Every batch carries {tab, frame, docId, generation}. A batch is dropped (and
 *    its in-flight request aborted) as soon as the frame reports a different
 *    document or a newer generation; results are re-checked before delivery.
 *  - Each batch gets a hard deadline; on expiry it fails with `timeout` and the
 *    regions stay visible.
 *
 * Pure logic, no chrome.* — unit tested in tests/unit/scheduler.test.ts.
 */
import type { BatchTag, JudgeBatch } from '../shared/types.ts';
import { BackendError, type JudgeOutcome } from './backends/types.ts';

export type RunFn = (batch: JudgeBatch, signal: AbortSignal, tag: BatchTag) => Promise<JudgeOutcome>;

export type ScheduleResult =
  | { ok: true; outcome: JudgeOutcome }
  | { ok: false; error: BackendError; stale: boolean };

interface Job {
  tag: BatchTag;
  batch: JudgeBatch;
  resolve: (r: ScheduleResult) => void;
  ctrl: AbortController;
  enqueuedAt: number;
}

interface DocState {
  docId: string;
  generation: number;
  /** Restored after a service-worker restart: any live frame may replace it. */
  soft?: boolean;
}

export interface SchedulerOptions {
  run: RunFn;
  deadlineMs: () => number;
  /** Global cap on concurrent jobs (a number, or read at pump time). */
  maxConcurrent?: number | (() => number);
  /** Cap per tab; defaults to the global cap. */
  perTab?: number;
  activeTab?: () => number | undefined;
}

export class Scheduler {
  private queues = new Map<number, Job[]>();
  private running = new Set<Job>();
  private docs = new Map<string, DocState>(); // key `${tab}:${frame}`
  private readonly opts: SchedulerOptions;
  private turn = 0;

  constructor(opts: SchedulerOptions) {
    this.opts = { maxConcurrent: 4, ...opts };
  }

  private cap(): number {
    const m = this.opts.maxConcurrent;
    return Math.max(1, Math.round(typeof m === 'function' ? m() : (m ?? 4)));
  }

  private runningFor(tab: number): number {
    let n = 0;
    for (const j of this.running) if (j.tag.tabId === tab) n++;
    return n;
  }

  /** Record the current document/generation of a frame; aborts work for older ones. */
  register(tabId: number, frameId: number, docId: string, generation: number, soft = false): void {
    const key = `${tabId}:${frameId}`;
    const prev = this.docs.get(key);
    if (prev && prev.docId === docId && prev.generation >= generation) return;
    this.docs.set(key, { docId, generation, soft });
    this.purge((j) => j.tag.tabId === tabId && j.tag.frameId === frameId && !this.isCurrent(j.tag));
  }

  /** Forget a tab entirely (closed) or a frame's documents (navigated away). */
  dropTab(tabId: number): void {
    for (const key of [...this.docs.keys()]) if (key.startsWith(`${tabId}:`)) this.docs.delete(key);
    this.purge((j) => j.tag.tabId === tabId);
  }

  /** On a top-level navigation every frame of the tab is gone. */
  dropFramesExcept(tabId: number, frameId: number, docId: string): void {
    for (const [key, st] of [...this.docs]) {
      if (!key.startsWith(`${tabId}:`)) continue;
      if (key === `${tabId}:${frameId}` && st.docId === docId) continue;
      if (key !== `${tabId}:${frameId}`) this.docs.delete(key);
    }
    this.purge((j) => j.tag.tabId === tabId && !this.isCurrent(j.tag));
  }

  isCurrent(tag: BatchTag): boolean {
    const st = this.docs.get(`${tag.tabId}:${tag.frameId}`);
    return !!st && st.docId === tag.docId && st.generation === tag.generation;
  }

  submit(tag: BatchTag, batch: JudgeBatch): Promise<ScheduleResult> {
    const key = `${tag.tabId}:${tag.frameId}`;
    const known = this.docs.get(key);
    // Unknown frame, or one restored after a worker restart: the sender is live, trust it.
    if (!known || known.soft || (known.docId === tag.docId && known.generation < tag.generation)) {
      this.docs.set(key, { docId: tag.docId, generation: tag.generation });
    }
    if (!this.isCurrent(tag)) return Promise.resolve(staleResult());
    return new Promise((resolve) => {
      const job: Job = { tag, batch, resolve, ctrl: new AbortController(), enqueuedAt: Date.now() };
      const q = this.queues.get(tag.tabId) ?? [];
      q.push(job);
      this.queues.set(tag.tabId, q);
      this.pump();
    });
  }

  get pending(): number {
    let n = this.running.size;
    for (const q of this.queues.values()) n += q.length;
    return n;
  }

  private purge(pred: (j: Job) => boolean): void {
    for (const [tab, q] of this.queues) {
      const keep: Job[] = [];
      for (const j of q) {
        if (pred(j)) j.resolve(staleResult());
        else keep.push(j);
      }
      if (keep.length) this.queues.set(tab, keep);
      else this.queues.delete(tab);
    }
    for (const j of this.running.values()) {
      if (pred(j)) j.ctrl.abort(new BackendError('stale', 'Document changed'));
    }
  }

  private nextJob(): Job | undefined {
    const active = this.opts.activeTab?.();
    const perTab = this.opts.perTab ?? this.cap();
    let order = [...this.queues.keys()].filter((t) => this.runningFor(t) < perTab);
    // Round-robin between background tabs; the active tab always goes first.
    if (order.length > 1) {
      const k = this.turn++ % order.length;
      order = [...order.slice(k), ...order.slice(0, k)];
    }
    if (active !== undefined && order.includes(active)) {
      order.splice(order.indexOf(active), 1);
      order.unshift(active);
    }
    for (const tab of order) {
      const q = this.queues.get(tab)!;
      const job = q.shift();
      if (!q.length) this.queues.delete(tab);
      if (job) return job;
    }
    return undefined;
  }

  private pump(): void {
    while (this.running.size < this.cap()) {
      const job = this.nextJob();
      if (!job) return;
      if (!this.isCurrent(job.tag)) {
        job.resolve(staleResult());
        continue;
      }
      this.running.add(job);
      void this.execute(job);
    }
  }

  private async execute(job: Job): Promise<void> {
    const deadline = this.opts.deadlineMs();
    const timer = setTimeout(() => job.ctrl.abort(new BackendError('timeout', `No answer within ${Math.round(deadline / 1000)} s`)), deadline);
    let result: ScheduleResult;
    try {
      const outcome = await this.opts.run(job.batch, job.ctrl.signal, job.tag);
      if (job.ctrl.signal.aborted) throw job.ctrl.signal.reason;
      // Drop verdicts for ids we never sent (defence in depth; backends validate too).
      const sent = new Set(job.batch.candidates.map((c) => c.id));
      for (const id of Object.keys(outcome.verdicts)) if (!sent.has(id)) delete outcome.verdicts[id];
      result = this.isCurrent(job.tag) ? { ok: true, outcome } : staleResult();
    } catch (e) {
      let err: BackendError;
      if (e instanceof BackendError) err = e;
      else if (job.ctrl.signal.aborted && job.ctrl.signal.reason instanceof BackendError) err = job.ctrl.signal.reason;
      else err = new BackendError('server-error', e instanceof Error ? e.message : String(e));
      const stale = err.code === 'stale' || !this.isCurrent(job.tag);
      result = { ok: false, error: stale ? new BackendError('stale', 'Document changed') : err, stale };
    } finally {
      clearTimeout(timer);
      this.running.delete(job);
    }
    job.resolve(result);
    this.pump();
  }
}

function staleResult(): ScheduleResult {
  return { ok: false, error: new BackendError('stale', 'Document changed'), stale: true };
}
