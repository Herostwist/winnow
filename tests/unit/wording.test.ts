// User-facing claims must not overstate (tester, Chrome, round 7): what Winnow remembers,
// where page descriptions go, and where the popup's actions are. Reads every string source
// the user sees: popup, Settings, welcome page, README, PRIVACY and the INSTALL.txt template.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8');
const SOURCES = ['src/ui/popup.html', 'src/ui/popup.ts', 'src/ui/options.html', 'src/ui/options.ts', 'src/ui/onboarding.html', 'src/ui/onboarding.ts', 'src/ui/browser.ts', 'README.md', 'docs/PRIVACY.md', 'scripts/package.mjs'];
/** Text a user can see: comments removed (a code comment may quote the old wording). */
const visible = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/<!--[\s\S]*?-->/g, '');
const all = SOURCES.map((p) => [p, visible(read(p))] as const);

test('memory claims are about decisions on individual items, not everything Winnow keeps', () => {
  for (const [p, s] of all) {
    assert.doesNotMatch(s, /only thing Winnow remembers/i, p);
    assert.doesNotMatch(s, /Only your own corrections are remembered/i, p);
  }
  const opts = read('src/ui/options.html');
  assert.match(opts, /only decisions about individual items that Winnow keeps/);
  assert.match(opts, /Of decisions about individual items, only your own corrections are kept/);
});

test('"runs on your computer" is said of the built-in model only; a server gets descriptions at its address', () => {
  for (const [p, s] of all) {
    assert.doesNotMatch(s, /Runs entirely on your computer/, p);
    assert.doesNotMatch(s, /Nothing leaves your computer/i, p);
    assert.doesNotMatch(s, /goes to that server on your computer/i, p);
  }
  const ts = read('src/ui/options.ts');
  assert.match(ts, /The built-in model runs entirely on your computer\./);
  assert.match(ts, /Page descriptions go to the model server at \$\{settings\.backend\.server\.baseUrl\}/);
});

test('actions inside the popup are named as the popup, not "the toolbar"', () => {
  const POPUP_ACTIONS = /(Show hidden items|Hide something Winnow missed|Not an ad|Pause on this site)[^.\n]{0,40}\bin the toolbar\b|\bToolbar →/;
  for (const [p, s] of all) assert.doesNotMatch(s, POPUP_ACTIONS, p);
});

test('the README badge legend matches the badge (no "0" is ever shown)', () => {
  assert.doesNotMatch(read('README.md'), /`0` means nothing was found/);
});
