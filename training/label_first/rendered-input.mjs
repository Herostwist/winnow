// A fixed sample of rows in the *seen* list. No CLI URLs or redirects.
// The split maps and compare assignments are independent vetoes.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { siteKey } from '../../.build-src-r11c/src/shared/patterns.ts';

export const hash = x => createHash('sha256').update(x).digest('hex');
const read = path => readFileSync(path, 'utf8');
const seen = 'audit/adsites/seen.txt';
const rows = 'training/data/compare/rows.jsonl';
const first = 'audit/adsites/sites-split.json';
const second = 'audit/r7/split.json';

export function eligible(rows, splits, r7) {
  const train = new Set();
  const deny = new Set(Object.keys(r7).map(siteKey));
  const allowed = new Set();
  for (const [host, group] of Object.entries(splits)) (group === 'seen' ? allowed : deny).add(siteKey(host));
  for (const { site, group } of rows) (group === 'train' ? train : deny).add(siteKey(site));
  return allowed.intersection(train).difference(deny);
}

export function manifest() {
  const files = [seen, rows, first, second];
  const hashes = Object.fromEntries(files.map(file => [file, hash(read(file))]));
  const sites = eligible(read(rows).trim().split('\n').map(line => JSON.parse(line)),
    JSON.parse(read(first)), JSON.parse(read(second)));
  const urls = read(seen).split(/\r?\n/).map(l => l.trim()).filter(s => s.startsWith('https://'));
  const shop = [1981, 635, 624, 821, 477, 1881, 619, 794, 447, 1980];
  const news = [1677, 1301, 1650, 1961, 287, 226, 1989, 427, 902, 1262, 496, 759, 699, 567,
    1033, 1446, 1685, 1708, 742, 851, 1058, 505, 278, 1050, 885, 1401, 2045, 522, 551, 857];
  const pages = [...shop, ...news].map(index => {
    const url = new URL(urls[index]);
    const site = siteKey(url.hostname);
    if (!sites.has(site) || url.username || url.password || url.port || url.protocol !== 'https:') {
      throw Error('Unapproved seen row ' + index);
    }
    return { index, url: url.href, site, category: shop.includes(index) ? 'shop' : 'news' };
  });
  if (pages.length > 50 || new Set(pages.map(p => p.url)).size !== pages.length) throw Error('Invalid sample');
  return { hashes, pages };
}
