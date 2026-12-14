// Interim review 7 (Fable): the documents a user installs and updates from must be true and
// agree with the extension's own pages.
//  - H5: a fixed manifest key, so the id and its storage do not depend on the folder; INSTALL.txt
//    and README give Finder update steps and no "load a new folder" path that loses settings.
//  - M8: pinning steps in README and INSTALL.txt are the welcome page's; Arc and Dia steps
//    that were never checked on the real browser say so; one Dia shortcut address everywhere.
//  - L3, L4, L5, L6, M9: small Settings and welcome-page details.
//  - L11: README order, Permissions wording, plain release notes, PRIVACY's 80 characters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PIN_ROUTES } from '../../src/ui/browser.ts';
import { newRule, RULE_TEXT_CHARS } from '../../src/shared/userRules.ts';

const root = new URL('../../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8');
const squash = (s: string) => s.replace(/<[^>]+>/g, '').replace(/\*\*/g, '').replace(/\s+/g, ' ');
const ascii = (s: string) => s.replace(/→/g, '>').replace(/…/g, '...').replace(/’/g, "'");
/** The INSTALL.txt template, as the user reads it. */
const install = () => {
  const src = read('scripts/package.mjs');
  const a = src.indexOf('const INSTALL = `');
  return src.slice(a, src.indexOf('`;', a));
};

const EXTENSION_ID = 'gofhddekmpdgflakndkbebffoohlkhph';

test('H5: the manifest has a fixed public key, and it gives the documented extension id', () => {
  const m = JSON.parse(read('src/manifest.json'));
  assert.equal(typeof m.key, 'string', 'manifest.key');
  const der = Buffer.from(m.key, 'base64');
  assert.ok(der.length > 250, 'an RSA 2048 SubjectPublicKeyInfo');
  // Chromium: the first 128 bits of SHA-256 of the key, each hex digit mapped to a–p.
  const id = [...createHash('sha256').update(der).digest('hex').slice(0, 32)].map((h) => String.fromCharCode(97 + parseInt(h, 16))).join('');
  assert.equal(id, EXTENSION_ID);
  assert.ok(read('README.md').includes(EXTENSION_ID));
  // Only the public half: nothing that looks like a private key anywhere in the sources.
  for (const p of ['src/manifest.json', 'scripts/package.mjs', 'scripts/build.mjs']) assert.doesNotMatch(read(p), /PRIVATE KEY/, p);
});

