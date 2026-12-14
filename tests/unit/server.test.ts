// The server backend against a fake fetch: thinking switches, surrogate safety, per-field
// drops, no latching on content errors, and the reasoning-only retry.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ServerBackend, resetCompatMemory, type Compat } from '../../src/background/backends/server.ts';
import type { CandidateIn } from '../../src/shared/types.ts';

const cand: CandidateIn = {
  id: 'c1',
  d: { kind: 'card', tag: 'li', w: 300, h: 200, pos: 'top-left', fixed: false, text: `Great boots 👍${'\ud83d'}`, label: null, links: { total: 1, offsite: 0, hosts: [] }, frame: null, images: 0, alts: [], tokens: [], context: '' },
};
const ctx = { host: 'shop.example', title: 'Shop', lang: 'en' };
type Handler = (body: Record<string, unknown>) => { status: number; json?: unknown; text?: string };
let calls: Record<string, unknown>[] = [];

function fakeFetch(h: Handler) {
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push(body);
    const r = h(body);
    const text = r.text ?? JSON.stringify(r.json);
    return new Response(text, { status: r.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}
const ok = (content: unknown, extra: Record<string, unknown> = {}) => ({ status: 200, json: { choices: [{ message: { content, ...extra }, finish_reason: 'stop' }] } });
const store = () => {
  const m = new Map<string, Compat>();
  return { m, get: async (k: string) => m.get(k), set: async (k: string, v: Compat) => void m.set(k, v) };
};
const backend = (s = store()) => new ServerBackend({ baseUrl: 'http://127.0.0.1:9999/v1', model: 'm', apiKey: '', timeoutMs: 5000 }, s);

beforeEach(() => {
  calls = [];
  resetCompatMemory();
});

test('every request carries all thinking-off switches and a well-formed body', async () => {
  fakeFetch(() => ok('{"v":"keep"}'));
  const out = await backend().judge({ candidates: [cand], context: ctx }, AbortSignal.timeout(5000));
  assert.equal(out.verdicts.c1!.verdict, 'keep');
  const b = calls[0]!;
  assert.deepEqual(b.chat_template_kwargs, { enable_thinking: false });
  assert.equal(b.enable_thinking, false);
  assert.equal(b.reasoning_effort, 'none');
  assert.equal(b.think, false);
  assert.equal((b.response_format as { type: string }).type, 'json_schema');
  // No unpaired surrogate survives into the request.
  const text = JSON.stringify(b.messages);
  assert.doesNotMatch(text, /\\ud83d(?!\\ud)/i);
  assert.doesNotMatch(String((b.messages as { content: string }[])[1]!.content), /[\ud800-\udbff](?![\udc00-\udfff])/);
});

test('a content error (400 surrogate/context) does not change the request shape', async () => {
  const s = store();
  fakeFetch(() => ({ status: 400, text: '{"error":{"message":"Invalid string: unpaired UTF-16 surrogate"}}' }));
  await assert.rejects(backend(s).judge({ candidates: [cand], context: ctx }, AbortSignal.timeout(5000)));
  fakeFetch(() => ok('{"v":"ad"}'));
  calls = [];
  await backend(s).judge({ candidates: [cand], context: ctx }, AbortSignal.timeout(5000));
  assert.equal((calls[0]!.response_format as { type: string }).type, 'json_schema');
  assert.deepEqual(calls[0]!.chat_template_kwargs, { enable_thinking: false });
  assert.equal(s.m.size, 0);
});

test('a rejected field is dropped alone; thinking stays off; the shape persists', async () => {
  const s = store();
  fakeFetch((b) => ('reasoning_effort' in b ? { status: 400, text: '{"error":"reasoning_effort must be one of low, medium, high"}' } : ok('{"v":"ad"}')));
  await backend(s).judge({ candidates: [cand], context: ctx }, AbortSignal.timeout(5000));
  assert.equal(calls.length, 2);
  assert.ok(!('reasoning_effort' in calls[1]!));
  assert.deepEqual(calls[1]!.chat_template_kwargs, { enable_thinking: false });
  const saved = [...s.m.values()][0]!;
  assert.deepEqual(saved.dropped, ['reasoning_effort']);
  // A fresh worker (memory cleared) starts from the persisted shape.
  resetCompatMemory();
  calls = [];
  await backend(s).judge({ candidates: [cand], context: ctx }, AbortSignal.timeout(5000));
  assert.equal(calls.length, 1);
  assert.ok(!('reasoning_effort' in calls[0]!));
});

test('a server that rejects json_schema steps down to json_object, keeping thinking off', async () => {
  fakeFetch((b) => ((b.response_format as { type: string } | undefined)?.type === 'json_schema' ? { status: 400, text: 'response_format json_schema not supported' } : ok('{"v":"keep"}')));
  await backend().judge({ candidates: [cand], context: ctx }, AbortSignal.timeout(5000));
  assert.equal((calls.at(-1)!.response_format as { type: string }).type, 'json_object');
  assert.deepEqual(calls.at(-1)!.chat_template_kwargs, { enable_thinking: false });
});

test('a reasoning-only reply is retried once with a bigger budget and /no_think', async () => {
  let n = 0;
  fakeFetch(() => (n++ === 0 ? { status: 200, json: { choices: [{ message: { content: null, reasoning_content: 'Thinking…' }, finish_reason: 'length' }] } } : ok('{"v":"ad"}')));
  const out = await backend().judge({ candidates: [cand], context: ctx }, AbortSignal.timeout(5000));
  assert.equal(out.verdicts.c1!.verdict, 'ad');
  assert.equal(calls.length, 2);
  assert.ok((calls[1]!.max_tokens as number) >= 512);
  assert.match(String((calls[1]!.messages as { content: string }[]).at(-1)!.content), /\/no_think$/);
});

test('persistent thinking surfaces a specific, actionable error', async () => {
  fakeFetch(() => ({ status: 200, json: { choices: [{ message: { content: '', reasoning_content: 'Thinking…' }, finish_reason: 'length' }] } }));
  await assert.rejects(backend().judge({ candidates: [cand], context: ctx }, AbortSignal.timeout(5000)), (e: { code: string; message: string }) => e.code === 'thinking' && /Turn thinking off/.test(e.message));
});
