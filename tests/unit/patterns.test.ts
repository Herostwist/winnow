import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchPattern, normalizePattern, sameSite, siteKey } from '../../src/shared/patterns.ts';
import { decideRun, sanitizeSettings, normalizeBaseUrl } from '../../src/shared/settings.ts';

test('plain pattern matches apex and subdomains', () => {
  assert.equal(matchPattern('example.com', 'example.com'), true);
  assert.equal(matchPattern('example.com', 'www.example.com'), true);
  assert.equal(matchPattern('example.com', 'a.b.example.com'), true);
  assert.equal(matchPattern('example.com', 'notexample.com'), false);
  assert.equal(matchPattern('example.com', 'example.com.evil.test'), false);
});

test('*.example.com matches subdomains only, not the apex', () => {
  assert.equal(matchPattern('*.example.com', 'www.example.com'), true);
  assert.equal(matchPattern('*.example.com', 'a.b.example.com'), true);
  assert.equal(matchPattern('*.example.com', 'example.com'), false);
});

test('news.* matches any suffix after a leading label', () => {
  assert.equal(matchPattern('news.*', 'news.example.com'), true);
  assert.equal(matchPattern('news.*', 'news.example.co.uk'), true);
  assert.equal(matchPattern('news.*', 'www.news.example.com'), false);
  assert.equal(matchPattern('news.*', 'newsroom.example.com'), false);
});

test('middle wildcard and global *', () => {
  assert.equal(matchPattern('shop.*.com', 'shop.example.com'), true);
  assert.equal(matchPattern('shop.*.com', 'shop.a.b.com'), true);
  assert.equal(matchPattern('shop.*.com', 'shop.com'), false);
  assert.equal(matchPattern('*', 'anything.test'), true);
});

test('matching is case-insensitive and ignores a trailing dot', () => {
  assert.equal(matchPattern('example.com', 'WWW.Example.COM.'), true);
});

test('normalizePattern validates and normalises', () => {
  assert.deepEqual(normalizePattern('  Example.COM '), { ok: true, value: 'example.com' });
  assert.deepEqual(normalizePattern('https://www.example.com:8443/path?q=1'), { ok: true, value: 'www.example.com', dropped: ['path', 'port'] });
  assert.equal(normalizePattern('*.*').value, '*');
  assert.equal(normalizePattern('').ok, false);
  assert.equal(normalizePattern('ex*mple.com').ok, false);
  assert.equal(normalizePattern('exa mple.com').ok, false);
  assert.equal(normalizePattern('a..b').ok, false);
  assert.equal(normalizePattern('-bad.com').ok, false);
  assert.equal(normalizePattern('bücher.de').value, 'xn--bcher-kva.de');
  assert.equal(normalizePattern('127.0.0.1').value, '127.0.0.1');
  assert.equal(normalizePattern('localhost').value, 'localhost');
  // Tester (Chrome): "http://" said "Empty pattern". Say what a valid entry looks like.
  for (const raw of ['http://', 'https:///', '', '   ']) assert.equal(normalizePattern(raw).error, 'Enter a site, like example.com or *.example.com', raw);
});

test('regex metacharacters in patterns are literal', () => {
  assert.equal(normalizePattern('a+b.com').ok, false);
  assert.equal(matchPattern('my-site.com', 'myxsite.com'), false);
});

test('siteKey approximates the registrable domain', () => {
  assert.equal(siteKey('www.example.com'), 'example.com');
  assert.equal(siteKey('a.b.example.co.uk'), 'example.co.uk');
  assert.equal(siteKey('news.bbc.co.uk'), 'bbc.co.uk');
  assert.equal(siteKey('example.com'), 'example.com');
  assert.equal(siteKey('localhost'), 'localhost');
  assert.equal(siteKey('192.168.1.10'), '192.168.1.10');
  assert.equal(sameSite('cdn.example.com', 'www.example.com'), true);
  assert.equal(sameSite('ads.other.test', 'www.example.com'), false);
});

