// Zip dist/ into release/winnow-<version>.zip (no native zip dependency), and write
// release/INSTALL.txt next to it.
//
// The archive is byte-reproducible: entries are sorted by path, every entry has the same fixed
// timestamp and attributes, and the build itself embeds a content hash rather than the time
// (scripts/build.mjs). Two runs on the same sources give the same sha256.
//
//   WINNOW_DIST=<dir>     package this build instead of dist/
//   WINNOW_RELEASE=<dir>  write the zip and INSTALL.txt here instead of release/
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = process.env.WINNOW_DIST ? path.resolve(process.env.WINNOW_DIST) : path.join(root, 'dist');
const releaseDir = process.env.WINNOW_RELEASE ? path.resolve(process.env.WINNOW_RELEASE) : path.join(root, 'release');
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const zipName = `winnow-${pkg.version}.zip`;

async function walk(dir, base = dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.name.startsWith('.')) continue;
    if (e.isSymbolicLink()) throw new Error('Unexpected symlink in extension: ' + e.name);
    if (e.isDirectory()) out.push(...(await walk(p, base)));
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

// Written for someone on a Mac using Finder, not a developer (reviewer, interim 7, H5). The pinning
// steps are the welcome page's (src/ui/browser.ts PIN_ROUTES); tests/unit/release-docs.test.ts
// checks that they agree. The manifest carries a fixed public key, so Winnow's identity, and with
// it the settings it keeps, does not depend on which folder it is loaded from.
const INSTALL = `Winnow ${pkg.version} - install from the zip in this folder
${'='.repeat(56 + pkg.version.length)}

Winnow is a browser extension for Chromium browsers (Chrome, Brave, Edge, Arc, Dia and
others, version 120 or newer). It is installed "unpacked", from a folder on your computer.
You don't need Node or any other tools.

INSTALL

1. Double-click ${zipName} in Finder. It makes a folder called
   winnow-${pkg.version} next to the zip. Move that folder somewhere permanent, for example
   your Documents folder, and rename it "Winnow" if you like. The browser loads Winnow
   from this folder every time it starts, so keep it there.

2. Open your browser's extensions page by typing its address into the address bar:

     Chrome   chrome://extensions
     Brave    brave://extensions
     Edge     edge://extensions
     Arc      chrome://extensions    (not yet checked in Arc)
     Dia      dia://extensions       (checked in Dia 1.59)

   If the address doesn't open, use the browser's menu instead: Extensions > Manage
   Extensions (in Dia: the macOS menu bar's Extensions > Manage Extensions...).

3. Turn on "Developer mode" (a switch at the top right; in Edge it is in the left sidebar).

4. Click "Load unpacked" and choose your Winnow folder: the one that has manifest.json
   directly inside it.

A welcome page opens. Pin Winnow to the toolbar to see its badge:

     Chrome, Brave   the puzzle-piece (Extensions) button > the pin next to Winnow
     Edge            the puzzle-piece (Extensions) button > the eye (Show in toolbar)
                     next to Winnow
     Dia             in the macOS menu bar, Extensions > Pin Extensions..., tick Winnow,
                     then Save
     Arc             not yet checked in Arc: look for an Extensions (puzzle-piece) button
                     at the top of the sidebar and pin Winnow there

Automatic mode starts at installation. You can choose Manual on the welcome page.
In Manual mode, click Winnow's toolbar button, then "Hide ads on this page"
(or press Alt+Shift+W on Windows or Linux, Option+Shift+W on a Mac).
Saved hides and automatic site rules still apply in Manual mode. Paused sites are skipped.

If Winnow hides something you need, click its toolbar button and choose "Show hidden items".
Use "Not an ad" on the item to keep it visible. For a pop-up you hid yourself, use
"Show it again" for this visit or "Remove rule" to stop hiding it on future visits.

Winnow hides items on the page. Ads and trackers can still make network requests.

UPDATE TO A NEW VERSION

1. Double-click the new zip in Finder. It makes a new folder, such as winnow-0.2.1.
2. Open your Winnow folder (the one you installed from). Check that manifest.json
   is directly inside and the folder contains only the old extension. Keep a backup
   outside that folder. Select everything inside it
   (Command-A) and move it to the Bin.
3. Open the new folder. Select everything inside it (Command-A) and drag it into your
   Winnow folder.
4. On the extensions page, press the reload arrow on Winnow's card.

Your settings, site rules and corrections are kept.

Winnow's identity is fixed, so its folder can be anywhere. If you move or rename the folder,
or would rather keep the new one, click "Load unpacked" and choose the folder in its new
place: it takes the old one's place with your settings kept. Never press "Remove" on
Winnow's card unless you want to start again: removing Winnow deletes its settings and
corrections.

Winnow is free software under the MIT licence (see LICENSE inside the zip).
`;

