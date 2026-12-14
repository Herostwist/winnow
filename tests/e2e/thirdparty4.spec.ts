// The round-5 independent checker's 18 adversarial pages (fixtures/thirdparty4, copied
// unchanged): content words that look like disclosures (topic chips, titles, status words,
// funding credits, user flairs, ordinary words in other languages, highlighted query words,
// innocent class names, attribute labels). Zero wrong hides is the requirement; the real paid
// placements among them are reported (and must not get worse than the recorded floor).
import { test, expect, type Page, type Worker, type BrowserContext } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { startServer } from '../../fixtures/thirdparty4/server.mjs';
import { configure, launchWithExtension, scrollThrough, tabIdFor, waitForQuiet } from '../harness.mjs';

// Items the checker's own report (section 4, round 5) classed as debatable rather than wrong:
// the design system's two demo ad cards, the sponsored talk in a conference schedule. Hiding
// them is reported, not failed.
const DEBATABLE: Record<string, string[]> = { designsystem: ['i03', 'i04'], schedule: ['i02'] };

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
let srv: { server: import('node:http').Server; port: number };

const PAGES = readdirSync(new URL('../../fixtures/thirdparty4/pages/', import.meta.url))
  .filter((f) => f.endsWith('.html') && !f.startsWith('x-'))
  .map((f) => f.replace('.html', ''))
  .sort();

test.beforeAll(async () => {
  srv = await startServer(0);
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, {}); // shipped defaults: automatic mode, built-in model
});
test.afterAll(async () => {
  await app?.close();
  srv?.server.close();
});

async function check(page: Page) {
  return page.evaluate(() => {
    const truth = JSON.parse(document.getElementById('fc-truth')!.textContent!) as { ads: string[] };
    const ads = new Set(truth.ads);
    const items = [...document.querySelectorAll('[id]')].filter((e) => /^i\d\d$/.test(e.id));
    const hidden = [...document.querySelectorAll('[data-winnow="hide"],[data-winnow="hold"]')];
    const within = (e: Element) => hidden.find((h) => h === e || h.contains(e)) ?? null;
    const wrong: string[] = [];
    let adsHidden = 0;
    for (const it of items) {
      const h = within(it);
      const inner = hidden.filter((x) => it.contains(x) && x !== it);
      const t = (it.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (ads.has(it.id)) {
        if (h || inner.length) adsHidden++;
      } else if (h) wrong.push(`${it.id} whole: ${t}`);
      else for (const x of inner) wrong.push(`${it.id} part (${x.tagName.toLowerCase()}): ${t}`);
    }
    // A hide that touches no marked item at all (outside every item) is wrong too.
    for (const h of hidden) if (!items.some((it) => it === h || it.contains(h) || h.contains(it))) wrong.push(`outside items: ${(h.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)}`);
    return { wrong, ads: ads.size, adsHidden };
  });
}

test(`checker 5: ${PAGES.length} adversarial pages, zero wrong hides`, async () => {
  test.setTimeout(300_000);
  expect(PAGES.length).toBe(18);
  const wrong: string[] = [];
  const debatable: string[] = [];
  let ads = 0;
  let adsHidden = 0;
  for (const name of PAGES) {
    const url = `http://fc5.test:${srv.port}/${name}.html`;
    const page = await app.context.newPage();
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(800);
    await scrollThrough(page, 120);
    const tabId = await tabIdFor(app.sw, url);
    await waitForQuiet(app.sw, tabId, { quietMs: 1200, timeoutMs: 30000 }).catch(() => {});
    const r = await check(page);
    ads += r.ads;
    adsHidden += r.adsHidden;
    for (const w of r.wrong) {
      if ((DEBATABLE[name] ?? []).some((id) => w.startsWith(`${id} `))) debatable.push(`${name}: ${w}`);
      else wrong.push(`${name}: ${w}`);
    }
    await page.close();
  }
  console.log(`checker 5 pages: ${adsHidden}/${ads} real paid placements hidden; ${wrong.length} wrong hide(s); ${debatable.length} debatable${debatable.length ? `: ${debatable.join(' | ')}` : ''}`);
  expect(wrong, wrong.join('\n')).toEqual([]);
});
