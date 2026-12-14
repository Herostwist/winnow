/**
 * The built-in model: a small trained classifier that ships inside the extension and runs in
 * the service worker. Nothing to install, no network, no extra permission.
 *
 * It scores a region in well under a millisecond, so it needs no queue, no deadline and no
 * concurrency limit. The weights (model/winnow-gbm.json, ~0.3 MB) are loaded on first use;
 * when the service worker is stopped and restarted they are loaded again (a few ms).
 *
 * Verdicts: 'ad' when the probability is at least the model's own `adAt` threshold (chosen in
 * training for ≥ 99.5% precision on sites it never saw), 'keep' at or below `keepAt`,
 * 'unsure' between. The user's "server confidence" threshold does not apply to it.
 */
import { READER_AT, READER_ON, readerScore } from './reader.ts';
import { readerCase } from '../../shared/policy.ts';
import { readerInput } from '../../shared/readerInput.ts';
import { BuiltinModel, type Weights } from '../../shared/builtinModel.ts';
import type { Judgement, JudgeBatch } from '../../shared/types.ts';
import { FRAME_AT, frameScore } from './frameScore.ts';
import { BackendError, type BackendInfo, type BackendStatus, type JudgeOutcome, type ModelBackend } from './types.ts';

export const WEIGHTS_PATH = 'model/winnow-gbm.json';

let shared: Promise<BuiltinModel> | null = null;
let loadMs = 0;

/** Load (once per service-worker lifetime) and return the model. */
export function loadBuiltin(fetchWeights: () => Promise<Weights> = defaultFetch): Promise<BuiltinModel> {
  if (!shared) {
    const t0 = performance.now();
    shared = fetchWeights()
      .then((w) => {
        const m = new BuiltinModel(w);
        loadMs = performance.now() - t0;
        return m;
      })
      .catch((e) => {
        shared = null;
        throw new BackendError('server-error', `The built-in model could not be loaded: ${e instanceof Error ? e.message : String(e)}`);
      });
  }
  return shared;
}

async function defaultFetch(): Promise<Weights> {
  const r = await fetch(chrome.runtime.getURL(WEIGHTS_PATH));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as Weights;
}

/** Map a probability to the public Judgement shape. `p` is the confidence in the verdict. */
export function toJudgement(pAd: number, verdict: 'ad' | 'keep' | 'unsure'): Judgement {
  const p = verdict === 'keep' ? 1 - pAd : verdict === 'ad' ? pAd : 0.5;
  return { verdict, p, pAd, source: 'builtin' };
}

export class BuiltinBackend implements ModelBackend {
  readonly kind = 'builtin';
  private readonly fetchWeights?: () => Promise<Weights>;
  constructor(fetchWeights?: () => Promise<Weights>) {
    this.fetchWeights = fetchWeights;
  }

  info(): BackendInfo {
    return { kind: 'builtin', model: 'Built-in model', timeoutMs: 5000, where: 'inside the extension' };
  }

  async judge(batch: JudgeBatch, signal: AbortSignal): Promise<JudgeOutcome> {
    const t0 = performance.now();
    const m = await loadBuiltin(this.fetchWeights);
    if (signal.aborted) throw new BackendError('aborted', 'cancelled');
    const verdicts: Record<string, Judgement> = {};
    for (const c of batch.candidates) {
      const s = m.scoreForPage(c.d, batch.context);
      const j = toJudgement(s.p, s.verdict);
      const fp = frameScore(c.d, s.p);
      if (fp !== undefined) j.frame = { p: fp, at: FRAME_AT };
      verdicts[c.id] = j;
    }
    // Round 8: the reader reads only the labels the gate set aside in its mid-band or a
    // word-reading veto dropped (policy L5, readerCase). Its thresholds ship with the model;
    // without them, or when it can't answer within its time limit, the gate decides alone.
    if (READER_ON) {
      const asked = batch.candidates.filter((c) => readerCase(c.d));
      const r = await readerScore(asked.map((c) => readerInput(c.d, { lang: batch.context.lang, title: batch.context.title })));
      if (r) asked.forEach((c, i) => (verdicts[c.id]!.reader = { p: r.p[i]!, ...READER_AT }));
    }
    return { verdicts, model: m.name, ms: performance.now() - t0 };
  }

  async status(): Promise<BackendStatus> {
    try {
      const m = await loadBuiltin(this.fetchWeights);
      return { ready: true, detail: `Built-in model ready (loaded in ${Math.max(1, Math.round(loadMs))} ms)`, model: m.name };
    } catch (e) {
      const err = e instanceof BackendError ? e : new BackendError('server-error', String(e));
      return { ready: false, detail: err.message, error: err.code };
    }
  }

  async warmup(): Promise<void> {
    await loadBuiltin(this.fetchWeights).catch(() => undefined);
  }
}
