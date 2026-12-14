// Round 7 onboarding: this browser's pinning steps first; manual mode described the same way
// everywhere (welcome page, settings, popup, README, INSTALL.txt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { detectBrowser, PIN_ROUTES, pinPlan } from '../../src/ui/browser.ts';

const brands = (...b: string[]) => ({ userAgentData: { brands: [{ brand: 'Not.A/Brand' }, { brand: 'Chromium' }, ...b.map((brand) => ({ brand }))] } });

test('detectBrowser uses only documented signals', () => {
  assert.equal(detectBrowser(brands('Google Chrome')), 'chrome');
  assert.equal(detectBrowser(brands('Microsoft Edge')), 'edge');
  assert.equal(detectBrowser(brands('Brave')), 'brave');
  assert.equal(detectBrowser({ ...brands('Google Chrome'), brave: {} }), 'brave');
  assert.equal(detectBrowser(brands('Google Chrome'), true), 'arc');
  assert.equal(detectBrowser(brands()), 'chromium');
  assert.equal(detectBrowser({}), 'chromium');
});

test('Dia pinning steps are complete: menu bar, Pin Extensions, tick Winnow, Save', () => {
  const dia = PIN_ROUTES.dia[1];
  for (const w of ['macOS menu bar', 'Extensions → Pin Extensions…', 'tick Winnow', 'Save']) assert.ok(dia.includes(w), w);
  const html = fs.readFileSync('src/ui/onboarding.html', 'utf8');
  assert.ok(html.includes('tick Winnow, then <em>Save</em>'));
});

test('pinPlan: detected browser first, the rest behind the disclosure; Dia stays in view for Chrome on a Mac', () => {
  assert.deepEqual(pinPlan('edge', false).first, ['edge']);
  assert.ok(!pinPlan('edge', false).other.includes('edge'));
  assert.ok(pinPlan('edge', false).other.includes('dia'));
  assert.deepEqual(pinPlan('chrome', true).first, ['chrome', 'dia']);
  assert.deepEqual(pinPlan('chrome', false).first, ['chrome']);
  // Dia reaches the page as "chromium" on a Mac: its steps first, side by side with the generic ones.
  assert.deepEqual(pinPlan('chromium', true).first, ['dia', 'chromium']);
  assert.deepEqual(pinPlan('chromium', false).first, ['chromium']);
  assert.ok(!pinPlan('chromium', true).other.includes('dia'));
  assert.equal(pinPlan('brave', true).other.length, 5);
});

const norm = (s: string) =>
  s.replace(/<[^>]+>/g, '').replace(/\*\*/g, '').replace(/[“”"]/g, '').replace(/’/g, "'").replace(/\s+/g, ' ');
test('manual mode: both steps named in the same words in every place that explains it', () => {
  const phrase = "click Winnow's toolbar button, then Hide ads on this page (or press";
  for (const f of ['src/ui/onboarding.html', 'README.md', 'scripts/package.mjs']) assert.ok(norm(fs.readFileSync(f, 'utf8')).includes(phrase), f);
  assert.ok(norm(fs.readFileSync('src/ui/options.html', 'utf8')).includes("click Winnow's toolbar button, then Hide ads on this page (or press the shortcut)"));
  // The popup is already open, so it names the button only, by its exact label.
  const popup = fs.readFileSync('src/ui/popup.ts', 'utf8');
  assert.ok(popup.includes("el.run.textContent = 'Hide ads on this page'"));
  // Not "nothing runs": the user's own "Hide this" rules apply in Manual mode too (N4, N18).
  const install = norm(fs.readFileSync('scripts/package.mjs', 'utf8'));
  assert.ok(install.includes('Saved hides and automatic site rules still apply in Manual mode'));
  assert.doesNotMatch(install, /nothing runs until you ask/i);
  assert.ok(popup.includes('Manual mode: Winnow checks a page only when you press Hide ads on this page (or the shortcut).'));
  assert.ok(!/press the toolbar button/.test(fs.readFileSync('src/ui/onboarding.html', 'utf8')));
});

test('Settings > About links back to the welcome page (round 7 tester item); the popup does not', () => {
  const html = fs.readFileSync('src/ui/options.html', 'utf8');
  const about = html.slice(html.indexOf('id="about"'));
  assert.match(about, /<a href="onboarding\.html" id="about-welcome">How to pin and use Winnow<\/a>/);
  assert.ok(!fs.readFileSync('src/ui/popup.html', 'utf8').includes('onboarding.html'));
});
