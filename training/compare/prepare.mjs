// Run from the repository root. Only existing training corpora are opened.
// Gate lists supply exclusion keys only. No gate pages, per-page results or crops.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { siteKey } from '../../.build-src-r11c/src/shared/patterns.ts';
import { readerInput } from '../../.build-src-r11c/src/shared/readerInput.ts';
import { dense, tokens } from '../../.build-src-r11c/src/shared/features.ts';
import { forbidden, readerCase, readerEvidence } from '../../.build-src-r11c/src/shared/policy.ts';

const dir = 'training/data/compare';
fs.mkdirSync(dir, { recursive: true });
const digest = (text) => createHash('sha256').update(text).digest('hex');
const read = (path) => fs.readFileSync(path, 'utf8');
const meta = (path) => JSON.parse(read('audit/' + path));
const domain = (url) => siteKey(new URL(url).hostname);
const list = (names) =>
  new Set(
    names.flatMap((name) =>
      read('audit/' + name + '.txt')
        .split(/\s+/)
        .filter((s) => /^https?:\/\//.test(s))
        .map(domain),
    ),
  );
const blocked = list([
  'adfree/test',
  'adfree/embeds-test',
  'adfree2/pages',
  'lists9/keep',
  'lists9/shops',
  'labelled-final',
  'pool/fresh',
  'pool/pool-val',
  'adsites/val-pool',
]);
const tune = list(['pool/pool-tune', 'adsites/tune']);
const train = list(['adsites/seen', 'shops/train', 'adfree/train', 'adfree/extra-train', 'adsites/gate-train']);
for (const [h, s] of Object.entries(meta('adsites/sites-split.json'))) {
  (s === 'seen' ? train : s === 'tune' ? tune : blocked).add(siteKey(h));
}
for (const h of Object.keys(meta('r7/split.json'))) blocked.add(siteKey(h));
const negativeSites = list(['adfree/train', 'adfree/extra-train']);
const exemptions = meta('adfree/allow.json').units;
const exempt = (p, r) =>
  exemptions.some(
    (u) =>
      new RegExp(u.urlRe).test(p.url) &&
      new RegExp(u.textRe).test(r.text || '') &&
      (!u.rule || u.rule === r.rule) &&
      (!u.maxW || r.w <= u.maxW),
  );
const split = (h) =>
  blocked.has(h)
    ? null
    : tune.has(h)
      ? parseInt(digest('winnow-compare-1:' + h).slice(0, 8), 16) % 2
        ? 'cal'
        : 'test'
      : negativeSites.has(h)
        ? ['test', 'cal', 'train', 'train', 'train'][parseInt(digest('negative:' + h).slice(0, 8), 16) % 5]
        : train.has(h)
          ? 'train'
          : null;
const count = {},
  unique = new Map(),
  conflicts = new Set();
const add = (k) => (count[k] = (count[k] ?? 0) + 1);
const corpora = [
  'r6-adsites-train',
  'r6-checker5-dev',
  'r6-pooltune',
  'r7-shops-train',
  'r7-frames-train',
  'r7-frames-tune',
  'r7o-frames-train',
  'r7o-frames-tune',
  'r6-adfree-train-g3',
  'r7-adfree-train',
];
for (const name of corpora) {
  const root = 'corpus-results/' + name + '/';
  const negative = name.includes('adfree');
  const labels = negative
    ? null
    : new Map(
        read(root + 'judge-cloud.jsonl')
          .trim()
          .split('\n')
          .map((l) => {
            const r = JSON.parse(l);
            return [r.key, r];
          }),
      );
  for await (const line of createInterface({ input: fs.createReadStream(root + 'pages.jsonl') })) {
    if (!line.trim()) continue;
    const p = JSON.parse(line);
    const site = domain(p.url),
      group = split(site);
    if ((negative && !negativeSites.has(site)) || !group || (p.finalUrl && domain(p.finalUrl) !== site)) {
      add('excludedPages');
      continue;
    }
    const ctx = { lang: p.lang ?? '', title: p.title ?? '', host: new URL(p.finalUrl || p.url).hostname };
    const done = new Set();
    for (const r of [...(p.hides ?? []), ...(p.labels ?? []), ...(p.others ?? []), ...(p.frames ?? [])]) {
      const key = p.idx + '-' + r.i,
        label = negative
          ? r.gateX && !exempt(p, r)
            ? { eval: { v: 'not' }, split: 'seen' }
            : null
          : labels.get(key),
        d = r.desc;
      if (!d || done.has(key) || !label) continue;
      done.add(key);
      if (!['seen', 'tune'].includes(label.split) || (label.split === 'tune' && group === 'train')) {
        add('splitExcluded');
        continue;
      }
      const cls = label.eval?.v;
      if (!['advert', 'not', 'part', 'house'].includes(cls)) {
        add('excluded_' + (cls ?? 'unresolved'));
        continue;
      }
      if (!d.links || typeof d.text !== 'string') {
        add('incomplete');
        continue;
      }
      const text = readerInput(d, ctx),
        id = digest(text);
      const row = {
        id,
        negative,
        site,
        group,
        cls,
        text,
        lang: ctx.lang,
        kind: d.kind,
        source: name + '|' + key,
        eligible:
          !forbidden(d) &&
          (!d.facts?.labelDrop || d.facts.labelDrop === 'gate') &&
          readerCase(d) !== 'veto' &&
          readerEvidence(d),
        features: dense(d, ctx),
        sparse: [...tokens(d, ctx, { cls: 'pieces', hosts: false })],
        d,
        ctx,
      };
      const prev = unique.get(id);
      if (prev && (prev.cls !== cls || prev.group !== group)) conflicts.add(id);
      if (prev) add('duplicate');
      else unique.set(id, row);
    }
  }
}
const rows = [...unique.values()].filter((r) => !conflicts.has(r.id));
const stats = { count, conflicts: conflicts.size, unique: rows.length, groups: {} };
for (const g of ['train', 'cal', 'test']) {
  const part = rows.filter((r) => r.group === g);
  const nums = { sites: new Set(part.map((r) => r.site)).size, rows: part.length };
  for (const r of part) nums[r.cls] = (nums[r.cls] ?? 0) + 1;
  stats.groups[g] = nums;
  if (!nums.advert || !nums.not || !nums.part || !nums.house)
    throw Error('missing class ' + JSON.stringify(nums));
}
const data = rows.map((r) => JSON.stringify(r) + '\n').join('');
stats.sha256 = digest(data);
fs.writeFileSync(dir + '/rows.jsonl', data);
fs.writeFileSync(
  dir + '/train.jsonl',
  rows
    .filter((r) => r.group === 'train')
    .map((r) => JSON.stringify({ text: r.text }) + '\n')
    .join(''),
);
fs.writeFileSync(dir + '/stats.json', JSON.stringify(stats, null, 2));
console.log(stats);