test('decideRun: never wins over always; manual + always = auto', () => {
  const base = { mode: 'manual' as const, alwaysRun: ['example.com'], neverRun: ['*.example.com'] };
  assert.equal(decideRun(base, 'https://www.example.com/x').reason, 'never-rule');
  assert.equal(decideRun(base, 'https://www.example.com/x').enabled, false);
  const apex = decideRun(base, 'https://example.com/');
  assert.deepEqual([apex.enabled, apex.auto, apex.reason], [true, true, 'always-rule']);
  const other = decideRun(base, 'https://other.test/');
  assert.deepEqual([other.enabled, other.auto, other.reason], [true, false, 'manual-mode']);
  const auto = decideRun({ ...base, mode: 'auto' }, 'https://other.test/');
  assert.deepEqual([auto.enabled, auto.auto], [true, true]);
  assert.equal(decideRun(base, 'chrome://extensions').reason, 'unsupported');
  assert.equal(decideRun(base, 'not a url').reason, 'unsupported');
});

test('sanitizeSettings coerces garbage to safe defaults', () => {
  const s = sanitizeSettings({ mode: 'weird', threshold: 7, alwaysRun: ['ok.com', 'bad pattern', 3], concurrency: 1000, backend: { server: { baseUrl: 'ftp://x', model: 5 } } });
  assert.equal(s.mode, 'auto');
  assert.equal(s.threshold, 0.99);
  assert.equal(s.backend.kind, 'builtin');
  assert.equal(s.backend.hybrid, false);
  assert.deepEqual(s.alwaysRun, ['ok.com']);
  assert.equal(s.concurrency, 8);
  assert.equal(s.backend.server.baseUrl, 'http://127.0.0.1:8000/v1');
  assert.equal(s.backend.server.model, '');
  assert.equal(normalizeBaseUrl('http://localhost:1234/v1/chat/completions/'), 'http://localhost:1234/v1');
});

test('siteKey uses the Public Suffix List (M5)', () => {
  assert.equal(siteKey('www.zdf.de'), 'zdf.de');
  assert.equal(siteKey('zdf.de'), 'zdf.de');
  assert.equal(siteKey('www.orf.at'), 'orf.at');
  assert.equal(siteKey('tvthek.orf.at'), 'orf.at');
  assert.equal(sameSite('www.orf.at', 'tvthek.orf.at'), true);
  assert.equal(sameSite('www.zdf.de', 'zdf.de'), true);
  assert.equal(siteKey('www.abc.net.au'), 'abc.net.au');
  assert.equal(siteKey('shop.example.com.br'), 'example.com.br');
  assert.equal(siteKey('alice.github.io'), 'alice.github.io');
  assert.equal(sameSite('alice.github.io', 'bob.github.io'), false);
  assert.equal(siteKey('www.lemonde.fr'), 'lemonde.fr');
  assert.equal(siteKey('dailyherald.test'), 'dailyherald.test');
  assert.equal(siteKey('a.dailyherald.test'), 'dailyherald.test');
});

test('round 5 m2: a path or a port is dropped, and the user is told the rule covers the whole site', async () => {
  const { droppedNote } = await import('../../src/shared/patterns.ts');
  const r = normalizePattern('news.example.org/sport/*');
  assert.equal(r.value, 'news.example.org');
  assert.deepEqual(r.dropped, ['path']);
  assert.equal(droppedNote(r), 'Paths are ignored: this rule covers all of news.example.org.');
  const p = normalizePattern('localhost:8080');
  assert.deepEqual(p.dropped, ['port']);
  assert.match(droppedNote(p), /Ports are ignored: this rule covers all of localhost/);
  assert.equal(droppedNote(normalizePattern('https://example.com/')), '');
  assert.equal(normalizePattern('example.com').dropped, undefined);
});
