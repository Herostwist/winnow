// Round 7: the reader model in the extension, measured on a build that includes one (headless).
//   WINNOW_DIST=<build with WINNOW_READER> node scripts/reader-measure.mjs <parity-texts.json> <parity-py.json>
// Reports: zip size the reader adds, cold start (offscreen document → model ready), time per
// call for 1, 10 and 40 units, and the largest difference from Python's logits.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { launchWithExtension, DIST } from '../tests/harness.mjs';

const [textsFile, pyFile] = process.argv.slice(2);
const texts = JSON.parse(fs.readFileSync(textsFile, 'utf8'));
const py = JSON.parse(fs.readFileSync(pyFile, 'utf8'));
const added = ['reader.js', 'reader.html', 'ort', 'model/reader'].flatMap((p) => {
  const f = path.join(DIST, p);
  return fs.statSync(f).isDirectory() ? fs.readdirSync(f).map((x) => path.join(f, x)) : [f];
});
const zipBytes = added.reduce((s, f) => s + zlib.deflateRawSync(fs.readFileSync(f), { level: 9 }).length, 0);
const rawBytes = added.reduce((s, f) => s + fs.statSync(f).size, 0);

const app = await launchWithExtension({ headless: true });
const r = await app.sw.evaluate(async ({ texts }) => {
  const t0 = performance.now();
  await chrome.offscreen.createDocument({ url: 'reader.html', reasons: [chrome.offscreen.Reason.WORKERS], justification: 'measure' });
  const status = await chrome.runtime.sendMessage({ target: 'reader', type: 'status' });
  const cold = performance.now() - t0;
  const timing = {};
  for (const n of [1, 10, 40]) {
    const batch = Array.from({ length: n }, (_, i) => texts[i % texts.length]);
    const ms = [];
    for (let k = 0; k < 5; k++) {
      const s = performance.now();
      const res = await chrome.runtime.sendMessage({ target: 'reader', type: 'score', texts: batch });
      if (!res?.p) throw new Error(JSON.stringify(res));
      ms.push(performance.now() - s);
    }
    ms.sort((a, b) => a - b);
    timing[n] = { medianMs: Math.round(ms[2]), perUnitMs: +(ms[2] / n).toFixed(1) };
  }
  // One at a time, for parity with Python (which ran each text unpadded).
  const ps = [];
  for (const t of texts) ps.push((await chrome.runtime.sendMessage({ target: 'reader', type: 'score', texts: [t] })).p[0]);
  return { status, coldMs: Math.round(cold), timing, ps };
}, { texts });
await app.close();
const pyP = py.map((o) => 1 / (1 + Math.exp(o.logits[0] - o.logits[1])));
const maxDiff = Math.max(...r.ps.map((p, i) => Math.abs(p - pyP[i])));
console.log(JSON.stringify({ zipAddedMB: +(zipBytes / 1e6).toFixed(1), unpackedAddedMB: +(rawBytes / 1e6).toFixed(1), coldStartMs: r.coldMs, threads: r.status.threads, isolated: r.status.isolated, timing: r.timing, parityMaxAbsDiffP: maxDiff }, null, 1));
