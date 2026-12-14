import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scheduler, type RunFn } from '../../src/background/scheduler.ts';
import { BackendError } from '../../src/background/backends/types.ts';
import type { BatchTag, JudgeBatch } from '../../src/shared/types.ts';

const batch = (n = 1): JudgeBatch => ({
  candidates: Array.from({ length: n }, (_, i) => ({
    id: `c${i + 1}`,
    d: { kind: 'card', tag: 'div', w: 1, h: 1, pos: '', fixed: false, text: '', label: null, links: { total: 0, offsite: 0, hosts: [] }, frame: null, images: 0, alts: [], tokens: [], context: '' },
  })),
  context: { host: 'x.test', title: '', lang: '' },
});
const tag = (over: Partial<BatchTag> = {}): BatchTag => ({ tabId: 1, frameId: 0, docId: 'doc-a', generation: 0, batchId: 1, ...over });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function deferredRun() {
  const calls: { resolve: () => void; signal: AbortSignal; tag: BatchTag }[] = [];
  const run = (b: JudgeBatch, signal: AbortSignal, t: BatchTag) =>
    new Promise<{ verdicts: Record<string, { verdict: 'ad'; p: number }>; model: string; ms: number }>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
      calls.push({ resolve: () => resolve({ verdicts: Object.fromEntries(b.candidates.map((c) => [c.id, { verdict: 'ad', p: 0.95 }])), model: 'm', ms: 1 }), signal, tag: t });
    });
  return { calls, run };
}

test('delivers verdicts for a current document', async () => {
  const { calls, run } = deferredRun();
  const s = new Scheduler({ run, deadlineMs: () => 1000 });
  s.register(1, 0, 'doc-a', 0);
  const p = s.submit(tag(), batch(2));
  await sleep(1);
  calls[0]!.resolve();
  const r = await p;
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(Object.keys(r.outcome.verdicts), ['c1', 'c2']);
});

test('perTab caps outstanding jobs per tab; FIFO within a tab', async () => {
  const { calls, run } = deferredRun();
  const s = new Scheduler({ run, deadlineMs: () => 1000, maxConcurrent: 4, perTab: 1 });
  s.register(1, 0, 'doc-a', 0);
  const p1 = s.submit(tag({ batchId: 1 }), batch());
  const p2 = s.submit(tag({ batchId: 2 }), batch());
  await sleep(1);
  assert.equal(calls.length, 1, 'second batch waits');
  calls[0]!.resolve();
  await p1;
  await sleep(1);
  assert.equal(calls.length, 2);
  assert.equal(calls[1]!.tag.batchId, 2);
  calls[1]!.resolve();
  assert.equal((await p2).ok, true);
});

test('navigating to a new document aborts in-flight work and drops queued batches', async () => {
  const { calls, run } = deferredRun();
  const s = new Scheduler({ run, deadlineMs: () => 1000 });
  s.register(1, 0, 'doc-a', 0);
  const p1 = s.submit(tag(), batch());
  const p2 = s.submit(tag({ batchId: 2 }), batch());
  await sleep(1);
  s.register(1, 0, 'doc-b', 0);
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(calls[0]!.signal.aborted, true);
  assert.deepEqual([r1.ok, r2.ok], [false, false]);
  if (!r1.ok) assert.equal(r1.stale, true);
  if (!r2.ok) assert.equal(r2.stale, true);
});

test('a newer generation (SPA navigation) makes older answers stale even if they arrive', async () => {
  let release: () => void = () => {};
  const s = new Scheduler({
    run: () => new Promise((r) => (release = () => r({ verdicts: { c1: { verdict: 'ad', p: 0.9 } }, model: 'm', ms: 1 }))),
    deadlineMs: () => 1000,
  });
  s.register(1, 0, 'doc-a', 0);
  const p = s.submit(tag({ generation: 0 }), batch());
  await sleep(1);
  // Generation bump arrives while the model is answering; the run fn ignores abort here.
  s.register(1, 0, 'doc-a', 1);
  release();
  const r = await p;
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.stale, true);
});

