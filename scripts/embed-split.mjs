// Round 7: freeze the ad-free embed list (the split that scripts/embed-discover.mjs does at its
// end, run on its own when discovery is stopped at the agreed time).
import fs from 'node:fs';
import crypto from 'node:crypto';
import { regDomain } from '../training/label/sites.mjs';
const OUT = 'audit/adfree/embeds-pages.jsonl';
const test = new Set(fs.readFileSync('audit/adfree/test.txt', 'utf8').split(/\s+/).filter(Boolean).map((u) => regDomain(new URL(u).hostname)));
const rows = fs.readFileSync(OUT, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const isTest = (s) => test.has(s) || crypto.createHash('sha1').update(s).digest()[0] % 4 === 0;
const tr = rows.filter((r) => !isTest(r.site)), te = rows.filter((r) => isTest(r.site));
fs.writeFileSync('audit/adfree/embeds-train.txt', tr.map((r) => r.url).join('\n') + '\n');
fs.writeFileSync('audit/adfree/embeds-test.txt', te.map((r) => r.url).join('\n') + '\n');
const sum = (a) => a.reduce((s, r) => s + r.frames.length, 0);
const hosts = (a) => new Set(a.flatMap((r) => r.frames.map((f) => { try { return new URL(f.src ?? f.url ?? f).hostname; } catch { return String(f.host ?? ''); } }))).size;
console.log(JSON.stringify({ frozenAt: new Date().toISOString(), pages: rows.length, train: { pages: tr.length, sites: new Set(tr.map((r) => r.site)).size, frames: sum(tr), frameHosts: hosts(tr) }, test: { pages: te.length, sites: new Set(te.map((r) => r.site)).size, frames: sum(te), frameHosts: hosts(te) } }));
