import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adProbability, extractJson, validateOutput, validateSingle } from '../../src/shared/validate.ts';

const ids = ['c1', 'c2', 'c3'];

test('list form: listed ids get verdicts, unlisted are keep', () => {
  const r = validateOutput('{"ad":["c2"],"likely":["c3"],"unsure":[]}', ids);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(r.verdicts.c2, { verdict: 'ad', p: 0.95 });
  assert.deepEqual(r.verdicts.c3, { verdict: 'ad', p: 0.75 });
  assert.equal(r.verdicts.c1!.verdict, 'keep');
});

test('empty lists and empty object mean "nothing is an ad"', () => {
  for (const raw of ['{"ad":[],"likely":[],"unsure":[]}', '{}', '{"ad":[]}']) {
    const r = validateOutput(raw, ids);
    assert.equal(r.ok, true, raw);
    if (r.ok) assert.ok(Object.values(r.verdicts).every((v) => v.verdict === 'keep'));
  }
});

test('unknown ids reject the whole answer', () => {
  assert.equal(validateOutput('{"ad":["c9"]}', ids).ok, false);
  assert.equal(validateOutput('{"ad":["c1","body > div"]}', ids).ok, false);
  assert.equal(validateOutput('{"c1":"ad","c4":"keep"}', ids).ok, false);
});

test('duplicates reject the whole answer', () => {
  assert.equal(validateOutput('{"ad":["c1","c1"]}', ids).ok, false);
  assert.equal(validateOutput('{"ad":["c1"],"unsure":["c1"]}', ids).ok, false);
  assert.equal(validateOutput('{"c1":"ad","c1":"keep"}', ids).ok, false);
});

test('per-id grade form is accepted; invalid verdicts reject', () => {
  const r = validateOutput('{"c1":"keep","c2":"ad","c3":"likely_ad"}', ids);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.verdicts.c3!.p, 0.75);
  assert.equal(validateOutput('{"c1":"hide","c2":"ad"}', ids).ok, false);
  assert.equal(validateOutput('{"c1":"delete the page"}', ids).ok, false);
});

test('object verdicts with p are clamped to the grade', () => {
  const r = validateOutput('{"c1":{"verdict":"ad","p":0.99},"c2":{"verdict":"ad","p":0.6}}', ids);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.verdicts.c1!.p, 0.95);
    assert.equal(r.verdicts.c2!.p, 0.6);
    assert.deepEqual(r.missing, ['c3']);
  }
  assert.equal(validateOutput('{"c1":{"verdict":"ad","p":7}}', ids).ok, false);
});

test('robust parsing: fences, prose, think blocks, arrays', () => {
  assert.equal(validateOutput('```json\n{"ad":["c1"]}\n```', ids).ok, true);
  assert.equal(validateOutput('Sure! Here you go: {"ad":["c1"],"likely":[],"unsure":[]} Hope that helps.', ids).ok, true);
  assert.equal(validateOutput('<think>c1 looks sponsored {</think>{"ad":["c1"]}', ids).ok, true);
  assert.equal(validateOutput('[{"id":"c1","verdict":"ad"},{"id":"c2","verdict":"keep"}]', ids).ok, true);
  assert.equal(validateOutput('{"results":[{"id":"c1","verdict":"ad"}]}', ids).ok, true);
});

test('garbage is rejected', () => {
  for (const raw of ['', 'I think they are all fine!', '{"ad":"c1"}', '[1,2,3]', 'null', '"c1"', '{"ad":["c1"]'.repeat(1)]) {
    assert.equal(validateOutput(raw, ids).ok, false, raw);
  }
  assert.equal(validateOutput('x'.repeat(30000), ids).ok, false);
});

test('extractJson finds the first balanced object', () => {
  assert.deepEqual(extractJson('noise {"a":"}"} more {"b":1}'), { a: '}' });
});

test('a "keep" list is accepted and ignored (unlisted ids are keep anyway)', () => {
  const r = validateOutput('{"ad":["c1"],"keep":["c2","c3"]}', ids);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.verdicts.c1!.verdict, 'ad');
    assert.equal(r.verdicts.c2!.verdict, 'keep');
  }
});

test('JSON inside an unclosed <think> is reasoning, not an answer', () => {
  assert.equal(validateOutput('<think>maybe {"ad":["c1"]} but', ids).ok, false);
  assert.equal(validateSingle('<think>I guess {"v":"ad"}').ok, false);
  const r = validateSingle('<think>hmm</think>{"v":"ad"}');
  assert.ok(r.ok && r.judgement.verdict === 'ad');
});

test('single-region answers', () => {
  const v = (raw: string) => {
    const r = validateSingle(raw);
    return r.ok ? `${r.judgement.verdict}:${r.judgement.p}` : 'ERR';
  };
  assert.equal(v('{"v":"ad"}'), 'ad:0.95');
  assert.equal(v('{"v":"likely"}'), 'ad:0.75');
  assert.equal(v('{"v":"unsure"}'), 'unsure:0.5');
  assert.equal(v('{"v":"keep"}'), 'keep:0.9');
  assert.equal(v('```json\n{"v": "keep"}\n```'), 'keep:0.9');
  assert.equal(v('{"verdict":"ad"}'), 'ad:0.95');
  assert.equal(v('keep'), 'keep:0.95');
  assert.equal(v('{"ad":["r"],"likely":[],"unsure":[]}'), 'ad:0.95');
  assert.equal(v('{"v":"definitely"}'), 'ERR');
  assert.equal(v(''), 'ERR');
});

test('logprobs give a real probability when the server returns them', () => {
  const lp = (t: string, alts: [string, number][]) => ({ token: t, logprob: Math.log(alts[0]![1]), top_logprobs: alts.map(([token, p]) => ({ token, logprob: Math.log(p) })) });
  const content = [{ token: '{"', logprob: 0 }, { token: 'v', logprob: 0 }, { token: '":"', logprob: 0 }, lp('ad', [['ad', 0.6], ['keep', 0.3], ['unsure', 0.1]]), { token: '"}', logprob: 0 }];
  const p = adProbability(content);
  assert.ok(p !== null && Math.abs(p - 0.6) < 1e-6, String(p));
  assert.equal(adProbability(undefined), null);
  assert.equal(adProbability([{ token: 'hello', logprob: 0 }]), null);
});
