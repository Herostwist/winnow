import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoPatterns } from '../../src/background/autoScript.ts';
import { sameSite, siteKey } from '../../src/shared/patterns.ts';

const base = { mode: 'auto' as const, alwaysRun: [] as string[], neverRun: [] as string[], highlightOnly: false };
const ALL = ['http://*/*', 'https://*/*'];
const keep = (site: string, expires = 2e12) => ({ site, action: 'keep' as const, expires });

test('early start: registered everywhere in Automatic, nowhere in Manual or highlight-only', () => {
  assert.deepEqual(autoPatterns(base, []), { matches: ALL, excludeMatches: [] });
  assert.equal(autoPatterns({ ...base, mode: 'manual' }, []), null);
  assert.equal(autoPatterns({ ...base, highlightOnly: true }, []), null);
});
test('early start: "Never run on" and sites with "Not an ad" rules are left out; expired and hide rules are not', () => {
  const got = autoPatterns({ ...base, neverRun: ['news.test', '*.shop.test', '10.0.0.1'] }, [keep('kept.test'), keep('old.test', 1), { site: 'h.test', action: 'hide', expires: 2e12 }], 1e12);
  assert.deepEqual(got!.excludeMatches, ['*://*.kept.test/*', '*://*.news.test/*', '*://*.shop.test/*', '*://10.0.0.1/*']);
});
test('early start: a pattern that cannot be said exactly turns it off rather than on', () => {
  assert.equal(autoPatterns({ ...base, neverRun: ['www.*.test'] }, []), null);
  assert.equal(autoPatterns({ ...base, neverRun: ['*'] }, []), null);
  assert.equal(autoPatterns({ ...base, mode: 'manual', alwaysRun: ['*.a.test'] }, []), null);
  assert.deepEqual(autoPatterns({ ...base, mode: 'manual', alwaysRun: ['a.test'] }, [])!.matches, ['*://*.a.test/*']);
});
test('site names: the same answers from the text and from the set', () => {
  const cases: [string, string][] = [['news.bbc.co.uk', 'bbc.co.uk'], ['www.zdf.de', 'zdf.de'], ['a.b.github.io', 'b.github.io'], ['www.ck', 'www.ck'], ['x.y.foo.ck', 'y.foo.ck'], ['ac', 'ac'], ['q.com.ac', 'q.com.ac'], ['city.kawasaki.jp', 'city.kawasaki.jp'], ['www.example.com', 'example.com'], ['tvthek.orf.at', 'orf.at'], ['m.shop.com.au', 'shop.com.au']];
  for (const [h, want] of cases) assert.equal(siteKey(h), want, h);
  assert.ok(sameSite('a.example.com.', 'EXAMPLE.com'));
  assert.ok(!sameSite('example.com', 'example.de'));
  assert.ok(!sameSite('a.github.io', 'b.github.io'));
});
