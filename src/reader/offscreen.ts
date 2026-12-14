/**
 * Round 7: the reader model's runtime, in an offscreen document (a service worker can't start
 * the WASM threads ONNX Runtime uses). Everything it loads ships inside the extension: the
 * ONNX model, its tokenizer and ONNX Runtime's WASM (dist/ort/). It makes no network request.
 * Extension pages are cross-origin isolated (manifest COOP/COEP, added by the build when the
 * reader ships), which is what gives WASM its threads; without isolation it runs on one thread.
 *
 * Messages (from the service worker only): {target:'reader', type:'score', texts} → {p, ms}
 * where p[i] is the model's probability that unit i is an advert; {type:'status'} → readiness.
 */
import * as ort from 'onnxruntime-web/wasm';
import { Tokenizer } from '@huggingface/tokenizers';
import { READER_MAX_TOKENS } from '../shared/readerInput.ts';

interface Loaded {
  session: ort.InferenceSession;
  tokenizer: Tokenizer;
  loadMs: number;
  threads: number;
}
let loading: Promise<Loaded> | null = null;

async function local(path: string): Promise<Response> {
  const r = await fetch(chrome.runtime.getURL(path)); // a file inside the extension
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r;
}

function load(): Promise<Loaded> {
  loading ??= (async () => {
    const t0 = performance.now();
    ort.env.wasm.wasmPaths = chrome.runtime.getURL('ort/');
    const threads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
    ort.env.wasm.numThreads = threads;
    ort.env.wasm.proxy = false;
    const [model, tok, cfg] = await Promise.all([
      local('model/reader/reader.onnx').then((r) => r.arrayBuffer()),
      local('model/reader/tokenizer.json').then((r) => r.json()),
      local('model/reader/tokenizer_config.json').then((r) => r.json()),
    ]);
    const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    const tokenizer = new Tokenizer(tok, cfg);
    return { session, tokenizer, loadMs: performance.now() - t0, threads };
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** Token ids for each text, padded to the longest in the batch (at most READER_MAX_TOKENS). */
export function encodeBatch(tokenizer: Tokenizer, texts: string[]): { ids: BigInt64Array; mask: BigInt64Array; len: number } {
  const enc = texts.map((t) => {
    const e = tokenizer.encode(t, { add_special_tokens: true });
    let ids = e.ids;
    if (ids.length > READER_MAX_TOKENS) ids = [...ids.slice(0, READER_MAX_TOKENS - 1), ids[ids.length - 1]!]; // keep </s>
    return ids;
  });
  const len = Math.max(1, ...enc.map((e) => e.length));
  const ids = new BigInt64Array(texts.length * len).fill(1n); // <pad> = 1 in XLM-R vocabularies (kept at 1 by pruning)
  const mask = new BigInt64Array(texts.length * len);
  enc.forEach((e, i) => e.forEach((id, j) => ((ids[i * len + j] = BigInt(id)), (mask[i * len + j] = 1n))));
  return { ids, mask, len };
}

async function score(texts: string[]): Promise<{ p: number[]; ms: number; loadMs: number; threads: number }> {
  const m = await load();
  const t0 = performance.now();
  const { ids, mask, len } = encodeBatch(m.tokenizer, texts);
  const out = await m.session.run({
    input_ids: new ort.Tensor('int64', ids, [texts.length, len]),
    attention_mask: new ort.Tensor('int64', mask, [texts.length, len]),
  });
  const logits = out.logits!.data as Float32Array; // [n, 2]
  const p = texts.map((_, i) => {
    const a = logits[i * 2]!, b = logits[i * 2 + 1]!;
    return 1 / (1 + Math.exp(a - b));
  });
  return { p, ms: performance.now() - t0, loadMs: m.loadMs, threads: m.threads };
}

chrome.runtime.onMessage.addListener((msg: { target?: string; type?: string; texts?: unknown }, sender, reply) => {
  if (msg?.target !== 'reader' || sender.id !== chrome.runtime.id || sender.tab) return false;
  if (msg.type === 'status') {
    load().then((m) => reply({ ok: true, loadMs: m.loadMs, threads: m.threads, isolated: self.crossOriginIsolated }), (e) => reply({ ok: false, error: String(e) }));
    return true;
  }
  if (msg.type === 'score' && Array.isArray(msg.texts) && msg.texts.length <= 64 && msg.texts.every((t) => typeof t === 'string')) {
    score(msg.texts as string[]).then(reply, (e) => reply({ error: String(e) }));
    return true;
  }
  return false;
});
