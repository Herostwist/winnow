#!/usr/bin/env node
// Drop pages that failed for a network reason (the machine lost its connection) from a corpus
// run's pages.jsonl, so `corpus.mjs --resume` loads them again. Keeps a backup next to it.
//   node scripts/corpus-compact.mjs corpus-results/<name>
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import path from 'node:path';
const file = path.join(process.argv[2], 'pages.jsonl');
const NET = /ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK_CHANGED|ERR_CONNECTION_RESET|ERR_ADDRESS_UNREACHABLE|ERR_NETWORK_IO_SUSPENDED/;
const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
copyFileSync(file, `${file}.bak`);
const keep = lines.filter((l) => {
  try {
    return !NET.test(String(JSON.parse(l).skipped ?? ''));
  } catch {
    return false;
  }
});
writeFileSync(file, keep.join('\n') + '\n');
console.log(`${file}: kept ${keep.length} of ${lines.length}`);
