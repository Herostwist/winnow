// Carry teacher, vision and human labels from an earlier crawl to a new one, by site and content
// signature (shared/descriptor.ts `signature`: kind, tag, text, label, link hosts, frame). A
// region whose boundary or content changed gets no carried label and goes back to the teacher.
//
// usage: node --experimental-strip-types training/label/carry.mjs <old-suffix>
//   reads  training/data/candidates-<old>.jsonl, teacher_labels-<old>.jsonl, teacher_vision-<old>.jsonl
//          and the new training/data/candidates.jsonl
//   writes training/data/teacher_labels.jsonl and teacher_vision.jsonl (new uids; existing rows kept)
//          and adds `site`/`sig` to training/label/human_labels.jsonl rows that lack them
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { signature } from '../../src/shared/descriptor.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HERE, '..', 'data');
const old = process.argv[2];
if (!old) throw new Error('usage: carry.mjs <old-suffix>');
const rd = (f) => (fs.existsSync(path.join(DATA, f)) ? fs.readFileSync(path.join(DATA, f), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

const oldCands = rd(`candidates-${old}.jsonl`);
const sigOfOld = new Map(oldCands.map((r) => [r.uid, `${r.site}|${signature(r.desc)}`]));
const newCands = rd('candidates.jsonl');
const newBySig = new Map();
for (const r of newCands) {
  const k = `${r.site}|${signature(r.desc)}`;
  if (!newBySig.has(k)) newBySig.set(k, []);
  newBySig.get(k).push(r.uid);
}

function carry(src, dst) {
  const have = new Set(rd(dst).map((r) => r.uid));
  const out = [];
  let hit = 0;
  let miss = 0;
  for (const r of rd(src)) {
    const k = sigOfOld.get(r.uid);
    const uids = k ? newBySig.get(k) : undefined;
    if (!uids) {
      miss++;
      continue;
    }
    hit++;
    for (const uid of uids) if (!have.has(uid)) {
      have.add(uid);
      out.push(JSON.stringify({ ...r, uid, carriedFrom: r.uid }));
    }
  }
  if (out.length) fs.appendFileSync(path.join(DATA, dst), out.join('\n') + '\n');
  console.log(`${src} -> ${dst}: ${hit} carried (${out.length} new rows), ${miss} not found in the new crawl`);
}
carry(`teacher_labels-${old}.jsonl`, 'teacher_labels.jsonl');
carry(`teacher_vision-${old}.jsonl`, 'teacher_vision.jsonl');

const HUMAN = path.join(HERE, 'human_labels.jsonl');
const hum = fs.readFileSync(HUMAN, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
let added = 0;
for (const r of hum) {
  if (r.sig) continue;
  const k = sigOfOld.get(r.uid);
  if (!k) continue;
  const i = k.indexOf('|');
  r.site = k.slice(0, i);
  r.sig = k.slice(i + 1);
  added++;
}
fs.writeFileSync(HUMAN, hum.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(`human labels: ${added} rows given site+sig (${hum.length} rows)`);
