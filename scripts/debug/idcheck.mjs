// Round 8 (tester finding, Chrome 154): which extension id and which saved settings does an
// unpacked Winnow get when a build without a manifest key is replaced in place by a keyed one and
// reloaded, and when keyed builds are loaded from other folders? Headless Playwright Chromium,
// throwaway profiles under the system temp folder.
//
//   node scripts/debug/idcheck.mjs <keyless build> <keyed build>
//
// Loading is by --load-extension (what Playwright can do). That is close to, but not the same
// as, "Load unpacked" on chrome://extensions: a command-line extension is registered again at
// every launch. The reload step uses chrome.developerPrivate.reload from chrome://extensions,
// which is what the card's reload arrow calls; chrome.runtime.reload is the fallback.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [KEYLESS, KEYED] = process.argv.slice(2).map((p) => path.resolve(p));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'winnow-id-'));
const copy = (src, dst) => { fs.rmSync(dst, { recursive: true, force: true }); fs.cpSync(src, dst, { recursive: true }); };
const A = path.join(tmp, 'A'), B = path.join(tmp, 'B'), C = path.join(tmp, 'C');
const P = path.join(tmp, 'profile-1'), Q = path.join(tmp, 'profile-2');

async function launch(profile, dirs) {
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${dirs.join(',')}`, `--load-extension=${dirs.join(',')}`, '--no-first-run', '--log-level=3'],
  });
  await new Promise((r) => setTimeout(r, 2500));
  return ctx;
}
async function cards(ctx) {
  const pg = await ctx.newPage();
  await pg.goto('chrome://extensions');
  const list = await pg.evaluate(() => new Promise((res) => chrome.developerPrivate.getExtensionsInfo({ includeDisabled: true }, res)).then((xs) => xs.map((x) => ({ name: x.name, id: x.id, path: x.prettifiedPath ?? x.path ?? null, state: x.state, version: x.version, disableReasons: x.disableReasons, errors: (x.manifestErrors || []).map((e) => e.message).concat((x.runtimeErrors || []).map((e) => e.message)).slice(0, 3) })))).catch((e) => `no developerPrivate: ${e.message}`);
  await pg.close();
  return list;
}
const welcome = (ctx) => ctx.pages().filter((p) => p.url().includes('onboarding.html')).length;
async function swFor(ctx, id) {
  for (let i = 0; i < 40; i++) {
    const sw = ctx.serviceWorkers().find((w) => w.url().startsWith(`chrome-extension://${id}/`));
    if (sw) return sw;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}
const rows = [];
const note = (step, o) => { rows.push({ step, ...o }); console.log(step, JSON.stringify(o)); };

try {
  // 1. Key-less build in folder A; a value saved under its id.
  copy(KEYLESS, A);
  let ctx = await launch(P, [A]);
  let c = await cards(ctx);
  const oldId = c[0]?.id;
  let sw = await swFor(ctx, oldId);
  await sw.evaluate(() => chrome.storage.local.set({ __idcheck: 'saved under the old id' }));
  note('1 key-less build loaded from A', { cards: c, welcome: welcome(ctx) });
  for (const p of ctx.pages()) if (p.url().includes('onboarding.html')) await p.close();

  // 2. Files in A replaced by the keyed build, then the card's reload.
  copy(KEYED, A);
  const pg = await ctx.newPage();
  await pg.goto('chrome://extensions');
  const how = await pg.evaluate((id) => new Promise((res) => chrome.developerPrivate.reload(id, { failQuietly: true }, () => res('developerPrivate.reload'))), oldId).catch(async () => {
    await sw.evaluate(() => chrome.runtime.reload()).catch(() => {});
    return 'runtime.reload';
  });
  await pg.close();
  await new Promise((r) => setTimeout(r, 3000));
  note('2a three seconds after the reload', { cards: await cards(ctx) });
  await new Promise((r) => setTimeout(r, 12000));
  c = await cards(ctx);
  const nowId = c[0]?.id;
  sw = await swFor(ctx, nowId);
  const kept = sw ? await sw.evaluate(() => chrome.storage.local.get('__idcheck').then((o) => `${o.__idcheck ?? null}; running manifest has key: ${!!chrome.runtime.getManifest().key}`)) : 'no worker';
  const keyNow = JSON.parse(fs.readFileSync(path.join(A, 'manifest.json'), 'utf8')).key ? 'keyed' : 'key-less';
  note('2 A replaced by the keyed build, reloaded in place', { how, manifestInA: keyNow, cards: c, savedValue: kept, welcome: welcome(ctx) });
  await ctx.close();

  // 3. Same profile, launched again with A (now keyed): what a browser restart does.
  ctx = await launch(P, [A]);
  c = await cards(ctx);
  sw = await swFor(ctx, c[0]?.id);
  note('3 same profile restarted, A keyed', { cards: c, savedValue: sw ? await sw.evaluate(() => chrome.storage.local.get('__idcheck').then((o) => o.__idcheck ?? null)) : null, welcome: welcome(ctx) });
  await ctx.close();

  // 4. Same profile: keyed copies in A and B at once (one card or two?).
  copy(KEYED, B);
  ctx = await launch(P, [A, B]);
  note('4 same profile, keyed builds in A and B', { cards: await cards(ctx), welcome: welcome(ctx) });
  await ctx.close();

  // 5. New profile: an old key-less install (C) and a keyed build (B) side by side.
  copy(KEYLESS, C);
  ctx = await launch(Q, [C, B]);
  note('5 new profile, key-less C and keyed B together', { cards: await cards(ctx), welcome: welcome(ctx) });
  await ctx.close();
} finally {
  fs.writeFileSync(path.join(tmp, 'result.json'), JSON.stringify(rows, null, 1));
  console.log('result:', path.join(tmp, 'result.json'));
}
