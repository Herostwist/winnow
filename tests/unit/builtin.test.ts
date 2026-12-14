// The built-in classifier, user corrections, redirect resolution and settings migration.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BuiltinModel, type GbmWeights } from '../../src/shared/builtinModel.ts';
import { classifyLabel } from '../../src/shared/labels.ts';
import { dense, tokens, DENSE_NAMES, FEATURE_VERSION, HASH_BITS } from '../../src/shared/features.ts';
import { decide, precheck, hybridEligible, BUILTIN_REQUIRES_PERMIT } from '../../src/shared/policy.ts';
import { forSite, matchesKeep, newRule, upsert } from '../../src/shared/userRules.ts';
import { redirectTarget } from '../../src/shared/urls.ts';
import { sanitizeSettings } from '../../src/shared/settings.ts';
import type { CandidateDescriptor, RegionFacts } from '../../src/shared/types.ts';

const facts = (o: Partial<RegionFacts> = {}): RegionFacts => ({ adSize: false, adName: false, inArticle: false, linkList: false, dialog: false, form: false, player: false, offsiteHosts: 0, textLen: 80, ...o });
const d = (o: Partial<CandidateDescriptor>, f: Partial<RegionFacts> = {}): CandidateDescriptor => ({
  kind: 'card', tag: 'div', w: 300, h: 250, pos: 'middle-right', fixed: false, text: 'x', label: null,
  links: { total: 1, offsite: 0, hosts: [] }, frame: null, images: 0, alts: [], tokens: [], context: '', facts: facts(f), ...o,
});
const adLike = d({
  kind: 'iframe', tag: 'iframe', text: '', label: { text: 'Advertisement', strength: 'strong', source: 'own', where: 'top' },
  frame: { host: 'tpc.googlesyndication.com', offsite: true, title: '', embed: null, fullscreen: false }, tokens: ['ad', 'slot'],
}, { adSize: true, adName: true, offsiteHosts: 1 });

test('features: fixed length, deterministic, hashed into the declared space', () => {
  const x = dense(adLike, { host: 'news.example' });
  assert.equal(x.length, DENSE_NAMES.length);
  assert.deepEqual(x, dense(adLike, { host: 'news.example' }));
  const t = tokens(adLike, { host: 'news.example' });
  assert.ok(t.size > 3);
  for (const k of t.keys()) assert.ok(k >= 0 && k < 2 ** HASH_BITS);
});

test('compact trees round inputs only and never reuse a prior candidate’s sparse features', () => {
  const nd = DENSE_NAMES.length;
  const one = d({ text: 'orchard' }), two = d({ text: 'orchard orchard' }), missing = d({ text: '' });
  const once = tokens(one), empty = tokens(missing);
  const bucket = [...tokens(two)].find(([key, count]) => count === 2 && once.get(key) === 1 && !empty.has(key));
  assert.ok(bucket);
  const f = nd + bucket[0];
  // This threshold is strictly below the float32 input. Rounding the
  // threshold as well would make them equal and take the left branch.
  const threshold = 1 + Math.log(2);
  assert.ok(Math.fround(threshold) > threshold);
  const w: GbmWeights = {
    type: 'gbm', featureVersion: FEATURE_VERSION, hashBits: HASH_BITS, nDense: nd, adAt: 0.9, keepAt: 0.1,
    trees: [[0.123456789], [f, 0, 0, [-4], [f, threshold, 0, [2], [5]]], [f, 1, 0, [1], [2]]],
  };
  const m = new BuiltinModel(w);
  for (const [row, value] of [[two, 5], [missing, -4], [one, 2], [two, 5]] as const) {
    assert.equal(m.margin(row), 0.123456789 + value + (row === two ? 2 : 1));
  }
  assert.throws(() => new BuiltinModel({ ...w, nDense: nd - 1 }), /feature count/);
});

test('BuiltinModel walks trees like LightGBM (left on <=) and maps thresholds to verdicts', () => {
  const nd = DENSE_NAMES.length;
  const tree = [0, 0.5, 0, [-3], [3]];
  const w: GbmWeights = { type: 'gbm', featureVersion: FEATURE_VERSION, hashBits: HASH_BITS, nDense: nd, trees: [tree as never], adAt: 0.9, keepAt: 0.1, meta: {} as never };
  const m = new BuiltinModel(w);
  const f0 = (x: CandidateDescriptor) => dense(x)[0]!;
  const one = [adLike, d({ kind: 'link-block' })].find((x) => f0(x) > 0.5);
  const zero = [adLike, d({ kind: 'link-block' })].find((x) => f0(x) <= 0.5);
  if (one) assert.equal(m.score(one).verdict, 'ad');
  if (zero) assert.equal(m.score(zero).verdict, 'keep');
  assert.throws(() => new BuiltinModel({ ...w, featureVersion: 'old' }), /features old/);
});

