// training/data/raw/<site>/p<k>.json -> training/data/candidates.jsonl
// One row per region the extension considered, deduplicated per site by the product's own
// content signature (identical repeated items are one row). Rows keep the precheck outcome:
// `rule` is F1..F9 when a never-hide rule settles the region (the model is never asked),
// 'no-evidence' when no permit rule holds, or null when the current policy would ask the model.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const RAW = path.join(here, '..', 'data', 'raw');
const OUT = path.join(here, '..', 'data', 'candidates.jsonl');
// Language/category of each site come from the crawl list (the page JSON's `lang` is the
// document's lang attribute, which is what the extension sees).
const listInfo = new Map(
  fs.readFileSync(path.join(here, 'sites.tsv'), 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => {
    const [url, lang, cat] = l.split('\t');
    return [new URL(url).hostname.replace(/^www\./, ''), { lang, cat }];
  }),
);
const rows = [];
const stats = { sites: 0, pages: 0, regions: 0, kept: 0 };
for (const site of fs.readdirSync(RAW).sort()) {
  const dir = path.join(RAW, site);
  if (!fs.statSync(dir).isDirectory()) continue;
  const seen = new Set();
  let any = false;
  for (const f of fs.readdirSync(dir).filter((x) => /^p\d+\.json$/.test(x)).sort()) {
    const p = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    stats.pages++;
    any = true;
    for (const r of p.regions) {
      stats.regions++;
      const key = `${r.d.kind}|${r.sig}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({
        uid: `${site}/p${p.page}/${r.i}`,
        site,
        lang: listInfo.get(site)?.lang ?? 'en',
        cat: listInfo.get(site)?.cat ?? '',
        page: p.page,
        url: p.url,
        context: { host: p.host, title: p.title, lang: p.lang ?? '' },
        desc: r.d,
        rule: r.pre ? r.pre.rule : null,
        fixed: r.fixed,
        rect: r.rect,
        crop: r.crop ? `${site}/${r.crop}` : null,
      });
    }
  }
  if (any) stats.sites++;
}
fs.writeFileSync(OUT, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
stats.kept = rows.length;
const by = (k) => rows.reduce((m, r) => ((m[k(r)] = (m[k(r)] ?? 0) + 1), m), {});
console.log(stats);
console.log('by rule', by((r) => (r.rule ?? 'ask').replace(/^(F\d).*/, '$1')));
console.log('by kind', by((r) => r.desc.kind));
console.log('by lang', by((r) => r.lang));