// Fixed timestamp (2026-01-01 00:00) and attributes on every entry: reproducible archives.
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

function u16(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
}
function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0);
  return b;
}

const entries = new Map();
for (const name of await walk(dist)) entries.set(name, await readFile(path.join(dist, name)));
if (!entries.has('manifest.json')) throw new Error(`${path.relative(root, dist) || dist}/manifest.json missing — run npm run build first`);
// Only release assets belong in the public archive. In particular, never
// include a development reader, a saved page, a profile or a source map.
const expected = new Set([
  'manifest.json', 'background.js', 'auto.js', 'content.js', 'frames.js', 'content.css',
  'model/winnow-gbm.json', 'icons/icon.svg', 'ui.css',
  ...['onboarding', 'popup', 'options'].flatMap(page => [page + '.html', page + '.js']),
  ...[16, 32, 48, 128].flatMap(size => [`icons/icon-${size}.png`, `icons/icon-off-${size}.png`]),
]);
for (const [name, bytes] of entries) {
  if (!expected.delete(name) || !bytes.length) throw new Error('Unexpected or empty release asset: ' + name);
  if (name.endsWith('.js') && bytes.includes('//# sourceMappingURL=')) throw new Error('Development build: ' + name);
}
if (expected.size) throw new Error('Missing release assets: ' + [...expected].join(', '));
const manifest = (await readFile(path.join(root, 'src/manifest.json'), 'utf8')).replace('__VERSION__', pkg.version);
if (entries.get('manifest.json').toString() !== manifest) throw new Error('Manifest differs from release source');
if (!entries.get('model/winnow-gbm.json').equals(await readFile(path.join(root, 'assets/model/winnow-gbm.json'))))
  throw new Error('Built-in classifier differs from release source');
// The licence travels with the code (reviewer N14), and the install steps with the zip.
entries.set('LICENSE', await readFile(path.join(root, 'LICENSE')));
entries.set('INSTALL.txt', Buffer.from(INSTALL, 'utf8'));

const names = [...entries.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)); // byte order, not locale
const locals = [];
const centrals = [];
let offset = 0;
for (const name of names) {
  const data = entries.get(name);
  const deflated = zlib.deflateRawSync(data, { level: 9 });
  const crc = zlib.crc32(data);
  const nameBuf = Buffer.from(name, 'utf8');
  const header = Buffer.concat([
    u32(0x04034b50), u16(20), u16(0x0800), u16(8), u16(DOS_TIME), u16(DOS_DATE),
    u32(crc), u32(deflated.length), u32(data.length), u16(nameBuf.length), u16(0), nameBuf,
  ]);
  locals.push(header, deflated);
  centrals.push(
    Buffer.concat([
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(8), u16(DOS_TIME), u16(DOS_DATE),
      u32(crc), u32(deflated.length), u32(data.length), u16(nameBuf.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), nameBuf,
    ]),
  );
  offset += header.length + deflated.length;
}
const central = Buffer.concat(centrals);
const end = Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(names.length), u16(names.length), u32(central.length), u32(offset), u16(0)]);
await mkdir(releaseDir, { recursive: true });
const out = path.join(releaseDir, zipName);
const zip = Buffer.concat([...locals, central, end]);
await writeFile(out, zip);
await writeFile(path.join(releaseDir, 'INSTALL.txt'), INSTALL);
const sha = createHash('sha256').update(zip).digest('hex');
await writeFile(out + '.sha256', sha + '  ' + zipName + '\n');
console.log(`[package] ${path.relative(root, out)} (${names.length} files, ${((await stat(out)).size / 1024).toFixed(1)} KB) sha256 ${sha}`);
console.log(`[package] ${path.relative(root, path.join(releaseDir, 'INSTALL.txt'))}`);
