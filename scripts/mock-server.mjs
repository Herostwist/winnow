// Deterministic OpenAI-compatible mock model server for e2e tests.
//
// Rule: a region whose description has a disclosure `label:` line or an other-site `frame:`
// is an ad; everything else is keep. Deliberately credulous (it says "ad" to any label or
// frame), so e2e tests show the code-side evidence policy stopping wrong hides. This tests
// the extension plumbing, not model quality (that's `npm run eval`).
// Single-region requests (#r …) get {"v":"ad"|"keep"}; batch requests (#c1 …) get id lists.
//
//   GET  /v1/models
//   POST /v1/chat/completions
//   GET  /__requests    (test introspection: bodies received)
//   POST /__config      { delayMs, apiKey, fail: 'auth'|'500'|'garbage'|null, garbleFirst: n, garbleMatch: text, models }
//                       garbleFirst: the next n single-region answers are garbage, then normal
//                       garbleMatch: always garbage for a region whose description contains text
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export function startMockServer(port = 0) {
  const state = { delayMs: 30, apiKey: '', fail: null, garbleFirst: 0, garbleMatch: null, models: ['mock-small', 'mock-large'], requests: [] };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    let body = '';
    for await (const chunk of req) body += chunk;
    const json = (code, obj) => {
      res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify(obj));
    };
    if (url.pathname === '/__requests') return json(200, state.requests);
    if (url.pathname === '/__config') {
      Object.assign(state, JSON.parse(body || '{}'));
      const cfg = JSON.parse(body || '{}');
      if (cfg.reset) {
        state.requests = [];
        if (cfg.garbleFirst === undefined) state.garbleFirst = 0;
        if (cfg.garbleMatch === undefined) state.garbleMatch = null;
      }
      return json(200, { ok: true });
    }
    if (state.apiKey && req.headers.authorization !== `Bearer ${state.apiKey}`) return json(401, { error: { message: 'unauthorized' } });
    if (state.fail === 'auth') return json(401, { error: { message: 'unauthorized' } });
    if (url.pathname === '/v1/models') return json(200, { object: 'list', data: state.models.map((id) => ({ id, object: 'model' })) });
    if (url.pathname === '/v1/chat/completions') {
      const reqBody = JSON.parse(body || '{}');
      state.requests.push(reqBody);
      if (!state.models.includes(reqBody.model)) return json(404, { error: { message: `model '${reqBody.model}' not found` } });
      if (state.fail === '500') return json(500, { error: { message: 'boom' } });
      await new Promise((r) => setTimeout(r, state.delayMs));
      const user = reqBody.messages?.find((m) => m.role === 'user')?.content ?? '';
      const isAdBlock = (b) => /\n\s+label: /.test(b) || /\n\s+frame: \S+ other-site/.test(b);
      if (/^#r /m.test(user)) {
        const garble = (state.garbleMatch && user.includes(state.garbleMatch)) || (state.garbleFirst > 0 && state.garbleFirst-- > 0);
        const content = state.fail === 'garbage' || garble ? 'I think they are all fine!' : JSON.stringify({ v: isAdBlock(user) ? 'ad' : 'keep' });
        return json(200, { id: 'mock', object: 'chat.completion', model: reqBody.model, choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] });
      }
      const out = { ad: [], likely: [], unsure: [] };
      const blocks = user.split(/\n(?=#c\d+ )/);
      for (const b of blocks) {
        const m = /^#(c\d+) /m.exec(b);
        if (!m) continue;
        if (isAdBlock(b)) out.ad.push(m[1]);
      }
      const content = state.fail === 'garbage' ? 'I think they are all fine!' : JSON.stringify(out);
      return json(200, { id: 'mock', object: 'chat.completion', model: reqBody.model, choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] });
    }
    json(404, { error: { message: 'not found' } });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, state })));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const port = Number(process.env.PORT || 8765);
  await startMockServer(port);
  console.log(`mock model server on http://127.0.0.1:${port}/v1`);
}
