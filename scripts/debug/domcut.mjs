// Print the boxes around matching elements: node scripts/debug/domcut.mjs <url> <selector> [depth]
import { chromium } from 'playwright';
const [url, sel, depth = '7'] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1360, height: 900 } });
try {
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await p.waitForTimeout(4000);
  for (let i = 0; i < 12; i++) { await p.mouse.wheel(0, 500); await p.waitForTimeout(350); }
  console.log(await p.evaluate(([s, k]) => {
    const d = (x, n) => {
      if (n > k || /^(script|style|svg)$/i.test(x.tagName)) return '';
      const r = x.getBoundingClientRect();
      const own = [...x.childNodes].filter((c) => c.nodeType === 3).map((c) => c.data.trim()).join(' ').trim();
      let o = `${' '.repeat(n)}${x.tagName.toLowerCase()}#${x.id} .${(x.getAttribute('class') || '').slice(0, 70)} ${r.width | 0}x${r.height | 0} ${x.title || ''} ${x.href ? '@' + String(x.href).slice(0, 50) : ''} "${own.slice(0, 50)}"\n`;
      for (const c of [...x.children, ...(x.shadowRoot?.children ?? [])].slice(0, 10)) o += d(c, n + 1);
      return o;
    };
    return [...document.querySelectorAll(s)].slice(0, 3).map((e) => d(e, 0)).join('\n').slice(0, 5000) || 'none';
  }, [sel, Number(depth)]));
} catch (e) { console.log(e.message.slice(0, 200)); }
await b.close();
