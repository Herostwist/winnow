// Held-out real-site evaluation against teacher labels.
//
//   node --experimental-strip-types training/eval/heldout.mjs                 # built-in model only
//   node --experimental-strip-types training/eval/heldout.mjs --server Qwen3.5-4B-4bit [--hybrid]
//   (or: npm run eval -- --set heldout [--server <model>])
//
// Rows: the test split of training/data/dataset.jsonl (sites never trained on, including every
// Italian and Japanese site), regions the never-hide (F) rules do not settle. Ground truth is
// the teacher's label (`ad` vs `keep`; teacher-`unsure` rows are reported but not scored).
//
// Compares decision policies on the same rows:
//   builtin     hide = built-in model says ad (what ships when BUILTIN_REQUIRES_PERMIT is false)
//   builtin+P   hide = built-in model says ad AND a PERMIT rule holds
//   P-only      hide = a PERMIT rule holds (what a model that says "ad" to everything gives)
//   server+P    hide = the server model (product prompt and request path) says ad ≥ 0.7 AND PERMIT
//               (the shipped server-only policy)
//   server      hide = the server model says ad ≥ 0.7 (no PERMIT rule)
//   hybrid+P    shipped builtin, plus server+P on the regions the built-in model left unsure
//   hybrid      shipped builtin, plus server (no PERMIT rule) on the unsure regions
// Writes training/results/heldout[-<model>].json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BuiltinModel } from '../../src/shared/builtinModel.ts';
import { forbidden, permitted, BUILTIN_REQUIRES_PERMIT } from '../../src/shared/policy.ts';
import { ServerBackend } from '../../src/background/backends/server.ts';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const opt = (k, d) => {
  const i = argv.indexOf(`--${k}`);
  return i < 0 ? d : argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true;
};
const SERVER = opt('server', null);
const HYBRID_ONLY = opt('hybrid', false) === true; // ask the server only about the unsure band
const WEIGHTS = opt('weights', path.join(REPO, 'assets', 'model', 'winnow-gbm.json'));
const SPLIT = opt('split', 'test');
const CONC = Number(opt('conc', 4));
const THRESHOLD = 0.7;

const rows = fs
  .readFileSync(path.join(REPO, 'training', 'data', 'dataset.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l))
  .filter((r) => r.split === SPLIT);
const model = new BuiltinModel(JSON.parse(fs.readFileSync(WEIGHTS, 'utf8')));
const live = rows.filter((r) => !forbidden(r.desc));
const fset = rows.filter((r) => !!forbidden(r.desc));

for (const r of live) {
  const s = model.scoreForPage(r.desc, r.context);
  r.b = s;
  r.P = permitted(r.desc)?.[0] ?? null;
}

// ------------------------------------------------------------------ server
async function serverVerdicts(all) {
  let list = all;
  const key = process.env.WINNOW_API_KEY ?? (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(os.homedir(), '.omlx', 'settings.json'), 'utf8')).auth.api_key;
    } catch {
      return '';
    }
  })();
  // Verdicts are cached per region and model (the product prompt is versioned in the key), so a
  // retrained built-in model can be re-scored in hybrid mode without asking the server again.
  const { PROMPT_VERSION } = await import('../../src/shared/prompt.ts');
  const cacheFile = path.join(REPO, 'training', 'results', `server-cache-${SERVER}-${PROMPT_VERSION}.json`);
  const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : {};
  list = list.filter((r) => {
    if (!(r.uid in cache)) return true;
    r.s = cache[r.uid];
    return false;
  });
  const be = new ServerBackend({ baseUrl: process.env.WINNOW_BASE_URL || 'http://127.0.0.1:8000/v1', model: SERVER, apiKey: key, timeoutMs: 20000 });
  const q = [...list];
  let done = 0;
  const t0 = Date.now();
  await Promise.all(
    Array.from({ length: CONC }, async () => {
      while (q.length) {
        const r = q.shift();
        try {
          const out = await be.judge({ candidates: [{ id: 'c1', d: r.desc }], context: r.context }, AbortSignal.timeout(20000));
          r.s = out.verdicts.c1 ?? null;
        } catch (e) {
          r.s = null;
          r.sErr = String(e.code ?? e).slice(0, 40);
        }
        if (r.s) cache[r.uid] = r.s;
        if (++done % 50 === 0) fs.writeFileSync(cacheFile, JSON.stringify(cache));
        if (done % 50 === 0) console.error(`server ${done}/${list.length} ${((Date.now() - t0) / done).toFixed(0)} ms/region`);
      }
    }),
  );
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(cache));
}

// ------------------------------------------------------------------ scoring
const wilson = (k, n, z = 1.96) => {
  if (!n) return [null, null];
  const p = k / n;
  const den = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / den;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return [+(c - h).toFixed(4), +(c + h).toFixed(4)];
};

