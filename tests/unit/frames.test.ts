// Round 7: frames describe themselves. Merging nested reports, the frame model's features,
// and the policy rules that read the report (L4, F12's exception, F16).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanSelf, mergeSelf, selfVector, SELF_NAMES, type StoredSelf } from '../../src/shared/frameSelf.ts';
import { FRAME_NAMES, FRAME_VERSION, frameVector, selfCreative } from '../../src/shared/frameModel.ts';
import { scoreTrees, type GateNode } from '../../src/shared/gateScore.ts';
import { decide, precheck } from '../../src/shared/policy.ts';
import type { CandidateDescriptor, FrameInfo, FrameSelf, Judgement, RegionFacts } from '../../src/shared/types.ts';

const S = (o: Partial<FrameSelf> = {}): FrameSelf => ({
  depth: 1, xParent: true, xTop: true, blank: false, elements: 10, textLen: 0, cover: 0, links: 0, linksThird: 0, linksRedirect: 0,
  infoIcon: false, closeCtl: false, cta: false, media: false, inputs: 0, password: false, mapCtl: false, playerCtl: false, chart: false,
  pager: false, longText: false, empty: false, kids: 0, ...o,
});
const facts = (o: Partial<RegionFacts> = {}): RegionFacts => ({ adSize: true, adName: false, inArticle: false, linkList: false, dialog: false, form: false, player: false, offsiteHosts: 0, textLen: 0, frameShare: 1, ...o });
const frame = (o: Partial<FrameInfo> = {}): FrameInfo => ({ host: 'slot.example.net', offsite: true, title: '', embed: null, fullscreen: false, ...o });
const d = (fr: FrameInfo | null, f: Partial<RegionFacts> = {}): CandidateDescriptor => ({
  kind: 'iframe', tag: 'iframe', w: 300, h: 250, pos: 'middle-right', fixed: false, text: '', label: null,
  links: { total: 0, offsite: 0, hosts: [] }, frame: fr, images: 0, alts: [], tokens: [], context: '', facts: facts(f),
});
const CREATIVE = S({ cover: 1, links: 2, linksThird: 2, linksRedirect: 1, infoIcon: true, media: true });
const J = (p: number, at = 0.9): Judgement => ({ verdict: 'unsure', p: 0.5, pAd: 0.5, source: 'builtin', frame: { p, at } });

test('cleanSelf rejects bad shapes and clamps cover', () => {
  assert.equal(cleanSelf(null), null);
  assert.equal(cleanSelf({ ...S(), elements: -1 }), null);
  assert.equal(cleanSelf({ ...S(), textLen: 'x' }), null);
  assert.equal(cleanSelf({ ...S(), cover: 4 })!.cover, 1);
  assert.equal(cleanSelf({ ...S(), infoIcon: 'yes' })!.infoIcon, false); // only true counts
});

test('mergeSelf: a slot frame takes its creative child (cover scaled by share, flags ORed)', () => {
  const store = new Map<string, StoredSelf>([
    ['slot', { self: S({ empty: true, elements: 4 }), kids: [{ token: 'cre', share: 0.9 }] }],
    ['cre', { self: CREATIVE, kids: [] }],
  ]);
  const m = mergeSelf('slot', (t) => store.get(t))!;
  assert.equal(m.kids, 1);
  assert.equal(m.elements, 14);
  assert.ok(Math.abs(m.cover - 0.9) < 1e-9);
  assert.equal(m.infoIcon, true);
  assert.equal(m.media, true);
  assert.equal(m.empty, false);
});

test('mergeSelf: empty only when the whole chain is empty; cycles and depth are bounded', () => {
  const store = new Map<string, StoredSelf>([
    ['a', { self: S({ empty: true }), kids: [{ token: 'b', share: 1 }] }],
    ['b', { self: S({ empty: true }), kids: [{ token: 'a', share: 1 }] }],
  ]);
  const m = mergeSelf('a', (t) => store.get(t))!;
  assert.equal(m.empty, true);
  assert.equal(m.kids, 1);
  assert.equal(mergeSelf('missing', (t) => store.get(t)), undefined);
});

test('selfVector and frameVector match their name lists', () => {
  assert.equal(selfVector(S()).length, SELF_NAMES.length);
  assert.equal(frameVector(d(frame({ self: CREATIVE }))).length, FRAME_NAMES.length);
  assert.equal(frameVector(d(frame())).length, FRAME_NAMES.length); // no report: -1 fill
});

