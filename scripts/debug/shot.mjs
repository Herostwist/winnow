// Headless page screenshot without the extension.  node scripts/debug/shot.mjs <url> <out.png> [selector]
import { chromium } from '@playwright/test';
const [u, out, sel] = process.argv.slice(2);
const b = await chromium.launch({ headless: true }); const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
await p.goto(u, { waitUntil: 'load', timeout: 45000 }); await p.waitForTimeout(1500);
if (sel) { const e = p.locator(sel).first(); await e.scrollIntoViewIfNeeded(); console.log((await e.evaluate((x) => x.parentElement.parentElement.parentElement.outerHTML)).replace(/\s+/g, ' ').slice(0, 2500)); await p.screenshot({ path: out }); } else await p.screenshot({ path: out, fullPage: true });
await b.close();