// Confidence intervals that respect sites: rows of one brand are not independent, so the
// bootstrap resamples whole brands (2,000 draws, fixed seed) and reports the 2.5–97.5% range.
function rng(seed) {
  let x = seed >>> 0;
  return () => ((x = (Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0), x / 2 ** 32);
}
function siteCI(list, hide, reps = 2000) {
  const g = new Map();
  for (const r of list) {
    if (r.v === 'unsure') continue;
    const k = r.brand ?? r.site;
    if (!g.has(k)) g.set(k, { tp: 0, fp: 0, pos: 0 });
    const c = g.get(k);
    const h = hide(r);
    if (r.v === 'ad') c.pos++;
    if (h && r.v === 'ad') c.tp++;
    else if (h) c.fp++;
  }
  const cs = [...g.values()];
  if (!cs.length) return { precision: [null, null], recall: [null, null], clusters: 0 };
  const rand = rng(5);
  const P = [];
  const R = [];
  for (let i = 0; i < reps; i++) {
    let tp = 0, fp = 0, pos = 0;
    for (let j = 0; j < cs.length; j++) {
      const c = cs[Math.floor(rand() * cs.length)];
      tp += c.tp;
      fp += c.fp;
      pos += c.pos;
    }
    if (tp + fp) P.push(tp / (tp + fp));
    if (pos) R.push(tp / pos);
  }
  const q = (a) => {
    if (!a.length) return [null, null];
    a.sort((x, y) => x - y);
    return [+a[Math.floor(0.025 * (a.length - 1))].toFixed(4), +a[Math.ceil(0.975 * (a.length - 1))].toFixed(4)];
  };
  return { precision: q(P), recall: q(R), clusters: cs.length };
}

/** No brand above `cap` of the rows: larger brands are subsampled (fixed seed) down to the cap. */
function capped(list, cap = 0.05) {
  const lim = Math.max(1, Math.ceil(cap * list.length));
  const g = new Map();
  for (const r of list) {
    const k = r.brand ?? r.site;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(r);
  }
  const rand = rng(11);
  const out = [];
  for (const rs of g.values()) {
    if (rs.length <= lim) out.push(...rs);
    else {
      const a = [...rs];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      out.push(...a.slice(0, lim));
    }
  }
  return out;
}

function score(list, hide) {
  let tp = 0, fp = 0, fn = 0, tn = 0, unsureHidden = 0;
  const wrong = [];
  for (const r of list) {
    const h = hide(r);
    if (r.v === 'unsure') {
      if (h) unsureHidden++;
      continue;
    }
    if (h && r.v === 'ad') tp++;
    else if (h) (fp++, wrong.push(r.uid));
    else if (r.v === 'ad') fn++;
    else tn++;
  }
  const sc = siteCI(list, hide);
  return { tp, fp, fn, tn, unsureHidden, precision: tp + fp ? +(tp / (tp + fp)).toFixed(4) : null, precisionCI: wilson(tp, tp + fp), recall: tp + fn ? +(tp / (tp + fn)).toFixed(4) : null, recallCI: wilson(tp, tp + fn), precisionCISite: sc.precision, recallCISite: sc.recall, brands: sc.clusters, wrong };
}

const POLICIES = {
  builtin: (r) => r.b.verdict === 'ad',
  'builtin+P': (r) => r.b.verdict === 'ad' && !!r.P,
  'P-only': (r) => !!r.P,
};
const shipped = (r) => r.b.verdict === 'ad' && (!BUILTIN_REQUIRES_PERMIT || !!r.P);
const serverAd = (r) => !!r.s && r.s.verdict === 'ad' && r.s.p >= THRESHOLD;
const serverHide = (r) => serverAd(r) && !!r.P;
if (SERVER) {
  const targets = HYBRID_ONLY ? live.filter((r) => r.b.verdict === 'unsure') : live;
  console.error(`asking ${SERVER} about ${targets.length} regions${HYBRID_ONLY ? ' (built-in unsure band only)' : ''}`);
  await serverVerdicts(targets);
  if (!HYBRID_ONLY) {
    POLICIES['server+P'] = serverHide;
    POLICIES.server = serverAd;
  }
  POLICIES['hybrid+P'] = (r) => shipped(r) || (r.b.verdict === 'unsure' && serverHide(r));
  POLICIES.hybrid = (r) => shipped(r) || (r.b.verdict === 'unsure' && serverAd(r));
}

const out = { split: SPLIT, weights: path.basename(WEIGHTS), rows: rows.length, live: live.length, fSettled: fset.length, policies: {}, slices: {}, unsureBand: {} };
out.counts = { teacherAd: live.filter((r) => r.v === 'ad').length, teacherKeep: live.filter((r) => r.v === 'keep').length, teacherUnsure: live.filter((r) => r.v === 'unsure').length };
out.fSample = { rows: fset.length, teacherAd: fset.filter((r) => r.v === 'ad').length, byRule: {} };
for (const r of fset) {
  const k = forbidden(r.desc)[0];
  out.fSample.byRule[k] ??= { rows: 0, teacherAd: 0 };
  out.fSample.byRule[k].rows++;
  if (r.v === 'ad') out.fSample.byRule[k].teacherAd++;
}
for (const [name, fn] of Object.entries(POLICIES)) out.policies[name] = score(live, fn);
// The same, with no brand over 5% of the rows (large sites cannot dominate the figure).
out.capped = {};
const liveCapped = capped(live);
for (const [name, fn] of Object.entries(POLICIES)) {
  const sc = score(liveCapped, fn);
  delete sc.wrong;
  out.capped[name] = sc;
}
const verdicts = { ad: 0, keep: 0, unsure: 0 };
for (const r of live) verdicts[r.b.verdict]++;
out.builtinVerdicts = verdicts;
const band = live.filter((r) => r.b.verdict === 'unsure');
out.unsureBand = { rows: band.length, teacherAd: band.filter((r) => r.v === 'ad').length, teacherKeep: band.filter((r) => r.v === 'keep').length, withPermit: band.filter((r) => !!r.P).length, withPermitTeacherAd: band.filter((r) => !!r.P && r.v === 'ad').length };
if (SERVER) {
  const asked = live.filter((r) => 's' in r);
  const sv = { ad: 0, keep: 0, unsure: 0, error: 0 };
  for (const r of asked) sv[r.s ? r.s.verdict : 'error']++;
  out.server = { model: SERVER, asked: asked.length, verdicts: sv, saysAdToTeacherKeep: asked.filter((r) => r.v === 'keep' && r.s?.verdict === 'ad').length, teacherKeepAsked: asked.filter((r) => r.v === 'keep').length };
  const bandAsked = band.filter((r) => 's' in r);
  out.unsureBand.serverOnBand = score(bandAsked, serverAd);
  out.unsureBand.serverPlusPOnBand = score(bandAsked, serverHide);
}
const sliceBy = (name, key) => {
  out.slices[name] = {};
  const groups = new Map();
  for (const r of live) {
    const k = key(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  for (const [k, list] of [...groups].sort()) {
    out.slices[name][k] = {};
    for (const [p, fn] of Object.entries(POLICIES)) {
      const s = score(list, fn);
      delete s.wrong;
      out.slices[name][k][p] = s;
    }
  }
};
sliceBy('lang', (r) => r.lang);
sliceBy('kind', (r) => r.desc.kind);
// Sites first crawled in round 4, never consulted while the rules were tuned.
sliceBy('fresh', (r) => (r.fresh ? 'fresh' : 'earlier'));
// Regions that own a strong disclosure label (a labelled unit), and the rest.
sliceBy('labelUnit', (r) => (r.desc.facts?.labelUnit ? 'labelled unit' : 'other'));
fs.mkdirSync(path.join(REPO, 'training', 'results'), { recursive: true });
const file = path.join(REPO, 'training', 'results', `heldout${SERVER ? `-${SERVER}${HYBRID_ONLY ? '-hybrid' : ''}` : ''}.json`);
fs.writeFileSync(file, JSON.stringify(out, null, 1));

const fmt = (s) => `P ${s.precision ?? '–'} [${s.precisionCI.join('–')}; by site ${s.precisionCISite.join('–')}] R ${s.recall ?? '–'} [${s.recallCI.join('–')}; by site ${s.recallCISite.join('–')}] (tp ${s.tp} fp ${s.fp} fn ${s.fn}, ${s.brands} brands)`;
console.log(`held-out ${SPLIT}: ${rows.length} labelled regions, ${live.length} not settled by F-rules (teacher ad ${out.counts.teacherAd}, keep ${out.counts.teacherKeep}, unsure ${out.counts.teacherUnsure}); built-in verdicts ${JSON.stringify(verdicts)}`);
for (const [k, s] of Object.entries(out.policies)) console.log(`  ${k.padEnd(10)} ${fmt(s)}`);
const SHIP = BUILTIN_REQUIRES_PERMIT ? 'builtin+P' : 'builtin';
console.log(`  by language (${SHIP}, the shipped policy):`);
for (const [k, v] of Object.entries(out.slices.lang)) console.log(`    ${k.padEnd(4)} ${fmt(v[SHIP])}`);
console.log(`  by kind (${SHIP}):`);
for (const [k, v] of Object.entries(out.slices.kind)) console.log(`    ${k.padEnd(10)} ${fmt(v[SHIP])}`);
console.log(`  capped at 5% of rows per brand (${SHIP}): ${fmt(out.capped[SHIP])}`);
for (const [k, v] of Object.entries(out.slices.fresh)) console.log(`  ${k.padEnd(13)} ${fmt(v[SHIP])}`);
for (const [k, v] of Object.entries(out.slices.labelUnit)) console.log(`  ${k.padEnd(13)} ${fmt(v[SHIP])}`);
const { serverOnBand, serverPlusPOnBand, ...band0 } = out.unsureBand;
console.log(`  unsure band: ${JSON.stringify(band0)}`);
if (serverOnBand) console.log(`  server on the unsure band: ${fmt(serverOnBand)}; with PERMIT: ${fmt(serverPlusPOnBand)}`);
if (out.server) console.log(`  server: ${JSON.stringify(out.server)}`);
console.log(`  F-settled sample: ${out.fSample.rows} rows, ${out.fSample.teacherAd} teacher-ads ${JSON.stringify(out.fSample.byRule)}`);
console.log(`wrote ${path.relative(REPO, file)}`);
