// Interim review 7, M11 and L10: the site-rule editor in Settings says what it does. A `*` is
// flagged for confirmation, a move between lists is said, non-sites are refused in plain words,
// a pasted list is accepted, duplicates are found whatever the case, international names are
// shown in Unicode (stored as the matcher needs), whole endings like "com" are noted, and the
// errors say "name part", never "label".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayPattern, matchPattern, normalizePattern, planAdd, splitEntries, testerHost } from '../../src/shared/patterns.ts';

const add = (raw: string, list: string[] = [], other: string[] = []) => planAdd(raw, list, other, 'Always run on');

test('"*" is flagged so Settings asks before saving it', () => {
  assert.equal(add('*').everySite, true);
  assert.deepEqual(add('*').add, ['*']);
  assert.equal(add('example.com').everySite, false);
});

test('an entry already on the other list is moved, and the move is said', () => {
  const p = add('example.com', [], ['example.com']);
  assert.deepEqual(p.add, ['example.com']);
  assert.deepEqual(p.moved, ['example.com']);
  assert.ok(p.notes.some((n) => /Moved example\.com from “Always run on” to this list/.test(n)), p.notes.join(' | '));
});

test('browser pages, email links and plain words are refused as "not a web address"', () => {
  for (const raw of ['chrome://extensions', 'about:blank', 'edge://settings', 'mailto:a@b.c', 'file:///Users/x', 'not a url', 'javascript:alert(1)']) {
    const p = add(raw);
    assert.equal(p.add.length, 0, raw);
    assert.equal(p.errors.length, 1, raw);
    assert.match(p.errors[0]!, /not a (web address|website)/, raw);
  }
  assert.equal(normalizePattern('chrome://extensions').ok, false);
  // A host and a port is not a scheme.
  assert.equal(normalizePattern('localhost:8080').value, 'localhost');
  assert.equal(normalizePattern('example.com:443/x').value, 'example.com');
});

test('the address tester says "not a web address" instead of inventing a host (L10)', () => {
  for (const raw of ['not a url', 'mailto:a@b.c', 'chrome://extensions', 'about:blank']) {
    const t = testerHost(raw);
    assert.ok('error' in t, raw);
    assert.match((t as { error: string }).error, /not a (web address|website)/, raw);
  }
  const ok = testerHost('https://www.example.com/article');
  assert.ok('host' in ok && ok.host === 'www.example.com');
  const bare = testerHost('münchen.de');
  assert.ok('host' in bare && displayPattern(bare.host) === 'münchen.de');
});

test('a pasted list is accepted: commas, spaces, semicolons and new lines', () => {
  assert.deepEqual(splitEntries('example.com, other.com'), ['example.com', 'other.com']);
  assert.deepEqual(splitEntries('a.com b.com\nc.org; d.net'), ['a.com', 'b.com', 'c.org', 'd.net']);
  assert.deepEqual(splitEntries('not a url'), ['not a url']);
  assert.deepEqual(add('example.com, other.com').add, ['example.com', 'other.com']);
  assert.equal(add('example.com, other.com').errors.length, 0);
});

test('a duplicate is reported whatever its case, and so is an entry a broader one already covers', () => {
  const p = add('EXAMPLE.com', ['example.com']);
  assert.deepEqual(p.add, []);
  assert.deepEqual(p.already, ['example.com is already on this list.']);
  assert.deepEqual(add('www.example.com', ['example.com']).already, ['www.example.com is already covered by example.com on this list.']);
  assert.deepEqual(add('MÜNCHEN.de', ['xn--mnchen-3ya.de']).already, ['münchen.de is already on this list.']);
});

test('international names are stored for the matcher and shown in Unicode', () => {
  const p = add('münchen.de');
  assert.deepEqual(p.add, ['xn--mnchen-3ya.de']);
  assert.equal(displayPattern('xn--mnchen-3ya.de'), 'münchen.de');
  assert.equal(displayPattern('*.xn--bcher-kva.de'), '*.bücher.de');
  assert.equal(displayPattern(normalizePattern('例え.jp').value!), '例え.jp');
  assert.ok(matchPattern('xn--mnchen-3ya.de', new URL('https://www.münchen.de/').hostname));
  assert.ok(!p.notes.some((n) => /xn--/.test(n)));
});

test('"com" and "co.uk" on their own are noted as covering every such site', () => {
  assert.ok(add('com').notes.some((n) => /com on its own covers every site whose address ends in \.com/.test(n)));
  assert.ok(add('co.uk').notes.some((n) => /co\.uk on its own covers every site/.test(n)));
  assert.equal(add('example.co.uk').notes.length, 0);
});

test('errors say "name part", never "label"', () => {
  for (const raw of ['a..b', 'ex*mple.com', '-bad.com', 'a+b.com']) {
    const e = normalizePattern(raw).error ?? '';
    assert.ok(e, raw);
    assert.doesNotMatch(e, /label/i, raw);
  }
  assert.match(normalizePattern('a..b').error!, /name part/);
  assert.match(normalizePattern('ex*mple.com').error!, /whole name part/);
});
