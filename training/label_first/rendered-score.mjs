// Unblind only after the annotation file has been completed. Neither
// proposals nor absence of proposals can remove a reviewed example.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { hash, manifest } from './rendered-input.mjs';
import { rank } from './rank.mjs';

const root = process.argv[2];
const sunday = /^logs\/label-first\/sunday-\d+$/.test(root);
if (!sunday && !/^logs\/label-first\/rendered-\d+$/.test(root)) throw Error('Expected a rendered pilot directory');
const read = path => readFileSync(root + '/' + path, 'utf8');
const json = path => JSON.parse(read(path));
const rows = path => read(path).trim().split('\n').map(line => JSON.parse(line));
const answers = rows('provisional.jsonl');
const neighbours = read('neighbours.jsonl').trim() ? rows('neighbours.jsonl') : [];
const index = rows('key.jsonl');
const pages = rows('pages.jsonl');
const sample = json('manifest.json');
const expected = sunday ? (await import('./sunday-input.mjs')).sundayManifest() : manifest();
assert.deepEqual(sample.pages, expected.pages);
if(sunday) for(const [file, digest] of Object.entries(expected.hashes)) assert.equal(sample.hashes[file], digest);
assert(sample.modules.includes('.build-src-r11c/src/content/discover.ts'));
assert.equal(answers.length, index.length, 'Every crop needs a decision, including exclusions');
assert.equal(new Set(pages.map(p => p.index)).size, pages.length);
for (const p of pages) assert(sample.pages.some(q => q.url === p.url && q.index === p.index && q.site === p.site));
for (const [path, sha] of Object.entries(sample.hashes)) assert.equal(hash(readFileSync(path)), sha, path);
assert.equal(new Set(answers.map(a => a.token)).size, answers.length);
assert.equal(new Set(index.map(a => a.token)).size, index.length);
assert.equal(index.length, pages.reduce((n, p) => n + (p.crops ?? 0), 0));
const keys = new Map(index.map(key => [key.token, key]));
const results = [];
const used = new Set();
const sameEdges = (a, b) => ['x', 'y'].every((k, i) => {
  const d = i ? 'h' : 'w';
  return Math.abs(a[k] - b[k]) <= 3 && Math.abs(a[k] + a[d] - b[k] - b[d]) <= 3;
});
for (const answer of [...answers, ...neighbours]) {
  const { token, decision, target, notes, reviewer } = answer;
  const adjacent = neighbours.includes(answer);
  assert.equal(reviewer, 'provisional-agent');
  assert(notes && ['unit', 'none', 'unsure', 'unlabelled', 'keep'].includes(decision));
  const { index, id: anchor } = keys.get(token);
  const id = adjacent ? answer.label : anchor;
  const site = sample.pages.find(p => p.index === index).site;
  const review = json('blind/' + token + '.json');
  assert.equal(review.id, anchor);
  const rec = { token, site, index, decision, target, id, adjacent };
  results.push(rec);
  if (decision === 'unsure') continue;
  assert(!review.changed.includes(id), token + ' label moved');
  assert.equal(!!target, ['unit', 'unlabelled', 'keep'].includes(decision));
  if (target) {
    assert(!used.has(index + '-' + target), 'Duplicate unit');
    used.add(index + '-' + target);
    assert(!review.changed.includes(target), token + ' target moved');
    const r = review.boxes[target].rect;
    const { x, y, width, height } = review.clip;
    assert(r.w > 0 && r.h > 0 && r.x >= x - 2 && r.y >= y - 2 &&
      r.x + r.w <= x + width + 2 && r.y + r.h <= y + height + 2, token + ' partial crop');
  }
  const { labels, current, boxes, probes } = json('paired/' + index + '.json');
  if (!adjacent) assert.deepEqual(review.boxes[id], boxes[id]);
  if (adjacent && decision === 'unit') assert(labels.some(l => l.id === id && l.chain.some(c => c.id === target)));
  if (decision === 'unit') rec.hasImage = boxes[target].loaded > 0;
  if (target) assert.deepEqual(review.boxes[target], boxes[target]);
  if (decision === 'unlabelled' || decision === 'keep') {
    if (decision === 'unlabelled') assert(probes.some(p => p.id === id));
    const r = boxes[target].rect;
    const covers = b => b.x <= r.x + 3 && b.y <= r.y + 3 &&
      b.x + b.w >= r.x + r.w - 3 && b.y + b.h >= r.y + r.h - 3;
    rec.currentLabelCover = current.some(c => c.label && covers(c.rect));
    rec.rankedLabelCover = labels.some(l => l.ranked.length && covers(boxes[l.ranked[0].id].rect));
    rec.currentAnyExact = current.some(c => c.id === target);
    rec.rankedAnyExact = labels.some(l => l.ranked[0]?.id === target);
    continue;
  }
  const label = labels.find(l => l.id === id);
  assert.deepEqual(label.ranked, rank(label, boxes));
  const baseline = current.filter(c => c.label === id);
  const trial = label.ranked.slice(0, 1).map(c => ({ id: c.id, rect: boxes[c.id].rect }));
  const verdict = list => {
    if (!list.length) return 'abstain';
    if (decision === 'none') return 'controlProposal';
    if (list.some(c => c.id === target)) return 'exact';
    if (list.some(c => sameEdges(c.rect, boxes[target].rect))) return 'sameEdges';
    return 'different';
  };
  rec.current = verdict(baseline);
  rec.ranked = verdict(trial);
  rec.currentIds = baseline.map(c => c.id);
  rec.rankedIds = trial.map(c => c.id);
  if (target) {
    rec.inChain = label.chain.some(c => c.id === target);
    const b = boxes[target];
    rec.offsite = b.offsite;
    rec.multipleDestinations = b.destinations > 1;
    rec.multiLabel = b.labels > 1;
    rec.strong = label.strength === 'strong';
    rec.price = b.price;
    rec.currentAnySimilar = current.some(c => sameEdges(c.rect, b.rect));
    rec.currentAnyExact = current.some(c => c.id === target);
    rec.rankedAnyExact = labels.some(l => l.ranked[0]?.id === target);
  }
}
function counts(items, get) {
  const result = {};
  for (const item of items) {
    const key = get(item);
    result[key] = (result[key] ?? 0) + 1;
  }
  return result;
}
const summary = {
  annotationSha256: hash(read('provisional.jsonl') + read('neighbours.jsonl')),
  attempted: pages.length, loaded: pages.filter(p => !p.skip).length,
  categories: counts(pages.filter(p => !p.skip), p => p.category),
  labels: pages.reduce((n, p) => n + (p.labels ?? 0), 0), crops: index.length, reviewed: answers.length, neighbours: neighbours.length,
};
for (const [decision, group] of Object.entries(Object.groupBy(results, r => r.decision))) {
  const stats = summary[decision] = { n: group.length, sites: new Set(group.map(r => r.site)).size };
  if (decision === 'unsure') continue;
  for (const method of ['current', 'ranked']) {
    if (decision === 'unlabelled' || decision === 'keep') stats[method + 'LabelCover'] = group.filter(r => r[method + 'LabelCover']).length;
    else stats[method] = counts(group, r => r[method]);
    if (decision !== 'none') stats[method + 'AnyExact'] = group.filter(r => r[method + 'AnyExact']).length;
  }
}
for (const [name, check] of Object.entries({
  loadedImage: r => r.hasImage, textOnly: r => !r.hasImage, primary: r => !r.adjacent, adjacent: r => r.adjacent,
})) {
  const units = results.filter(r => r.decision === 'unit' && check(r));
  summary[name] = { n: units.length, current: counts(units, r => r.current), ranked: counts(units, r => r.ranked) };
}
// Inventory the full capture as well. No imputation for out-of-crop predictions.
const allLabels = [];
for (const p of pages.filter(p => !p.skip)) {
  const { labels, boxes, current } = json('paired/' + p.index + '.json');
  assert.equal(p.labels, labels.length);
  for (const l of labels) {
    assert.deepEqual(l.ranked, rank(l, boxes));
    allLabels.push({
      cropped: index.some(i => i.index === p.index && i.id === l.id),
      current: current.some(c => c.label === l.id), ranked: l.ranked.length > 0,
    });
  }
}
summary.inventory = counts(allLabels, l =>
  (l.cropped ? 'crop' : 'noCrop') + (l.current ? '+current' : '') + (l.ranked ? '+ranked' : ''));
const positive = results.filter(r => r.decision === 'unit');
summary.targetFeatures = Object.fromEntries(['inChain', 'currentAnySimilar', 'offsite', 'strong', 'price', 'multipleDestinations', 'multiLabel']
  .map(k => [k, positive.filter(r => r[k]).length]));
summary.bySite = Object.fromEntries(Object.entries(Object.groupBy(positive, r => r.site)).map(([site, rows]) =>
  [site, { n: rows.length, current: counts(rows, r => r.current), ranked: counts(rows, r => r.ranked) }]));
writeFileSync(root + '/summary.json', JSON.stringify({ summary, results }, null, 2) + '\n');
console.log(summary);
