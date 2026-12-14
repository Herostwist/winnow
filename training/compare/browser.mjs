// Chromium timing and parity for each local export. Fulfil every request in memory.
import { chromium } from 'playwright';
import { build } from 'esbuild';
import fs from 'node:fs';
const data = 'training/data/compare/';
const [name, format] = process.argv.slice(2);
if (!['distilbert', 'e5'].includes(name) || !['int8', 'uint8'].includes(format))
  throw Error('model and format required');
const dir = '.cache/compare/' + name + '/';
const predictions = JSON.parse(fs.readFileSync(data + name + '-' + format + '.scores.json'));
const audit = process.argv.includes('--audit');
const decisions = audit ? JSON.parse(fs.readFileSync(data + 'baseline.json')) : null;
const rows = fs
  .readFileSync(data + 'rows.jsonl', 'utf8')
  .trim()
  .split('\n')
  .map(JSON.parse);
const selected = audit
  ? rows.filter((r) => decisions[r.id]?.ask)
  : rows
      .filter((r) => r.group === 'test')
      .filter((_, i) => i % 83 === 0)
      .slice(0, 30);
const samples = selected.map((r) => ({ text: r.text, p: predictions[r.id][3] }));
const bundle = await build({
  stdin: {
    contents: "import {Tokenizer} from '@huggingface/tokenizers'; window.Tokenizer=Tokenizer;",
    resolveDir: process.cwd(),
  },
  platform: 'browser',
  bundle: true,
  write: false,
});
const files = {
  '/': '<!doctype html><title>Local benchmark</title>',
  '/tokenizer.js': bundle.outputFiles[0].text,
  '/runtime.js': fs.readFileSync('node_modules/onnxruntime-web/dist/ort.wasm.min.js'),
  '/ort-wasm-simd-threaded.mjs': fs.readFileSync(
    'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs',
  ),
  '/ort-wasm-simd-threaded.wasm': fs.readFileSync(
    'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
  ),
  '/model': fs.readFileSync(dir + format + '.onnx'),
  '/tok': fs.readFileSync(dir + 'tokenizer.json'),
  '/config': fs.readFileSync(dir + 'tokenizer_config.json'),
};
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    if (url.hostname !== 'benchmark.invalid' || !Object.hasOwn(files, path)) return route.abort();
    const contentType =
      path === '/'
        ? 'text/html'
        : path.endsWith('js')
          ? 'text/javascript'
          : path.endsWith('.wasm')
            ? 'application/wasm'
            : 'application/octet-stream';
    return route.fulfill({
      contentType,
      headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' },
      body: files[path],
    });
  });
  await page.goto('https://benchmark.invalid/');
  await page.addScriptTag({ url: '/tokenizer.js' });
  await page.addScriptTag({ url: '/runtime.js' });
  const result = await page.evaluate(async (samples) => {
    const t = performance.now();
    ort.env.wasm.numThreads = self.crossOriginIsolated ? 3 : 1;
    ort.env.wasm.wasmPaths = location.origin + '/';
    const tok = new Tokenizer(await (await fetch('/tok')).json(), await (await fetch('/config')).json());
    const session = await ort.InferenceSession.create(
      new Uint8Array(await (await fetch('/model')).arrayBuffer()),
      { executionProviders: ['wasm'] },
    );
    const startupMs = performance.now() - t,
      ms = [],
      errors = [],
      scores = [];
    for (const sample of samples) {
      const start = performance.now();
      let { ids } = tok.encode(sample.text, { add_special_tokens: true });
      if (ids.length > 128) ids = [...ids.slice(0, 127), ids.at(-1)];
      const input_ids = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]);
      const attention_mask = new ort.Tensor('int64', new BigInt64Array(ids.length).fill(1n), [1, ids.length]);
      const out = await session.run({ input_ids, attention_mask });
      const l = Array.from(out.logits.data);
      if (l.length !== 4 || !l.every(Number.isFinite)) throw Error('bad logits');
      const p = 1 / l.reduce((s, v) => s + Math.exp(v - l[3]), 0);
      scores.push(p);
      errors.push(Math.abs(sample.p - p));
      ms.push(performance.now() - start);
    }
    const firstMs = ms.shift();
    ms.sort((a, b) => a - b);
    return {
      startupMs,
      firstMs,
      threads: ort.env.wasm.numThreads,
      medianMs: ms[Math.floor(ms.length * 0.5)],
      p95Ms: ms[Math.floor(ms.length * 0.95)],
      maxDelta: Math.max(...errors),
      n: samples.length,
      scores,
    };
  }, samples);
  const { scores } = result;
  delete result.scores;
  if (audit) {
    const tag = name + '-' + format;
    const at = JSON.parse(fs.readFileSync(data + 'results.json'))[tag].at;
    const negatives = selected.flatMap((r, i) => (r.group === 'cal' && r.cls !== 'advert' ? [scores[i]] : []));
    const browserAt = negatives.length ? Math.max(0.95, ...negatives) : 1;
    const counts = (group, limit) => {
      const out = {};
      selected.forEach((r, i) => {
        if (r.group === group && scores[i] > limit) out[r.cls] = (out[r.cls] ?? 0) + 1;
      });
      return out;
    };
    Object.assign(result, {
      at,
      browserAt,
      calAtNative: counts('cal', at),
      testAtNative: counts('test', at),
      testAtBrowser: counts('test', browserAt),
      changed: selected.filter((r, i) => r.group === 'test' && scores[i] > at !== samples[i].p > at).length,
    });
    fs.writeFileSync(
      data + tag + '.audit.json',
      JSON.stringify({ ...result, scores: Object.fromEntries(selected.map((r, i) => [r.id, scores[i]])) }),
    );
  }
  console.log(name, format, result);
  if (!audit) fs.writeFileSync(data + name + '-' + format + '.browser.json', JSON.stringify(result));
} finally {
  await browser.close();
}
