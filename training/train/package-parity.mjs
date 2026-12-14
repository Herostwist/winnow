// Verify the service worker in an extracted ZIP against the training
// reference and TypeScript scorer. Does not load any sites from the dataset.
// WINNOW_DIST=/path/to/extracted-zip node --experimental-strip-types training/train/package-parity.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BuiltinModel } from '../../src/shared/builtinModel.ts';
import { configure, launchWithExtension, tabIdForPage } from '../../tests/harness.mjs';

assert(process.env.WINNOW_DIST, 'Set WINNOW_DIST to the extracted package');
const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = path.resolve(process.env.WINNOW_DIST);
const weights = readFileSync(path.join(dist, 'model/winnow-gbm.json'));
assert(weights.equals(readFileSync(path.join(root, 'assets/model/winnow-gbm.json'))), 'Unexpected packaged weights');
const model = new BuiltinModel(JSON.parse(weights));
const rows = readFileSync(path.join(root, 'training/data/dataset.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const buf = readFileSync(path.join(root, 'training/results/p_gbm.npy'));
const py = new Float64Array(buf.buffer.slice(buf.byteOffset + 10 + buf.readUInt16LE(8), buf.byteOffset + buf.length));
assert(rows.length && rows.length === py.length, 'Wrong reference length');

// Batch only candidates from the same page context. Preserve the original
// index to compare every individual prediction after reordering.
const pages = new Map();
for (const [i, row] of rows.entries()) {
  const key = JSON.stringify(row.context);
  if (!pages.has(key)) pages.set(key, []);
  pages.get(key).push({ id: String(i), d: row.desc });
}
const app = await launchWithExtension({ dist, headless: true, offline: true, mapAll: true });
try {
  await configure(app.sw, { mode: 'manual', labelLog: false, debug: false, backend: { kind: 'builtin', hybrid: false } }, '');
  const url = 'http://score.test/';
  const page = await app.context.newPage();
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Test</title>' }));
  await page.goto(url);
  const tabId = await tabIdForPage(app.sw, page);
  assert(tabId >= 0);
  let batches = 0, capped = 0, maxRawError = 0, maxServiceError = 0;
  const seen = new Set();
  for (const [key, cards] of pages) {
    for (let start = 0; start < cards.length; start += 32) {
      const batch = { context: JSON.parse(key), candidates: cards.slice(start, start + 32) };
      const msg = { type: 'judge', docId: 'offline-score', generation: 1, batchId: ++batches, batch };
      const result = await app.sw.evaluate(async ({ tabId, msg }) => {
        const [frame] = await chrome.scripting.executeScript({
          target: { tabId, frameIds: [0] },
          // executeScript drops null-valued object properties from structured
          // args. Preserve explicit nulls (notably frame.embed) up to the
          // real content-to-worker message, just as the extension does.
          func: json => chrome.runtime.sendMessage(JSON.parse(json)),
          args: [JSON.stringify(msg)],
        });
        return frame.result;
      }, { tabId, msg });
      assert(result?.ok && !result.escalate?.length, 'Failed built-in batch ' + batches);
      assert.equal(Object.keys(result.verdicts).length, batch.candidates.length);
      for (const { id, d } of batch.candidates) {
        const actual = result.verdicts[id];
        assert(!seen.has(id) && actual?.source === 'builtin' && Number.isFinite(actual.pAd), 'Invalid result at ' + id);
        seen.add(id);
        const raw = model.score(d, batch.context);
        const expected = model.scoreForPage(d, batch.context);
        assert.equal(actual.verdict, expected.verdict, 'Worker verdict at row ' + id);
        assert(expected.p <= raw.p, 'Page adjustment increased probability at row ' + id);
        if (expected.p < raw.p) capped++;
        maxRawError = Math.max(maxRawError, Math.abs(raw.p - py[Number(id)]));
        maxServiceError = Math.max(maxServiceError, Math.abs(actual.pAd - expected.p));
      }
    }
  }
  console.log({ rows: seen.size, contexts: pages.size, batches, capped, maxRawError, maxServiceError });
  assert.equal(seen.size, rows.length);
  assert(maxRawError <= 1e-4 && maxServiceError <= 1e-10);
} finally {
  await app.close();
}
