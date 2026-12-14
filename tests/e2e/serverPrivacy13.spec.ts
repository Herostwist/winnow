import { test, expect } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { configure, launchWithExtension } from '../harness.mjs';

async function serve(server: Server) {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/v1';
}

for (const screen of ['options', 'onboarding']) {
  test(screen + ' never copies a saved key to a different address', async () => {
    const sent: string[] = [];
    const reply = JSON.stringify({data:[{id:'tiny'}]});
    const first = createServer((_req, res) => res.end(reply));
    const second = createServer((req, res) => {
      if (req.method !== 'OPTIONS') sent.push(req.headers.authorization ?? 'none');
      res.end(reply);
    });
    const old = await serve(first);
    const next = await serve(second);
    const app = await launchWithExtension({ headless: true });
    try {
      // Simulate an upgrade from a version with no saved server address beside the key.
      await configure(app.sw, { backend: { kind: 'server', hybrid: false, server: { baseUrl: old, model: 'tiny' } } }, 'first-test-key');
      const p = await app.context.newPage();
      const welcome = screen === 'onboarding';
      await p.goto('chrome-extension://' + app.extensionId + '/' + screen + '.html' + (welcome ? '#server' : ''));
      const field = p.locator(welcome ? '#ob-url' : '#base-url');
      const key = p.locator(welcome ? '#ob-key' : '#api-key');
      await expect(key).toHaveValue('first-test-key');
      if (welcome) await expect(p.locator('#ob-result')).toContainText('Found');
      await field.fill(next);
      await field.press('Tab');
      if (welcome) await p.locator('#ob-detect').click();
      await expect.poll(() => sent.length).toBeGreaterThan(0);
      await expect(key).toHaveValue('');
      expect(sent.every(s => s === 'none')).toBe(true);
      await key.fill('second-test-key');
      await key.press('Tab');
      if (welcome) await p.locator('#ob-detect').click();
      await expect.poll(() => sent).toContain('Bearer second-test-key');
      expect(sent).not.toContain('Bearer first-test-key');
    } finally {
      await app.close();
      first.close();
      second.close();
    }
  });
}
