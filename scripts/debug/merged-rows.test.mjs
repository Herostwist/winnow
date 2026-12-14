// One headless worker, loopback fixtures, scratch copy of the actual runner.
// Neither corpus-results nor the scheduling flags in the checkout are touched.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reportPage } from './merged-report.mjs';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = path.resolve(process.env.WINNOW_DIST || path.join(root, '.build-r11c'));
const card = (i) => `<div class="card"><a href="http://brand${i}.test/deal?omit=private" target="_blank">
<img width="300" height="120" src="/img" alt="Product ${i}"><div class="by"><span>Seller ${i}</span>
<span> | </span><span>Sponsored</span></div><div>Summer offer number ${i}</div></a></div>`;
function fixture(mode) {
  return `<!doctype html><html lang="en"><title>Quay Courier</title>
<style>body{width:760px;font:16px Georgia}.card{width:640px;margin:12px;border:1px solid #ccc}.by{font-size:12px}</style>
<h1>Harbour news</h1><p>Roadworks will continue through Tuesday.</p>
<div id="feed">${[1,2,3,4].map(card).join('')}</div><p>Ferry services resume on Monday.</p>
<script>
const feed = document.querySelector('#feed');
if ('${mode}' === 'mixed') {
  const observer = new MutationObserver(() => {
    if (!feed.matches('[data-winnow-cand="merged-list"][data-winnow]')) return;
    observer.disconnect();
    setTimeout(() => {
      feed.children[2].innerHTML = '<h3>New ferry service</h3><a href="/rescue?omit=secret">Rescue story</a><button aria-label="Save article"></button>';
    }, 100);
  });
  observer.observe(feed, { attributes:true });
}
</script></html>`;
}

test('old data remains explicitly unverified', () => {
  const [r] = reportPage({ idx: 8, url: 'http://paper.test', hides: [{ i: 2, rule: 'merged', crop: '8-2.jpg' }] });
  assert.equal(r.crop, '8-2.jpg');
  assert.deepEqual(r.gaps, ['legacy, no history']);
});

test('isolated corpus, clean paid list and mixed list released before dump', async (t) => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'merged-test-'));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const server = http.createServer((req, res) => {
    if (req.url === '/img') {
      res.writeHead(200, { 'content-type': 'image/svg+xml' });
      res.end('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="120"><rect width="100%" height="100%" fill="#abc"/></svg>');
    } else {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(fixture(req.url.slice(1)));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = 'http://courier.quay.test:' + server.address().port;
  await mkdir(path.join(tmp, 'scripts'));
  await mkdir(path.join(tmp, 'logs'));
  await symlink(path.join(root, 'scripts/debug'), path.join(tmp, 'scripts/debug'));
  await symlink(path.join(root, 'tests'), path.join(tmp, 'tests'));
  await writeFile(path.join(tmp, 'list.txt'), url + '/clean\n' + url + '/mixed\n');
  await writeFile(path.join(tmp, 'scripts/corpus.mjs'), await readFile(path.join(root, 'scripts/corpus.mjs')));
  const { stdout } = await exec(process.execPath, ['scripts/corpus.mjs', 'list.txt', '--out', 'local',
    '--dist', dist, '--plain', '--no-consent', '--conc', '1', '--steps', '0', '--crops', 'hides'], {
    cwd: tmp, env: { ...process.env, TMPDIR: tmp, WINNOW_DIST: dist }, timeout: 90000,
  });
  t.diagnostic(stdout);
  const dir = path.join(tmp, 'corpus-results/local');
  const file = path.join(dir, 'pages.jsonl');
  const [clean, mixed] = (await readFile(file, 'utf8')).trim().split('\n').map(JSON.parse);
  for (const p of [clean, mixed]) {
    assert.equal(p.skipped, null);
    assert.equal(p.mergedAudit.error, undefined);
    assert.equal(p.mergedAudit.rows.length, 1, JSON.stringify(p.mergedAudit));
    const [r] = reportPage(p);
    assert.equal(r.applications, 1);
    assert.equal(r.events[0].links.length, 4);
    assert.equal(r.events[0].links[0].host, 'brand1.test');
    assert.match(r.events[0].text, /Summer offer number 4/);
    assert.doesNotMatch(JSON.stringify(r), /omit=|secret|private/);
    assert.equal(r.cropStatus, 'saved', JSON.stringify(r));
    assert.equal((await readFile(path.join(dir, 'crops', r.crop))).readUInt16BE(), 0xffd8);
  }
  const [a] = reportPage(clean);
  assert.deepEqual(a.flags, []);
  assert.deepEqual(a.gaps, []);
  assert.equal(a.active, true);
  const h = clean.hides.find((h) => h.rule === 'merged');
  assert.equal(a.finalIndex, h.i);
  assert.equal(a.crop, h.crop);
  assert.equal(h.links.offsite, 4);
  assert.match(h.text, /Summer offer/);
  const [b] = reportPage(mixed);
  assert.equal(b.finalIndex, null);
  assert.equal(b.active, false);
  assert.equal(b.visibleAtEnd, true);
  assert.ok(b.events.some((e) => e.phase === 'change' && e.text.includes('Rescue story')));
  assert.ok(b.events.some((e) => e.phase === 'release'));
  assert.ok(b.flags.includes('same-site link'));
  assert.ok(b.flags.includes('control or embed'));
  assert.ok(b.crop.includes('-ever-'));
  const cli = await exec(process.execPath, [path.join(root, 'scripts/debug/merged-report.mjs'), file]);
  assert.deepEqual(cli.stdout.trim().split('\n').map(JSON.parse), [a, b]);
  assert.equal(JSON.parse(cli.stderr).observedOnly, 1);
});

test('same-task release, re-hide, no crop budget and detached rows stay reviewable', async (t) => {
  const { chromium } = await import('@playwright/test');
  const { observeMergedRows, finishMerged, cropMerged } = await import('./merged-rows.mjs');
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addInitScript(observeMergedRows);
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body:
    '<main><div id="a"><a href="https://news.paper.test/item">Town news</a></div><div id="b">A removed row</div></main>' }));
  await page.goto('http://www.paper.test/');
  await page.evaluate(() => {
    const a = document.getElementById('a'), b = document.getElementById('b');
    for (let i = 0; i < 60; i++) document.body.setAttribute('data-winnow', 'hide');
    for (const el of [a, b]) {
      el.setAttribute('data-winnow-cand', 'merged-list');
      el.setAttribute('data-winnow', 'hold');
    }
    a.removeAttribute('data-winnow');
    a.removeAttribute('data-winnow-cand');
    b.remove();
  });
  await page.evaluate(() => {
    const a = document.getElementById('a');
    a.setAttribute('data-winnow-cand', 'merged-list');
    a.setAttribute('data-winnow', 'hide');
    a.setAttribute('data-winnow-dump', '0');
  });
  await page.evaluate(() => {
    const a = document.getElementById('a');
    a.removeAttribute('data-winnow');
    a.setAttribute('data-winnow', 'hide');
  });
  const rec = { idx: 0, url: page.url(), hides: [{ i: 0, rule: 'merged' }] };
  await finishMerged(page, rec);
  await cropMerged(page, rec, '', 0);
  const [a, b] = reportPage(rec);
  assert.equal(a.applications, 2);
  assert.ok(a.flags.includes('same-site link'));
  assert.deepEqual(a.events.map((e) => e.phase), ['transient', 'apply']);
  assert.ok(a.gaps.includes('same-batch release'));
  assert.equal(a.cropStatus, 'budget');
  assert.equal(b.cropStatus, 'detached');
  assert.equal(b.events[0].text, 'A removed row');
});