test('selfCreative needs a covering click that leaves, and no widget controls', () => {
  assert.ok(selfCreative(d(frame({ self: CREATIVE }))));
  assert.ok(!selfCreative(d(frame({ self: { ...CREATIVE, cover: 0.2 } }))));
  assert.ok(!selfCreative(d(frame({ self: { ...CREATIVE, linksThird: 0, linksRedirect: 0 } }))));
  assert.ok(!selfCreative(d(frame({ self: { ...CREATIVE, mapCtl: true } }))));
  assert.ok(!selfCreative(d(frame({ self: { ...CREATIVE, empty: true } }))));
  assert.ok(!selfCreative(d(frame())));
});

test('L4: the frame model above its threshold hides a reporting frame', () => {
  const x = d(frame({ self: CREATIVE }));
  assert.equal(decide(x, J(0.95), 0.7).rule, 'L4');
  assert.equal(decide(x, J(0.95), 0.7).action, 'hide');
  assert.notEqual(decide(x, J(0.5), 0.7).action, 'hide');
  // No report: no L4, whatever the score.
  assert.notEqual(decide(d(frame()), J(0.99), 0.7).rule, 'L4');
  // The model's "keep" still wins.
  assert.equal(decide(x, { ...J(0.99), verdict: 'keep' }, 0.7).action, 'keep');
});

test('L4 never applies to widgets, players or an article around a slot', () => {
  for (const w of [{ mapCtl: true }, { playerCtl: true }, { chart: true }, { inputs: 2 }, { password: true }, { pager: true }, { longText: true }]) {
    const r = decide(d(frame({ self: { ...CREATIVE, ...w } })), J(0.99), 0.7);
    assert.notEqual(r.action, 'hide', JSON.stringify(w));
    assert.equal(r.rule, 'F16', JSON.stringify(w));
  }
  assert.notEqual(decide(d(frame({ self: CREATIVE, fullscreen: true })), J(0.99), 0.7).action, 'hide');
  assert.notEqual(decide(d(frame({ self: CREATIVE }), { frameShare: 0.3 }), J(0.99), 0.7).action, 'hide');
  assert.notEqual(decide(d(frame({ self: CREATIVE }), { textLen: 400 }), J(0.99), 0.7).action, 'hide');
});

test('F12: the site’s own frame is kept unless it reports a creative that leaves the site', () => {
  const own = frame({ host: '', offsite: false });
  assert.equal(decide(d(own), J(0.99), 0.7).rule, 'F12');
  assert.equal(decide(d({ ...own, self: S({ chart: true, media: true }) }), J(0.99), 0.7).rule, 'F12');
  assert.equal(decide(d({ ...own, self: CREATIVE }), J(0.99), 0.7).rule, 'L4');
});

test('shipped frame weights: version matches and the JS scorer reproduces LightGBM', (t) => {
  const W = JSON.parse(fs.readFileSync(new URL('../../assets/model/winnow-frame.json', import.meta.url), 'utf8')) as { version: string; names: string[]; trees: GateNode[]; base: number };
  // Said out loud rather than passing quietly: without trees rule L4 is off and no ad frame is
  // hidden on its self-report (tests/e2e/frames.spec.ts "decision" is expected to fail).
  if (!W.trees.length) return t.skip('assets/model/winnow-frame.json has no trees yet: rule L4 is off until the frame model is trained');
  assert.equal(W.version, FRAME_VERSION);
  assert.deepEqual(W.names, [...FRAME_NAMES]);
  const P = JSON.parse(fs.readFileSync(new URL('../../assets/model/winnow-frame-parity.json', import.meta.url), 'utf8')) as { x: number[][]; p: number[] };
  for (let i = 0; i < P.x.length; i++) assert.ok(Math.abs(scoreTrees(W.base, W.trees, P.x[i]!) - P.p[i]!) < 1e-5, `row ${i}`);
});

// Round 9: a report sent while a frame (or one inside it) was still filling in is marked early,
// and rule L4 does not hide on it: a slow widget looks like a bare creative at first.
test('an early report carries up the chain, and L4 waits for a settled one', async () => {
  const { frameModelAd } = await import('../../src/shared/policy.ts');
  const base = cleanSelf({ depth: 1, elements: 5, textLen: 0, cover: 0.95, links: 1, linksThird: 1, linksRedirect: 1, inputs: 0, infoIcon: true })!;
  const store = new Map<string, StoredSelf>([
    ['slot', { self: base, kids: [{ token: 'kid', share: 1 }] }],
    ['kid', { self: { ...base, early: true }, kids: [] }],
  ]);
  assert.equal(mergeSelf('slot', (t) => store.get(t))!.early, true);
  assert.equal(cleanSelf({ ...base, early: 'yes' })!.early, undefined, 'only a real true counts');
  const d = (self: object) => ({ kind: 'iframe', tag: 'iframe', w: 300, h: 250, text: '', label: null, links: { total: 0, offsite: 0, hosts: [] }, frame: { host: 'ads.example', offsite: true, self }, images: 0, facts: { frameShare: 1, textLen: 0 } }) as any;
  const j = { verdict: 'unsure', p: 0.5, source: 'builtin', frame: { p: 0.9999, at: 0.9978 } } as any;
  assert.equal(frameModelAd(d(base), j), true);
  assert.equal(frameModelAd(d({ ...base, early: true }), j), false);
  const click = { ...base, links: 2, linksRedirect: 0, early: true, quiet: true, disclosedClick: true };
  assert.equal(frameModelAd(d(cleanSelf(click)!), j), true);
  for (const change of [{ quiet: false }, { disclosedClick: 'true' }, { linksThird: 0 },
    { linksSite: 1 }, { inputs: 1 }, { loadingContent: true }, { infoIcon: false }, { links: 3 }]) {
    assert.equal(frameModelAd(d(cleanSelf({ ...click, ...change })!), j), false, JSON.stringify(change));
  }
  assert.equal(frameModelAd(d({ ...click, kids: 1 }), j), false);
});

