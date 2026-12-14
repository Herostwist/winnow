// Headless screenshots of local html contact sheets: node scripts/debug/sheets.mjs a.html ...
import { chromium } from 'playwright';
import path from 'node:path';
const b = await chromium.launch();
for (const f of process.argv.slice(2)) {
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
  await p.goto('file://' + path.resolve(f), { waitUntil: 'load' });
  await p.screenshot({ path: f.replace(/html$/, 'png'), fullPage: true });
  await p.close();
}
await b.close();