test('H5: INSTALL.txt and README give Finder update steps that keep settings, and no "new folder" path that loses them', () => {
  const txt = squash(install());
  assert.doesNotMatch(txt, /or into a new folder and load that one instead/);
  assert.doesNotMatch(txt, /unzip the new version over the same folder/i);
  for (const w of ['Double-click', 'in Finder', 'Open your Winnow folder', 'Select everything inside it (Command-A) and move it to the Bin', 'drag it into your Winnow folder', 'press the reload arrow on Winnow\'s card', 'Your settings, site rules and corrections are kept', "Winnow's identity is fixed, so its folder can be anywhere", 'Never press "Remove"']) assert.ok(txt.includes(w), w);
  const readme = squash(read('README.md'));
  assert.doesNotMatch(readme, /unzip it over the same folder/);
  assert.doesNotMatch(readme, /so don't delete or move it afterwards/);
  for (const w of ['### Updating', 'double-click it in Finder', 'Select everything inside it (⌘A) and move it to the Bin', 'drag it into your Winnow folder', "its folder can be anywhere", "Don't press Remove"]) assert.ok(readme.includes(w), w);
});

test('M8: README and INSTALL.txt pinning steps are the welcome page’s, for every browser', () => {
  const readme = squash(read('README.md'));
  const txt = squash(install());
  for (const [id, [name, steps]] of Object.entries(PIN_ROUTES)) {
    if (id === 'chromium') continue; // "Other Chromium browsers" lives on the welcome page only
    const first = steps.replace(/\s*\(Extensions → Manage Extensions… opens the extensions page\.\)/, '').replace(/\.$/, '');
    assert.ok(readme.includes(first), `README, ${name}: ${first}`);
    assert.ok(txt.includes(ascii(first)), `INSTALL.txt, ${name}: ${ascii(first)}`);
  }
  // Edge has its own line (the eye), never grouped with Chrome's pin.
  assert.doesNotMatch(txt, /Chrome, Brave, Edge(, Arc)?:? +the puzzle/);
  assert.doesNotMatch(readme, /Chrome, Brave, (Edge, )?Arc:/);
  assert.doesNotMatch(read('src/ui/onboarding.html'), /Chrome, Brave, Edge, Arc/);
  // Unchecked on the real browser: said, not guessed.
  assert.match(PIN_ROUTES.arc[1], /not yet checked in Arc/);
  // Checked by the owner in Dia 1.59 (round 8, N18): said as checked, with the version.
  assert.match(readme, /`dia:\/\/extensions` \(checked in Dia 1\.59\)/);
  assert.match(txt, /Dia dia:\/\/extensions \(checked in Dia 1\.59\)/);
});

test('M8 + N18: shortcut addresses: Settings’ "Change shortcut" opens chrome://extensions/shortcuts; README gives Dia its own address, checked in Dia 1.59, and Arc stays unchecked', () => {
  const readme = read('README.md');
  assert.match(readme, /`chrome:\/\/extensions\/shortcuts`/);
  // Dia has no user-agent token, so the button cannot open a Dia address; the README names it.
  const common = read('src/ui/common.ts');
  assert.match(common, /return 'chrome:\/\/extensions\/shortcuts';/);
  assert.match(squash(readme), /Dia: `dia:\/\/extensions\/shortcuts`, checked in Dia 1\.59/);
  assert.match(squash(readme), /In Arc this address has not been checked yet/);
  assert.doesNotMatch(readme, /not yet checked in Dia|has not been checked.*Dia/);
});

test('L11: README puts Install and Using it first, and the training figures last', () => {
  const r = read('README.md');
  const at = (h: string) => {
    const i = r.indexOf(`\n## ${h}\n`);
    assert.ok(i >= 0, h);
    return i;
  };
  assert.ok(at('Install') < at('Using it'));
  assert.ok(at('Using it') < at('What counts as an advert'));
  assert.ok(at('Using it') < at('The model'));
  assert.ok(at('Development') < at('How well it does'));
  assert.ok(at('How well it does') < at('Licence'));
  // Nothing about training rounds before Install.
  assert.doesNotMatch(r.slice(0, at('Install')), /Round \d|held-out|precision/i);
});

test('L11: README Permissions does not call the content script idle when Automatic is the default', () => {
  const r = squash(read('README.md'));
  assert.doesNotMatch(r, /stays idle until it is told to run/);
  assert.match(r, /In Automatic mode \(the default\) it checks each page as it loads/);
});

test('L11: CHANGELOG opens with plain release notes above the development log', () => {
  const c = read('CHANGELOG.md');
  const notes = c.indexOf('## Release notes');
  const log = c.indexOf('## Development log');
  assert.ok(notes > 0 && log > notes);
  const plain = c.slice(notes, log);
  assert.doesNotMatch(plain, /\b(round \d|reviewer|rule L\d|M\d+\b)/i);
  // 8.10, corrected in round 9 (seen in real Chrome): reloading a pre-key copy gives a second
  // card under the new id, fresh, while the old one stays listed but switched off.
  // Seen in a real Dia: a restart after the files are replaced drops the old copy altogether.
  assert.match(plain, /second\s+card\s+appears/);
  assert.match(plain, /load\s+the\s+folder\s+again\s+with\s+\*Load\s+unpacked\*;\s+your\s+earlier\s+settings\s+do\s+not\s+carry\s+over/);
  assert.match(plain, /starts\s+with\s+fresh\s+settings/);
  assert.match(plain, /Automatic\s+is\s+already\s+selected/);
  assert.match(plain, /remove\s+the\s+old\s+card/i);
  // Round 9: no promise the build does not keep on every load.
  assert.doesNotMatch(plain, /as it arrives, before it is drawn/);
});

test('L11: corrections keep the first 80 characters of text, as PRIVACY says', () => {
  assert.equal(RULE_TEXT_CHARS, 80);
  assert.match(read('docs/PRIVACY.md'), /the first 80 characters of its text/);
  const r = newRule('example.com', 'hide', { sig: 's', shape: 'div', path: 'div.x', text: 'x'.repeat(200) });
  assert.equal(r.text.length, 80);
});

test('L4: the two modes are in the same order everywhere: Manual, then Automatic', () => {
  for (const p of ['src/ui/onboarding.html', 'src/ui/options.html']) {
    const s = read(p);
    const m = s.indexOf('value="manual"');
    const a = s.indexOf('value="auto"');
    assert.ok(m > 0 && a > 0 && m < a, p);
  }
});

test('L5: the welcome page says Winnow is already running, ticks step 1 on Finish, and does not number Advanced', () => {
  const html = read('src/ui/onboarding.html');
  assert.match(html, /Winnow is already running in Automatic mode, on every page you open/);
  const ts = read('src/ui/onboarding.ts');
  const finish = ts.slice(ts.indexOf("$('#ob-done').addEventListener"));
  assert.match(finish, /\$\('#step-mode'\)\.classList\.add\('done'\)/);
  const css = read('src/ui/ui.css');
  assert.match(css, /#ob-advanced \{ counter-increment: none;/);
  assert.match(css, /#ob-advanced::before \{ content: none; \}/);
  assert.match(css, /\.pin-other \{ margin: 10px 0 12px; \}/);
  assert.match(css, /\.radio-card kbd \{ font-size: 12\.5px;/);
});

test('L3: model descriptions are not bold; mode-card descriptions sit at the top', () => {
  const css = read('src/ui/ui.css');
  assert.match(css, /\.choice small \{[^}]*font-weight: 400;/);
  assert.match(css, /\.radio-card \{ align-content: start; \}/);
});

test('L6: Settings → Advanced explains its terms and keeps the server-only fields with the server', () => {
  const html = read('src/ui/options.html');
  const adv = html.slice(html.indexOf('id="advanced"'), html.indexOf('id="about"'));
  assert.doesNotMatch(adv, /latency percentiles/);
  assert.doesNotMatch(adv, />Requests at once</);
  // One term, "page parts", everywhere the user reads (round 8, N18).
  assert.match(adv, /Winnow looks at a page in parts: a banner/);
  assert.doesNotMatch(adv, /region/i);
  const server = adv.slice(adv.indexOf('id="server-advanced"'));
  assert.match(server, /Model server only/);
  assert.ok(server.includes('id="batch"') && server.includes('id="timeout"'));
  assert.match(read('src/ui/options.ts'), /\$\('#server-advanced'\)\.hidden = kind === 'builtin'/);
});