test('F17 keeps a publisher feed with a leading picture even at maximum model confidence', () => {
  for (const cover of [0.49, 0.5, 0.56, 1]) {
    const desc = d(frame({ self: S({ cover, media: true, links: 3, linksSite: 3 }) }));
    const result = decide(desc, { ...J(1), verdict: 'ad', p: 1, pAd: 1 }, 0.7);
    assert.equal(result.rule, 'F17');
    assert.equal(result.action, 'unsure'); // a model disagreement cannot authorise a hide
    assert.equal(precheck(desc, 'builtin')?.action, 'keep');
  }
});

test('a single publisher story survives provider links, and a loading poster is inconclusive', () => {
  for (const self of [
    S({ links: 2, linksSite: 1, media: true, cover: 0.93 }),
    S({ links: 1, linksThird: 0, textLen: 26 }),
    S({ links: 0, media: true, textLen: 12 }),
    S({ empty: true }),
  ]) {
    const desc = d(frame({ self, title: 'Advertisement', embed: 'ad' }));
    assert.equal(decide(desc, J(1), 0.7).rule, 'F17');
  }
});

test('a loading child vetoes even a high-confidence commercial placement until content arrives', () => {
  const store = new Map<string, StoredSelf>([
    ['box', { self: S(), kids: [{ token: 'inside', share: 1 }] }],
    ['inside', { self: cleanSelf({ ...CREATIVE, loadingContent: true })!, kids: [] }],
  ]);
  const verdict = () => decide(d(frame({ self: mergeSelf('box', key => store.get(key))! })), J(1), 0.7);
  assert.equal(verdict().rule, 'F17');
  assert.equal(verdict().action, 'keep');
  store.set('inside', { self: CREATIVE, kids: [] });
  assert.equal(verdict().action, 'hide');
});

test('a child sale declaration is local to one completed frame and cannot defeat a keep', () => {
  const self = S({ disclosedOffer: true, cta: true, textLen: 80 });
  const accepted = cleanSelf(self)!;
  assert.equal(accepted.disclosedOffer, true);
  assert.equal(cleanSelf({ ...self, disclosedOffer: 1 })!.disclosedOffer, undefined);
  const leaf = d(frame({ self: accepted }));
  assert.equal(precheck(leaf, 'builtin'), null);
  const positive: Judgement = { ...J(1), verdict: 'ad', pAd: 1, p: 1 };
  assert.equal(decide(leaf, { ...positive, verdict: 'keep' }, .8).action, 'keep');
  const vetoes: Partial<FrameSelf>[] = [
    { loadingContent: true }, { independentContent: true }, { early: true, quiet: true },
    { kids: 1 }, { depth: 2 }, { xTop: false }, { links: 1, linksSite: 1 },
    { blank: true }, { cta: false }, { inputs: 1 }, { chart: true }, { mapCtl: true }, { playerCtl: true },
  ];
  for (const veto of vetoes) {
    const desc = d(frame({ self: { ...accepted, ...veto } }));
    assert.equal(precheck(desc, 'builtin')?.action, 'keep', JSON.stringify(veto));
    assert.notEqual(decide(desc, positive, .8).action, 'hide', JSON.stringify(veto));
  }
  for (const other of [{...leaf, tag:'section'}, {...leaf, text:'About this news service'},
    d(frame({self, offsite:false})), d(frame({self, embed:'media'}))]) {
    assert.notEqual(decide(other, positive, .8).action, 'hide');
  }
  const nested = mergeSelf('outer', t => t === 'outer'
    ? { self: S(), kids: [{ token: 'inner', share: 1 }] }
    : { self: accepted, kids: [] })!;
  assert.equal(nested.disclosedOffer, undefined);
});