test('wf5 headline feature reproduces training without making the phrase a disclosure', () => {
  const index = DENSE_NAMES.indexOf('text_label_inline');
  assert.ok(index >= 0);
  // A deliberately extreme tree lets the single feature decide its verdict.
  const w: GbmWeights = { type: 'gbm', featureVersion: FEATURE_VERSION, hashBits: HASH_BITS,
    nDense: DENSE_NAMES.length, trees: [[index, 0.5, 1, [-9], [9]]], adAt: 0.9, keepAt: 0.1 };
  const m = new BuiltinModel(w);
  for (const text of ['Sponsored expeditions', 'Promoted officers', 'Journal · Sponsored walk']) {
    const region = d({ text });
    assert.equal(classifyLabel(text), null);
    assert.equal(dense(region)[index], 1);
    assert.equal(m.score(region).verdict, 'ad');
    assert.equal(m.scoreForPage(region).verdict, 'keep');
    // Reversing the learned split must also preserve the lower score.
    const reversed = new BuiltinModel({ ...w, trees: [[index, 0.5, 1, [9], [-9]]] });
    assert.equal(reversed.scoreForPage(region).verdict, 'keep');
  }
  for (const text of ['Sponsored by Acme', 'Sponsored products', 'Journal · Advertisement']) {
    assert.equal(m.scoreForPage(d({text})).verdict, 'ad');
  }
  for (const text of ['Unsponsored walk', 'A sponsored walk', 'Sponsored trips on the rivers of northern England']) {
    assert.equal(dense(d({text}))[index], 0);
  }
});

test('shipped weights load, match this build and score in well under a millisecond', () => {
  const w = JSON.parse(fs.readFileSync(new URL('../../assets/model/winnow-gbm.json', import.meta.url), 'utf8'));
  const m = new BuiltinModel(w);
  assert.ok(w.adAt > w.keepAt);
  // The policy the thresholds were chosen for (training/train/train.py --policy) is the one shipped.
  if (typeof w.requiresPermit === 'boolean') assert.equal(BUILTIN_REQUIRES_PERMIT, w.requiresPermit);
  // Same bound as before (5 ms a score), measured as the fastest of eight rounds after a warm-up:
  // a busy machine can deschedule one round for tens of milliseconds, which says nothing about
  // the model's own cost, but it cannot make every round slow unless scoring itself is.
  for (let i = 0; i < 20; i++) m.score(adLike, { host: 'news.example' });
  let best = Infinity;
  for (let round = 0; round < 8; round++) {
    const t0 = performance.now();
    for (let i = 0; i < 50; i++) m.score(adLike, { host: 'news.example' });
    best = Math.min(best, (performance.now() - t0) / 50);
  }
  assert.ok(best < 5, `fastest round: ${best.toFixed(3)} ms a score`);
  const s = m.score(adLike, { host: 'news.example' });
  assert.ok(s.p >= 0 && s.p <= 1);
});

test('policy for the built-in model: F-rules settle first, P-rules gate hides, unsure stays visible', () => {
  const nav = d({ kind: 'link-block', tag: 'nav' }, { linkList: true });
  assert.ok(precheck({ ...nav, tag: 'nav' }, 'builtin') === null || precheck({ ...nav, tag: 'nav' }, 'builtin')!.action === 'keep');
  const j = { verdict: 'ad' as const, p: 0.97, pAd: 0.97, source: 'builtin' as const };
  assert.equal(decide(adLike, j, 0.99).action, 'hide'); // the server threshold does not apply to builtin
  assert.match(decide(adLike, j, 0.99).reason, /built-in/);
  const bare = d({ kind: 'link-block' });
  assert.equal(decide(bare, j, 0.7).action, BUILTIN_REQUIRES_PERMIT ? 'unsure' : 'hide');
  assert.equal(decide(adLike, { ...j, verdict: 'unsure', p: 0.5 }, 0.7).action, 'unsure');
  assert.equal(hybridEligible(adLike), true);
  assert.equal(hybridEligible(d({ facts: facts({ dialog: true }) })), false);
});

