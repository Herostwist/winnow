// Choose which candidates the teacher labels -> training/data/<out> (default select.json).
//   every region the F-rules do NOT settle (these are what the classifier judges), and
//   a sample of F-settled regions (up to N per site and rule, preferring ones with a crop),
//   so the report can say how many teacher-ads the never-hide rules keep visible.
// usage: node training/label/select.mjs [--f-per-site 6] [--out select.json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(`--${k}`) ? argv[argv.indexOf(`--${k}`) + 1] : d);
const F_PER = Number(opt('f-per-site', 6));
const rows = fs.readFileSync(path.join(DATA, 'candidates.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
// Deterministic pseudo-random order (so re-running selects the same rows).
const h = (s) => { let x = 2166136261; for (const c of s) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619); } return x >>> 0; };
const sel = [];
const fGroups = new Map();
for (const r of rows) {
  if (!r.rule || !/^F/.test(r.rule)) sel.push(r.uid);
  else {
    const k = `${r.site}|${r.rule}`;
    if (!fGroups.has(k)) fGroups.set(k, []);
    fGroups.get(k).push(r);
  }
}
let f = 0;
for (const list of fGroups.values()) {
  list.sort((a, b) => (b.crop ? 1 : 0) - (a.crop ? 1 : 0) || h(a.uid) - h(b.uid));
  for (const r of list.slice(0, F_PER)) (sel.push(r.uid), f++);
}
fs.writeFileSync(path.join(DATA, opt('out', 'select.json')), JSON.stringify(sel));
console.log('selected', sel.length, '(non-F', sel.length - f, ', F sample', f, ') of', rows.length);
