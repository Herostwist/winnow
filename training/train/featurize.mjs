// Run the extension's own feature code (src/shared/features.ts) over the dataset.
// training/data/dataset.jsonl -> training/data/features.jsonl {uid, dense, sparse:[[bucket,count]...]}
// usage: [WINNOW_TOKENS=all|pieces|none[,nohosts]] node --experimental-strip-types training/train/featurize.mjs
// WINNOW_TOKENS picks the raw-name token set (features.ts TokenOpts); it is recorded in
// features_meta.json and train.py writes it into the weights, so the extension computes the same.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dense, tokens, DENSE_NAMES, HASH_BITS, FEATURE_VERSION } from '../../src/shared/features.ts';
import { forbidden, permitted } from '../../src/shared/policy.ts';
const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const spec = (process.env.WINNOW_TOKENS || 'all').split(',');
const tokenOpts = { cls: spec[0] || 'all', hosts: !spec.includes('nohosts') };
if (!['all', 'pieces', 'none'].includes(tokenOpts.cls)) throw new Error(`WINNOW_TOKENS: unknown class token set ${tokenOpts.cls}`);
const rows = fs.readFileSync(path.join(DATA, 'dataset.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
// fRule / permit come from the CURRENT policy, not the one the crawl ran with.
const out = rows.map((r) => JSON.stringify({ uid: r.uid, fRule: forbidden(r.desc)?.[0] ?? null, permit: permitted(r.desc)?.[0] ?? null, dense: dense(r.desc, r.context), sparse: [...tokens(r.desc, r.context, tokenOpts)] }));
fs.writeFileSync(path.join(DATA, 'features.jsonl'), out.join('\n') + '\n');
fs.writeFileSync(path.join(DATA, 'features_meta.json'), JSON.stringify({ dense: DENSE_NAMES, hashBits: HASH_BITS, featureVersion: FEATURE_VERSION, tokenOpts }));
console.log('featurized', rows.length, 'rows,', DENSE_NAMES.length, 'dense features, version', FEATURE_VERSION);