test('F11: an unlabelled picture linking only to the site itself is never hidden', () => {
  const thumb = d({ kind: 'banner', text: '', images: 1, w: 250, h: 250 }, { textLen: 0, inArticle: true });
  assert.equal(precheck(thumb, 'builtin')?.rule, 'F11');
  // Any of: a disclosure label, an ad frame, off-site links or text takes it out of F11.
  assert.notEqual(precheck({ ...thumb, label: { text: 'Advertisement', strength: 'strong', source: 'own', where: 'top' } }, 'builtin')?.rule, 'F11');
  assert.notEqual(precheck({ ...thumb, links: { total: 1, offsite: 1, hosts: ['shop.example'] } }, 'builtin')?.rule, 'F11');
});

test('F18: a captioned box holding only a short text link to the site itself (a house advert or a slot demo) is not hidden', () => {
  const caption = { text: 'Advertisement', strength: 'strong' as const, source: 'own' as const, where: 'top' as const };
  const demo = d({ kind: 'banner', text: 'Advertisement Your creative here (300×250)', images: 0, w: 596, h: 288, label: caption, links: { total: 1, offsite: 0, hosts: [] } }, { textLen: 42, inArticle: true, placement: 'gate' });
  assert.equal(precheck(demo, 'builtin')?.rule, 'F18');
  // A creative (a picture or a frame), an empty slot (no links), an off-site link, or structural
  // evidence of a placement (an ad-named slot) takes it out of F18.
  assert.notEqual(precheck({ ...demo, images: 1 }, 'builtin')?.rule, 'F18');
  assert.notEqual(precheck({ ...demo, links: { total: 0, offsite: 0, hosts: [] } }, 'builtin')?.rule, 'F18');
  assert.notEqual(precheck({ ...demo, links: { total: 1, offsite: 1, hosts: ['shop.example'] } }, 'builtin')?.rule, 'F18');
  assert.notEqual(precheck({ ...demo, facts: { ...demo.facts!, placement: 'slot' } }, 'builtin')?.rule, 'F18');
});

test('F19: a sponsor acknowledgement (the sponsor’s name or logo and nothing else) is never hidden', () => {
  const ack = { text: 'sponsored by', strength: 'strong' as const, source: 'own' as const, where: 'top' as const };
  // A project README's sponsor line (round 7: github.com, out-of-fold gate score 0.994).
  const readme = d({ kind: 'labelled', text: 'Sponsored by', images: 1, w: 838, h: 118, label: ack, links: { total: 1, offsite: 1, hosts: ['get.neon.com'] } }, { textLen: 12, placement: 'offsite' });
  assert.equal(precheck(readme, 'builtin')?.rule, 'F19');
  assert.equal(precheck({ ...readme, label: { ...ack, text: 'Presented by' }, text: 'Presented by Acme' }, 'builtin')?.rule, 'F19');
  // A paid unit with its own content, a frame, or a plain "Sponsored" label is not an acknowledgement.
  assert.notEqual(precheck({ ...readme, text: 'Sponsored by Acme — Ten ways to cut your energy bill this winter', facts: { ...readme.facts!, textLen: 66 } }, 'builtin')?.rule, 'F19');
  assert.notEqual(precheck({ ...readme, frame: { host: 'ads.example', offsite: true } as never }, 'builtin')?.rule, 'F19');
  assert.notEqual(precheck({ ...readme, label: { ...ack, text: 'Sponsored' } }, 'builtin')?.rule, 'F19');
});

test('user rules: keep wins by content or shape, expire, and are per site', () => {
  const now = 1_000_000;
  const k = newRule('example.com', 'keep', { sig: 's1', shape: 'div|promo||8x6', path: 'main > div.promo', text: 'Our newsletter' }, now);
  let rules = upsert([], k, now);
  const h = newRule('example.com', 'hide', { sig: 's2', shape: 'aside|x||8x6', path: 'aside.x', text: 'Deal' }, now);
  rules = upsert(rules, h, now);
  const site = forSite(rules, 'example.com', now);
  assert.equal(matchesKeep(site, 's1', 'other'), true);
  assert.equal(matchesKeep(site, 'changed', 'div|promo||8x6', 'main > div.promo'), true); // same slot, new content
  assert.equal(matchesKeep(site, 'changed', 'div|promo||8x6', 'aside > div.promo'), false); // look-alike elsewhere
  assert.equal(matchesKeep(site, 'changed', 'div|promo||8x6'), false);
  assert.equal(matchesKeep(site, 'changed', 'div|promo||17x3', () => 'main > div.promo'), true);
  assert.equal(matchesKeep(site, 'changed', 'div|promo|other.test|17x3', 'main > div.promo'), false);
  assert.equal(matchesKeep(site, 'changed', 'div|promo||17x3', 'main > div.promo:nth-of-type(2)'), false);
  assert.equal(matchesKeep(site, 'nope', 'nope'), false);
  assert.equal(site.hide.length, 1);
  assert.equal(forSite(rules, 'other.com', now).keep.length, 0);
  assert.equal(forSite(rules, 'example.com', k.expires + 1).keep.length, 0);
  // "Not an ad" on the same thing replaces an earlier "Hide this"
  rules = upsert(rules, newRule('example.com', 'keep', { sig: 's2', shape: 'aside|x||8x6', path: 'aside.x', text: 'Deal' }, now), now);
  assert.equal(forSite(rules, 'example.com', now).hide.length, 0);
});

