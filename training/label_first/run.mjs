// From the repository root, use sh scripts/debug/browser-turn.sh node training/label_first/run.mjs fixtures
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';
import { siteKey } from '../../src/shared/patterns.ts';
import { trainingPage } from './allowed.mjs';
import { fixtures } from './fixtures.mjs';
import { score } from './score.mjs';
import { annotate } from './review.mjs';

const [mode, source, index, ...extra] = process.argv.slice(2);
const live = mode === 'capture' ? trainingPage(source, index) : null;
if (extra.length || (!live && (mode !== 'fixtures' || source))) throw Error('Use fixtures or capture <pool|shop|tune> <index>');
if (process.env.NORMAL || ![process.ppid, process.pid].includes(Number(readFileSync('logs/browser-turn/pid', 'utf8')))) {
  throw Error('Run via sh scripts/debug/browser-turn.sh at background priority');
}

const { outputFiles } = await build({ entryPoints: ['training/label_first/extract.mjs'], bundle: true,
  write: false, platform: 'browser', format: 'iife', globalName: 'experiment' });
const scan = (page, truth = []) => page.evaluate(`(async () => {
  ${outputFiles[0].text}
  return experiment.scan(${JSON.stringify(truth)});
})()`);
const dir = 'logs/label-first/' + (live ? source + '-' + index : 'fixtures') + '-' + Date.now();
mkdirSync(dir, { recursive: true });
console.log(dir);
const save = (name, data) => writeFileSync(dir + '/' + name, JSON.stringify(data, null, 2) + '\n');

async function synthetic(page) {
  const cases = [];
  await page.route('**/*', route => route.abort());
  for (const fixture of fixtures) {
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: fixture.html }), { times: 1 });
    await page.goto('https://daily.example/' + fixture.name);
    const data = await scan(page, fixture.expected);
    save(fixture.name + '.json', data);
    if (fixture.name === 'two-paid-items') await annotate(page, dir, { site: 'daily.example' }, data);
    cases.push({ name: fixture.name, ...data });
  }
  const summary = score(cases);
  save('summary.json', summary);
  console.table(summary.results);
  console.log(summary.counts);
}

async function capture(page) {
  // One exact list URL. Serve a static snapshot, fetching only same-site
  // styles/images/fonts. Never continue a redirect, follow a link, run
  // scripts, load another document or send a form. Keep third-party embeds inert.
  const failures = [];
  let loaded = false;
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const main = !loaded && req.isNavigationRequest() && req.frame() === page.mainFrame() && url.href === live.url;
    if (req.method() !== 'GET' || url.protocol !== 'https:' || url.username || url.password || url.port ||
        siteKey(url.hostname) !== live.site || !(main || ['stylesheet', 'image', 'font'].includes(req.resourceType()))) {
      return route.abort();
    }
    if (main) loaded = true;
    try {
      const response = await route.fetch({ timeout: main ? 10000 : 4000, maxRedirects: 0 });
      if (!response.ok() || (main && !/text\/html/i.test(response.headers()['content-type'] ?? ''))) {
        failures.push({ type: req.resourceType(), status: response.status() });
        return route.abort();
      }
      if (main) {
        await route.fulfill({ body: await response.body(), headers: {
          'content-type': response.headers()['content-type'],
          'content-security-policy': "default-src 'none'; style-src https: 'unsafe-inline'; img-src https: data:; font-src https:; form-action 'none'; base-uri 'self'",
        } });
      } else await route.fulfill({ response });
    } catch (error) {
      failures.push({ type: req.resourceType(), error: error.message.split('\n')[0] });
      if (!page.isClosed()) await route.abort();
    }
  });
  try {
    await page.goto(live.url, { timeout: 16000, waitUntil: 'load' });
    if (page.url() !== live.url) throw Error('Unexpected navigation');
    const title = await page.title();
    if (/captcha|access denied|just a moment|robot check|are you a robot|request blocked/i.test(title)) throw Error('Challenge page');
    const data = await scan(page);
    save('page.json', { ...live, title, ...data });
    await annotate(page, dir, live, data);
    console.log({ site: live.site, labels: data.labels.length, total: data.totalLabels,
      tied: data.labels.filter(l => data.current.some(c => c.label === l.id)).length,
      proposed: data.labels.filter(l => l.ranked.length).length, failures: failures.length });
  } finally {
    save('failed-requests.json', failures);
  }
}

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 920 },
    serviceWorkers: 'block', acceptDownloads: false });
  page.setDefaultTimeout(8000);
  if (live) await capture(page);
  else await synthetic(page);
} catch (error) {
  save('error.json', { message: error.message });
  throw error;
} finally {
  await browser.close();
}
