import { readFileSync } from 'node:fs';
import { siteKey } from '../../src/shared/patterns.ts';

const lists = new Map([['pool', 'pool/pool-tune'], ['shop', 'shops/train'], ['tune', 'adsites/tune']]);
const read = name => readFileSync(new URL('../../audit/' + name, import.meta.url), 'utf8');

// Use only positively approved domains. A stricter assignment on any
// subdomain in either split overrides the whole site.
export function approved(first, second) {
  const ok = new Set();
  const blocked = new Set(Object.keys(second).map(siteKey));
  for (const [host, split] of Object.entries(first)) {
    (['seen', 'tune'].includes(split) ? ok : blocked).add(siteKey(host));
  }
  return ok.difference(blocked);
}

export function trainingPage(source, index) {
  if (!lists.has(source) || !/^\d+$/.test(index)) throw Error('Specify pool, shop or tune and a zero-based HTTPS row');
  const lines = read(lists.get(source) + '.txt').split(/\r?\n/).map(s => s.trim()).filter(s => s.startsWith('https://'));
  const url = new URL(lines[index]);
  const site = siteKey(url.hostname);
  const allowed = approved(JSON.parse(read('adsites/sites-split.json')), JSON.parse(read('r7/split.json')));
  if (!allowed.has(site) || url.username || url.password || url.port) throw Error('Outside approved training split');
  return { source, index, url: url.href, site };
}
