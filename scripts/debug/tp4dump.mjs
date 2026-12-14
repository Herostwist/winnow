import { startServer } from '../../fixtures/thirdparty4/server.mjs';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../../tests/harness.mjs';
const [dist, ...names] = process.argv.slice(2);
const srv = await startServer(0);
const app = await launchWithExtension({ headless: true, mapAll: true, dist });
await configure(app.sw, { debug: true });
for (const n of names) {
  const page = await app.context.newPage();
  const u = `http://fc5.test:${srv.port}/${n}.html`;
  await page.goto(u); const t = await tabIdFor(app.sw, u); await waitForQuiet(app.sw, t);
  const dump = (await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }).catch(() => null), t)) ?? [];
  ;
  for (const r of dump) if (r.decision?.action === 'hide' || r.hidden && r.hidden !== 'no' || r.desc?.facts?.gate !== undefined) console.log(n, JSON.stringify({g: r.desc?.facts?.gate, drop: r.desc?.facts?.labelDrop, lab: r.desc?.label, x: r.desc?.facts?.gateX}), r.decision?.action, r.decision?.rule, (r.decision?.reason ?? '').slice(0, 90), '|', (r.desc?.text ?? '').slice(0, 50));
  await page.close();
}
await app.close(); srv.server.close();