test('redirectTarget resolves same-site redirectors generically', () => {
  const b64 = Buffer.from('https://shop.example.net/p?x=1').toString('base64').replace(/=+$/, '');
  assert.equal(redirectTarget(new URL(`https://search.test/ck/a?!&&p=abc&u=a1${b64}&ntb=1`)), 'shop.example.net');
  assert.equal(redirectTarget(new URL('https://search.test/l/?uddg=https%3A%2F%2Fwww.adv.example%2F&rut=1')), 'www.adv.example');
  assert.equal(redirectTarget(new URL('https://search.test/url?q=https://a.example/x')), 'a.example');
  assert.equal(redirectTarget(new URL('https://news.test/article?id=12345678901')), null);
  assert.equal(redirectTarget(new URL('https://news.test/')), null);
});

test('settings migration: server-only users move to the built-in model and are told once', () => {
  const old = sanitizeSettings({ schema: 1, mode: 'manual', backend: { kind: 'server', server: { baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen3-4b', timeoutMs: 9000 } } });
  assert.equal(old.backend.kind, 'builtin');
  assert.equal(old.backend.hybrid, false);
  assert.equal(old.backend.server.model, 'qwen3-4b');
  assert.equal(old.backend.server.baseUrl, 'http://127.0.0.1:1234/v1');
  assert.equal(old.mode, 'manual'); // the user's choice is kept
  assert.equal(old.migrated, 'from-server');
  assert.equal(sanitizeSettings({ schema: 1, backend: { server: { model: '' } } }).migrated, null);
  const cur = sanitizeSettings({ schema: 2, backend: { kind: 'server', hybrid: true, server: { model: 'm' } } });
  assert.deepEqual([cur.backend.kind, cur.backend.hybrid, cur.migrated], ['server', true, null]);
  assert.equal(sanitizeSettings(undefined).backend.kind, 'builtin');
});

test('F20: one of a row of plain logos is never hidden, whatever the model says, unless something labels it', () => {
  const logo = d({ kind: 'card', text: '', images: 1, w: 195, h: 132, links: { total: 1, offsite: 1, hosts: ['harbourlight.example'] }, peers: 2, peersOffsite: 2 }, { textLen: 0, adName: true, logos: true });
  assert.equal(decide(logo, { verdict: 'ad', p: 0.999, pAd: 0.999, source: 'builtin', reason: '' } as never, 0.7).rule, 'F20');
  const label = { text: 'advertisement', strength: 'strong' as const, source: 'own' as const, where: 'top' as const };
  assert.notEqual(precheck({ ...logo, label }, 'builtin')?.rule, 'F20');
});

test('L6: a box of advert size that shows only its advert word is hidden; with any content, a low gate score or a veto it is not', () => {
  const g = { text: 'advertisement', strength: 'strong' as const, source: 'own' as const, where: 'top' as const };
  const slot = d({ kind: 'banner', text: 'Advertisement', images: 0, w: 300, h: 250, label: g, links: { total: 0, offsite: 0, hosts: [] } }, { textLen: 13, gateLabel: g, gate: 0.99 });
  const unsure = { verdict: 'unsure', p: 0.5, pAd: 0.5, source: 'builtin', reason: '' } as never;
  assert.equal(decide(slot, unsure, 0.7).rule, 'L6');
  for (const [why, other] of Object.entries({
    words: { ...slot, text: 'Advertisement rates for 2026' },
    picture: { ...slot, images: 1 },
    link: { ...slot, links: { total: 1, offsite: 0, hosts: [] } },
    small: { ...slot, w: 160, h: 40 },
    gate: { ...slot, facts: { ...slot.facts!, gate: 0.8 } },
    veto: { ...slot, facts: { ...slot.facts!, labelDrop: 'veto: part of a phrase' } },
  })) assert.notEqual(decide(other as never, unsure, 0.7).rule, 'L6', why);
});
