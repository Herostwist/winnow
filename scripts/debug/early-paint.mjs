// Round 9 (fable-interim7c, decision C): does the early pass hide labelled adverts before the
// browser paints them, and what does it cost? Per load, per page:
//   - painted: which advert parts the browser reports as painted (Element Timing on each
//     advert's label and picture; a hide before the first paint leaves no entry). This is the
//     only honest measure: a hide stamped before `first-paint` can still be painted.
//   - cls: layout shift; script: main-thread script time (DevTools counters) 1.5 s after load;
//     longtasks: count / total / longest.
// Pages (fixtures/interim7c/pages): the reviewer's early page in one piece and in three parts
// 1.5 s apart, a page with no adverts (300 paragraphs) and a 3,000-paragraph page with 60
// labelled units. Automatic mode, built-in model, headless, a fresh profile.
//
//   node scripts/debug/early-paint.mjs --dist .build-r9a --loads 6
//
// Run it at normal priority on an idle machine for timings that mean anything; under
// `taskpolicy -b` the numbers only compare builds run the same way.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { configure, launchWithExtension, tabIdFor } from '../../tests/harness.mjs';
import { serve } from '../../fixtures/interim7c/server.mjs';

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const dist = path.resolve(arg('dist', 'dist'));
const loads = Number(arg('loads', 4));
const only = arg('pages', 'early,slow,noads,long3000').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = { schema: 2, mode: 'auto', alwaysRun: [], neverRun: [], highlightOnly: false, debug: process.env.EARLY_DEBUG === '1', threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } };

const sv = await serve();
const app = await launchWithExtension({ headless: true, dist });
try {
  await configure(app.sw, BASE, '');
  await app.context.addInitScript(await readFile(new URL('./early-obs.js', import.meta.url), 'utf8'));
  const P = `http://quaygazette.test:${sv.port}`;
  const pages = {
    early: `${P}/early.html`,
    slow: `${P}/slow/early.html?stall=1500`,
    noads: `http://longread.test:${sv.port}/long.html?n=300&ads=0`,
    long3000: `http://longread.test:${sv.port}/long.html?n=3000&ads=60`,
  };
  console.log(`build ${path.basename(dist)}, ${loads} loads per page`);
  for (const name of only) {
    const url = pages[name];
    for (let i = 0; i < loads; i++) {
      const page = await app.context.newPage();
      const cdp = await app.context.newCDPSession(page);
      await cdp.send('Performance.enable');
      await page.goto(url, { waitUntil: 'load' });
      const tabId = await tabIdFor(app.sw, url.split('?')[0]);
      for (let k = 0; k < 60; k++) {
        await sleep(200);
        const s = await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }).catch(() => null), tabId);
        if (s && s.phase === 'done') break;
      }
      await sleep(1500);
      const { metrics } = await cdp.send('Performance.getMetrics');
      const script = Math.round((metrics.find((m) => m.name === 'ScriptDuration')?.value ?? 0) * 1000);
      const w = await page.evaluate(() => {
        const o = window.__ep;
        const painted = Object.keys(o.el).filter((k) => /^ad/.test(k)).sort().map((k) => `${k}@${o.el[k]}`);
        return { tr: o.tr.slice(0, 8).join(' '), early: document.documentElement.getAttribute('data-winnow-early'), painted, fp: o.fp, cls: +o.ls.reduce((a, b) => a + b, 0).toFixed(3), lt: o.lt, hidden: document.querySelectorAll('[data-winnow=hide],[data-winnow=hold]').length };
      });
      const lt = w.lt.length ? `${w.lt.length}/${w.lt.reduce((a, b) => a + b, 0)}ms/max ${Math.max(...w.lt)}ms` : 'none';
      console.log(`${name} #${i + 1}: painted=[${w.painted.join(',') || 'none'}] fp=${w.fp}ms cls=${w.cls} script=${script}ms longtasks=${lt} hidden=${w.hidden}${w.early ? ` early=${w.early} tr=${w.tr}` : ''}`);
      await page.close();
    }
  }
} finally {
  await app.close();
  sv.close();
}