test('submissions for a stale generation are refused immediately', async () => {
  const s = new Scheduler({ run: async () => ({ verdicts: {}, model: 'm', ms: 1 }), deadlineMs: () => 1000 });
  s.register(1, 0, 'doc-a', 3);
  const r = await s.submit(tag({ generation: 2 }), batch());
  assert.equal(r.ok, false);
});

test('deadline produces a timeout error, not a stale one', async () => {
  const { run } = deferredRun();
  const s = new Scheduler({ run, deadlineMs: () => 20 });
  s.register(1, 0, 'doc-a', 0);
  const r = await s.submit(tag(), batch());
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.error.code, 'timeout');
    assert.equal(r.stale, false);
  }
});

test('verdicts for ids not in the batch are dropped', async () => {
  const s = new Scheduler({
    run: async () => ({ verdicts: { c1: { verdict: 'ad', p: 0.9 }, c99: { verdict: 'ad', p: 0.9 } }, model: 'm', ms: 1 }),
    deadlineMs: () => 1000,
  });
  s.register(1, 0, 'doc-a', 0);
  const r = await s.submit(tag(), batch(1));
  assert.equal(r.ok, true);
  if (r.ok) assert.deepEqual(Object.keys(r.outcome.verdicts), ['c1']);
});

test('backend errors are passed through with their code', async () => {
  const s = new Scheduler({
    run: async () => {
      throw new BackendError('unreachable', 'down');
    },
    deadlineMs: () => 1000,
  });
  s.register(1, 0, 'doc-a', 0);
  const r = await s.submit(tag(), batch());
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.error.code, 'unreachable');
});

test('global concurrency cap and active-tab priority', async () => {
  const { calls, run } = deferredRun();
  let active = 3;
  const s = new Scheduler({ run, deadlineMs: () => 1000, maxConcurrent: 1, activeTab: () => active });
  for (const t of [1, 2, 3]) s.register(t, 0, 'd', 0);
  const p1 = s.submit(tag({ tabId: 1, docId: 'd' }), batch());
  const p2 = s.submit(tag({ tabId: 2, docId: 'd' }), batch());
  const p3 = s.submit(tag({ tabId: 3, docId: 'd' }), batch());
  await sleep(1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.tag.tabId, 1, 'first submission already started');
  calls[0]!.resolve();
  await p1;
  await sleep(1);
  assert.equal(calls[1]!.tag.tabId, 3, 'active tab jumps the queue');
  active = 2;
  calls[1]!.resolve();
  await p3;
  await sleep(1);
  calls[2]!.resolve();
  assert.equal((await p2).ok, true);
});

test('closing a tab resolves its pending work as stale', async () => {
  const { run } = deferredRun();
  const s = new Scheduler({ run, deadlineMs: () => 1000 });
  s.register(1, 0, 'doc-a', 0);
  const p = s.submit(tag(), batch());
  await sleep(1);
  s.dropTab(1);
  const r = await p;
  assert.equal(r.ok, false);
  assert.equal(s.pending, 0);
});

test('several jobs of one tab run concurrently up to the global cap', async () => {
  let running = 0;
  let peak = 0;
  const run: RunFn = async () => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 20));
    running--;
    return { verdicts: {}, model: 'm', ms: 1 };
  };
  const s = new Scheduler({ run, deadlineMs: () => 1000, maxConcurrent: () => 3 });
  s.register(1, 0, 'd', 0);
  const tag = (b: number) => ({ tabId: 1, frameId: 0, docId: 'd', generation: 0, batchId: b });
  await Promise.all([1, 2, 3, 4, 5, 6].map((b) => s.submit(tag(b), { candidates: [], context: { host: 'x', title: '', lang: '' } })));
  assert.equal(peak, 3);
});
