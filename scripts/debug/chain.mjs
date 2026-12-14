#!/usr/bin/env node
// Development aid: open a saved page (scripts stripped) headless and print the ancestor chain
// (tag, classes, size, links, children) of the first N elements matching a selector.
//   node scripts/debug/chain.mjs <saved.html> <url> <selector> [n]
import fs from 'node:fs';
import { chromium } from 'playwright';
const [file, url, sel, n = '2'] = process.argv.slice(2);
const body = fs.readFileSync(file, 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
const b = await chromium.launch({ headless: true });
const p = await b.newPage({ viewport: { width: 1360, height: 900 } });
await p.route((u) => u.href === url, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body }));
await p.goto(url, { waitUntil: 'load', timeout: 60000 }).catch(() => {});
await p.waitForTimeout(1500);
const out = await p.evaluate(([sel, n]) => [...document.querySelectorAll(sel)].slice(0, n).map((el) => {
  const rows = [];
  for (let a = el, i = 0; a && a !== document.body && i < 14; a = a.parentElement, i++) {
    const r = a.getBoundingClientRect();
    rows.push(`${a.tagName.toLowerCase()}${a.id ? '#' + a.id : ''}.${[...a.classList].slice(0, 3).join('.')} [${Math.round(r.width)}x${Math.round(r.height)}] kids=${a.childElementCount} links=${a.querySelectorAll('a[href]').length} text=${(a.innerText || '').length} ${[...a.attributes].filter((x) => /^(data-test|data-testid|data-name-id|role|aria-label)/.test(x.name)).map((x) => `${x.name}=${x.value.slice(0, 30)}`).join(' ')}`);
  }
  return rows.join('\n');
}), [sel, Number(n)]);
console.log(out.join('\n----\n'));
await b.close();
