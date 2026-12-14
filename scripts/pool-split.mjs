#!/usr/bin/env node
// Round 6: the labelled-unit pool, chosen by the oracle alone (labelled-results/r6-*oracle*),
// split by site into tune (60%) and validation (40%) before any Winnow result is looked at.
// A site the label gate trains on (audit/adsites seen/tune) always goes to tune, so the
// validation split holds only sites no part of Winnow was fitted to.
//   node scripts/pool-split.mjs  →  audit/pool/pool-tune.txt, audit/pool/pool-val.txt
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const units = new Map();
for (const d of readdirSync('labelled-results').filter((d) => /^r6-.*oracle/.test(d))) {
  let r;
  try {
    r = JSON.parse(readFileSync(`labelled-results/${d}/report.json`, 'utf8'));
  } catch {
    continue;
  }
  for (const p of r.pages) {
    if (p.skipped) continue;
    const n = p.units.filter((u) => !['removed', 'invisible'].includes(u.state)).length;
    if (n) units.set(p.url, n);
  }
}
const reg = (u) => {
  const h = new URL(u).hostname.replace(/^www\./, '').split('.');
  return h.slice(['co', 'com', 'ac', 'gov', 'org', 'ne', 'or'].includes(h.at(-2)) && h.length > 2 ? -3 : -2).join('.');
};
const split = JSON.parse(readFileSync('audit/adsites/sites-split.json', 'utf8'));
const tune = [];
const val = [];
for (const [u, n] of units) {
  const s = reg(u);
  const forced = split[s] === 'seen' || split[s] === 'tune';
  const h = parseInt(createHash('sha1').update(`pool6:${s}`).digest('hex').slice(0, 8), 16) / 0xffffffff;
  (forced || h < 0.6 ? tune : val).push(u);
}
writeFileSync('audit/pool/pool-tune.txt', tune.sort().join('\n') + '\n');
writeFileSync('audit/pool/pool-val.txt', val.sort().join('\n') + '\n');
const sites = (l) => new Set(l.map(reg)).size;
const un = (l) => l.reduce((a, u) => a + units.get(u), 0);
console.log(`tune: ${tune.length} pages, ${sites(tune)} sites, ${un(tune)} units; val: ${val.length} pages, ${sites(val)} sites, ${un(val)} units`);
