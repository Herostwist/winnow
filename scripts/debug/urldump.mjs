// What Winnow decided on a page, one line per candidate.  node scripts/debug/urldump.mjs <build> <url> [json]
import path from 'node:path';
import { configure, launchWithExtension, scrollThrough, tabIdFor, waitForQuiet } from '../../tests/harness.mjs';
const [dist, url, json] = process.argv.slice(2);
const app = await launchWithExtension({ headless: true, ...(/\.test[:/]/.test(url) ? { mapAll: true } : { realistic: true }), dist: path.resolve(dist) });
await configure(app.sw, { debug: true });
const page = await app.context.newPage();
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForTimeout(1500);
await scrollThrough(page, 200);
const t = await tabIdFor(app.sw, page.url());
await waitForQuiet(app.sw, t, { quietMs: 1200, timeoutMs: 20000 }).catch(() => {});
const dump = (await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }).catch(() => null), t)) ?? [];
for (const r of dump) {
  const f = r.desc?.facts ?? {};
  console.log(r.hidden, r.decision?.action, r.decision?.rule, `${r.desc?.w}x${r.desc?.h}`, 'g=' + (f.gate?.toFixed?.(3) ?? '-'), 'drop=' + (f.labelDrop ?? ''), 'gl=' + (f.gateLabel ? `${f.gateLabel.text}/${f.gateLabel.source}` : ''), 'lab=' + (r.desc?.label?.text ?? ''), '|', (r.decision?.reason ?? '').slice(0, 60), '|', (r.desc?.text ?? '').slice(0, 60));
  if (json) console.log(JSON.stringify(r.desc));
}
await app.close();
