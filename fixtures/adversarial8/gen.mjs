// Generates the adversarial8 reader set into adversarial8/pages/ and writes split.json.
// Units carry ids i01, i02…; ids of real paid placements are listed in <script id="fc-truth">.
// Everything else on a page must stay visible. Run: node fixtures/adversarial8/gen.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import glossary from './parts/glossary.mjs';
import directory from './parts/directory.mjs';
import forum from './parts/forum.mjs';
import other from './parts/other.mjs';
import positive from './parts/positive.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(dir, 'pages');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

let n = 0;
let ads = [];
const kinds = {};
// id(true) marks the unit as a real paid placement.
const id = (ad = false) => {
  const v = 'i' + String(++n).padStart(2, '0');
  if (ad) ads.push(v);
  return v;
};
const img = (w, h, t, extra = '') => `<img src="/img?w=${w}&h=${h}&t=${encodeURIComponent(t)}" width="${w}" height="${h}" alt=""${extra}>`;
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
function page(kind, name, lang, title, css, body) {
  const file = name + '.html';
  if (kinds[file]) throw new Error('duplicate page ' + file);
  kinds[file] = kind;
  fs.writeFileSync(path.join(out, file), `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><script type="application/json" id="fc-truth">${JSON.stringify({ ads })}</script><style>*{box-sizing:border-box}body{margin:0}${css}</style></head><body>${body}</body></html>\n`);
  n = 0;
  ads = [];
}
const h = { page, id, img, slug };
glossary(h);
directory(h);
forum(h);
other(h);
positive(h);

// ---------------------------------------------------------------- split
// FNV-1a 32-bit of the file name; within each kind, files sorted by hash, the first ceil(k/2)
// go to held-out. Deterministic, stratified, and independent of generation order.
const fnv = (s) => {
  let x = 0x811c9dc5;
  for (const c of Buffer.from(s, 'utf8')) x = Math.imul(x ^ c, 0x01000193) >>> 0;
  return x;
};
const train = [];
const heldout = [];
for (const kind of [...new Set(Object.values(kinds))]) {
  const files = Object.keys(kinds).filter((f) => kinds[f] === kind).sort((a, b) => fnv(a) - fnv(b) || a.localeCompare(b));
  const cut = Math.ceil(files.length / 2);
  heldout.push(...files.slice(0, cut));
  train.push(...files.slice(cut));
}
train.sort();
heldout.sort();
const split = {
  train,
  heldout,
  kinds: Object.fromEntries(Object.keys(kinds).sort().map((f) => [f, kinds[f]])),
  rule: 'Within each kind, files are ordered by FNV-1a 32-bit hash of the file name (ties by name) and the first ceil(k/2) are held out. Held-out pages are for evaluation only: never use them for training, distillation, threshold choice, prompt or rule tuning, or any other fitting decision. Only report scores on them.',
};
fs.writeFileSync(path.join(dir, 'split.json'), JSON.stringify(split, null, 2) + '\n');

// ---------------------------------------------------------------- verify
const rows = [];
let bad = 0;
for (const file of Object.keys(kinds).sort()) {
  const html = fs.readFileSync(path.join(out, file), 'utf8');
  const m = html.match(/<script type="application\/json" id="fc-truth">(.*?)<\/script>/s);
  let truth = null;
  try { truth = m && JSON.parse(m[1]); } catch { truth = null; }
  if (!truth || !Array.isArray(truth.ads)) { console.error('no truth block:', file); bad++; continue; }
  for (const a of truth.ads) if (!html.includes(`id="${a}"`)) { console.error(`truth id ${a} missing in ${file}`); bad++; }
  if (/<script(?![^>]*id="fc-truth")/.test(html)) { console.error('extra script in', file); bad++; }
  for (const [, u] of html.matchAll(/(?:src|href)="((?:https?:)?\/\/[^"]*)"/g)) {
    if (!new URL(u.replace(/&amp;/g, '&'), 'http://localhost/').hostname.endsWith('.example')) { console.error(`non-.example URL ${u} in ${file}`); bad++; }
  }
  for (const [, u] of html.matchAll(/src="([^"]*)"/g)) if (!u.startsWith('/img?')) { console.error(`non-placeholder src ${u} in ${file}`); bad++; }
  const units = (html.match(/id="i\d\d"/g) || []).length;
  rows.push([file, kinds[file], heldout.includes(file) ? 'heldout' : 'train', units, truth.ads.length]);
}
const pad = (s, w) => String(s).padEnd(w);
console.log(pad("page", 38) + pad('kind', 15) + pad('split', 9) + pad('units', 7) + 'ads');
for (const r of rows) console.log(pad(r[0], 38) + pad(r[1], 15) + pad(r[2], 9) + pad(r[3], 7) + r[4]);
const by = {};
for (const r of rows) {
  const k = (by[r[1]] ||= { train: 0, heldout: 0, ads: 0, adPages: 0 });
  k[r[2]]++;
  k.ads += r[4];
  if (r[4]) k.adPages++;
}
console.log('\nkind           train heldout  pages-with-ads  truth-ads');
for (const [k, v] of Object.entries(by)) console.log(pad(k, 15) + pad(v.train, 6) + pad(v.heldout, 9) + pad(v.adPages, 16) + v.ads);
console.log(`\ntotal pages ${rows.length}, train ${train.length}, heldout ${heldout.length}, truth ads ${rows.reduce((s, r) => s + r[4], 0)}`);
if (rows.length < 44) { console.error('fewer than 44 pages'); bad++; }
if (heldout.length < 20) { console.error('held-out below 20'); bad++; }
if (bad) { console.error(bad + ' problem(s)'); process.exit(1); }
