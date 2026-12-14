import test from 'node:test';
import assert from 'node:assert/strict';
import { eligible, manifest } from './rendered-input.mjs';

test('requires both positive splits and applies cross-subdomain vetoes', () => {
  const splits = { 'a.co.uk': 'seen', 'b.co.uk': 'seen', 'c.co.uk': 'tune', 'd.co.uk': 'seen',
    'e.co.uk': 'seen', 'x.e.co.uk': 'val', 'f.co.uk': 'seen' };
  const rows = ['a', 'b', 'c', 'd', 'e', 'g'].map(h => ({ group: 'train', site: h + '.co.uk' }));
  rows.push({ group: 'cal', site: 'www.b.co.uk' });
  assert.deepEqual([...eligible(rows, splits, { 'news.d.co.uk': 'untouched' })], ['a.co.uk']);
});

test('sample is bounded and uses public HTTPS seen pages', () => {
  const { pages } = manifest();
  assert(pages.length <= 50);
  assert.equal(new Set(pages.map(p => p.url)).size, pages.length);
  assert(pages.every(p => p.url.startsWith('https://')));
  assert(pages.some(p => p.category === 'news'));
  assert(pages.some(p => p.category === 'shop'));
});
