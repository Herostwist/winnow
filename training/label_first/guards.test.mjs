import test from 'node:test';
import assert from 'node:assert/strict';
import { approved, trainingPage } from './allowed.mjs';
import { rank } from './rank.mjs';

test('a conflicting assignment excludes all siblings across both splits', () => {
  const first = { 'shop.a.co.uk': 'seen', 'b.co.uk': 'tune', 'news.b.co.uk': 'val',
    'c.co.uk': 'seen', 'd.co.uk': 'untouched', 'e.co.uk': 'unknown' };
  assert.deepEqual([...approved(first, { 'foo.a.co.uk': 'fresh-pool' })], ['c.co.uk']);
});

test('no path, URL, arbitrary site or missing row can be supplied', () => {
  for (const args of [['../other', '1'], ['https://x.example', '0'], ['pool', '999999'],
    ['shop', '-1'], ['tune', 'https://x.example']]) assert.throws(() => trainingPage(...args));
});

test('a mixed parent cannot donate evidence to a label', () => {
  const b = { visible: true, rect: { w: 230, h: 155 }, labels: 1, pictures: 1, frames: 0,
    headings: 0, links: 1, offsite: 1, linkedPictures: 1, destinations: 1, chars: 30, tag: 'article' };
  const label = { strength: 'strong', chain: [{ id: 'one', peers: 0, depth: 0 }] };
  assert.equal(rank(label, { one: b })[0].id, 'one');
  for (const more of [{ labels: 2 }, { controls: 1 }, { pictures: 2 }, { destinations: 2 }, { visible: false }]) {
    assert.deepEqual(rank(label, { one: { ...b, ...more } }), []);
  }
  for (const change of [{ protected: true }, { inline: true }, { strength: 'weak' }]) {
    assert.deepEqual(rank({ ...label, ...change }, { one: b }), []);
  }
});
