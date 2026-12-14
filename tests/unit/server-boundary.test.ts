import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { ServerBackend } from '../../src/background/backends/server.ts';

test('server discovery and inference refuse redirects before a second request', async () => {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    seen.push(req.url ?? '');
    if (req.url === '/elsewhere') return void res.end('{}');
    res.writeHead(307, { Location: '/elsewhere' }).end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = (server.address() as { port: number }).port;
    const s = new ServerBackend({ baseUrl: 'http://127.0.0.1:' + port + '/v1', model: 'm', apiKey: 'mock', timeoutMs: 5000 });
    await assert.rejects(s.listModels(AbortSignal.timeout(5000)));
    await assert.rejects(s.complete([{ role: 'user', content: 'Mock region' }], { schema: {}, maxTokens: 8, logprobs: false }, AbortSignal.timeout(5000)));
    assert.deepEqual(seen, ['/v1/models', '/v1/chat/completions']);
  } finally {
    server.close();
  }
});
