// node scripts/debug/fxdump.mjs <dist> <host> <path> [selector-substring]
import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../../tests/harness.mjs';
const [dist, host, file, filt] = process.argv.slice(2);
const fx = await startFixtureServer(0); const port = fx.address().port;
const app = await launchWithExtension({ headless: true, dist });
await configure(app.sw, { schema: 2, mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: false, debug: true, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
const page = await app.context.newPage();
const u = `http://${host}:${port}/${file}`;
await page.goto(u, { waitUntil: 'load' });
const t = await tabIdFor(app.sw, u);
await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'run' }, { frameId: 0 }), t);
await waitForQuiet(app.sw, t, { quietMs: 800, timeoutMs: 20000 });
const dump = (await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }).catch(() => null), t)) ?? [];
for (const r of dump) {
  const txt = (r.desc?.text ?? '').slice(0, 50);
  if (filt && !txt.toLowerCase().includes(filt.toLowerCase()) && !(r.desc?.label?.text ?? '').includes(filt)) continue;
  console.log(r.hidden, r.decision?.action, r.decision?.rule, 'g=' + (r.desc?.facts?.gate?.toFixed?.(4) ?? '-'), 'drop=' + (r.desc?.facts?.labelDrop ?? ''), 'lab=' + (r.desc?.label?.text ?? ''), '|', (r.decision?.reason ?? '').slice(0, 60), '|', txt);
}
await app.close(); fx.close();
