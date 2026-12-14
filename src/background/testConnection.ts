/**
 * "Test connection": list models, then judge four sample regions exactly the way a page
 * scan does (one request per region, the full system prompt, the same request fields,
 * concurrent), and classify any failure precisely. One sample carries emoji and a long
 * text cut mid-character, like real pages. A pass therefore predicts a working scan.
 */
import type { CandidateIn } from '../shared/types.ts';
import { BackendError, type ModelBackend } from './backends/types.ts';

export interface ConnectionReport {
  ok: boolean;
  step: 'models' | 'inference' | 'done';
  code?: string;
  message: string;
  models?: string[];
  /** Wall time for the four concurrent requests. */
  ms?: number;
  /** Slowest single request. */
  maxMs?: number;
  sample?: Record<string, string>;
}

const link = (offsite: number, total: number, hosts: string[] = []) => ({ total, offsite, hosts });

export const SAMPLE: CandidateIn[] = [
  {
    id: 'c1',
    d: {
      kind: 'labelled', tag: 'div', w: 300, h: 250, pos: 'upper-right', fixed: false,
      text: 'Sponsored · Get 50% off running shoes this week only. Shop now',
      label: { text: 'sponsored', where: 'top', strength: 'strong', source: 'own' },
      links: link(2, 2, ['shoe-outlet.test']), frame: null, images: 1, alts: ['running shoes'], tokens: ['promo', 'box'], context: 'inside sidebar; before: div; after: div',
    },
  },
  {
    id: 'c2',
    d: {
      kind: 'card', tag: 'article', w: 640, h: 180, pos: 'middle-center', fixed: false,
      text: 'City council approves new cycle lanes on the high street after public consultation 🚲 — residents say the scheme is long overdue',
      label: null, links: link(0, 2), frame: null, images: 1, alts: ['cyclists'], tokens: ['story', 'card'], context: 'item 3 of 10 similar list items',
    },
  },
  {
    id: 'c3',
    d: {
      kind: 'iframe', tag: 'div', w: 728, h: 90, pos: 'top-center', fixed: false, text: '',
      label: null, links: link(0, 0), frame: { host: 'ads.adnetwork.test', offsite: true, title: '', embed: null, fullscreen: false },
      images: 0, alts: [], tokens: ['slot'], context: 'inside header; before: nav; after: div',
    },
  },
  {
    id: 'c4',
    d: {
      kind: 'card', tag: 'li', w: 300, h: 320, pos: 'middle-left', fixed: false,
      // Cut through an emoji on purpose: the request must still be accepted.
      text: `Hiking boots £89 ★★★★☆ 412 reviews 👍${'\ud83d'}`,
      label: null, links: link(0, 2), frame: null, images: 1, alts: ['boots'], tokens: ['product'], context: 'item 2 of 8 similar list items',
    },
  },
];

export async function testConnection(backend: ModelBackend): Promise<ConnectionReport> {
  const info = backend.info();
  let models: string[] = [];
  if (backend.listModels) {
    try {
      models = (await backend.listModels(AbortSignal.timeout(6000))).map((m) => m.id);
    } catch (e) {
      const err = e instanceof BackendError ? e : new BackendError('unreachable', String(e));
      if (err.code === 'timeout') return { ok: false, step: 'models', code: 'timeout', message: 'The server did not answer within 6 s.' };
      return { ok: false, step: 'models', code: err.code, message: err.message };
    }
  }
  if (!info.model) {
    return { ok: false, step: 'models', code: 'not-configured', message: models.length ? 'Connected. Now choose a model.' : 'Connected, but the server lists no models.', models };
  }
  if (models.length && !models.includes(info.model)) {
    return { ok: false, step: 'models', code: 'model-missing', message: `The server doesn’t list “${info.model}”. Pick one of its models.`, models };
  }
  const started = performance.now();
  const deadline = Math.max(info.timeoutMs, 60000);
  const results = await Promise.all(
    SAMPLE.map(async (c) => {
      const t = performance.now();
      try {
        const out = await backend.judge({ candidates: [c], context: { host: 'example.test', title: 'Local news', lang: 'en' } }, AbortSignal.timeout(deadline));
        return { id: c.id, ok: true as const, v: out.verdicts[c.id], ms: performance.now() - t };
      } catch (e) {
        return { id: c.id, ok: false as const, err: e instanceof BackendError ? e : new BackendError('server-error', String(e)), ms: performance.now() - t };
      }
    }),
  );
  const ms = Math.round(performance.now() - started);
  const maxMs = Math.round(Math.max(...results.map((r) => r.ms)));
  const failed = results.find((r) => !r.ok);
  if (failed && !failed.ok) {
    const err = failed.err;
    if (err.code === 'timeout') return { ok: false, step: 'inference', code: 'timeout', message: `The model didn’t answer within ${Math.round(deadline / 1000)} s. It may still be loading — try again in a minute.`, models, ms };
    return { ok: false, step: 'inference', code: err.code, message: err.message, models, ms };
  }
  const sample: Record<string, string> = {};
  for (const r of results) if (r.ok && r.v) sample[r.id] = `${r.v.verdict} ${Math.round(r.v.p * 100)}%`;
  const v = (id: string) => results.find((r) => r.id === id && r.ok) as { v?: { verdict: string } } | undefined;
  const sane = v('c1')?.v?.verdict === 'ad' && v('c2')?.v?.verdict !== 'ad' && v('c4')?.v?.verdict !== 'ad';
  const slow = maxMs > info.timeoutMs * 0.6;
  return {
    ok: true,
    step: 'done',
    message: sane
      ? `Working. Four regions judged in ${(ms / 1000).toFixed(1)} s (slowest ${(maxMs / 1000).toFixed(1)} s).${slow ? ' That is close to the time limit; a smaller model or a quieter server will help.' : ''}`
      : `Connected (${(ms / 1000).toFixed(1)} s), but the model got the samples wrong. It may be too small or not instruction-tuned.`,
    models,
    ms,
    maxMs,
    sample,
  };
}
