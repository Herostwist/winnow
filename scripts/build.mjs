// Build the unpacked extension into dist/.
//   node scripts/build.mjs           one-off production build
//   node scripts/build.mjs --watch   rebuild on change (npm run dev)
import * as esbuild from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { generateIcons, iconsStale } from './icons.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// WINNOW_DIST lets a long-running job (a crawl, an audit) keep its own build while dist/ is rebuilt.
const dist = process.env.WINNOW_DIST ? path.resolve(process.env.WINNOW_DIST) : path.join(root, 'dist');
const watch = process.argv.includes('--watch');
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
// Experimental ONNX files in the workspace must never change a standard build.
const READER = !!process.env.WINNOW_READER;
const readerDir = path.resolve(process.env.WINNOW_READER || '.');
if (READER) await stat(path.join(readerDir, 'reader.onnx'));
// Round 8: the reader's thresholds (policy L5), chosen on the pick sets only; none, no reader hides.
const READER_AT = READER ? await readFile(path.join(readerDir, 'thresholds.json'), 'utf8').then((t) => { const o = JSON.parse(t); return { atBand: o.band ?? undefined, atVeto: o.veto ?? undefined }; }, () => null) : null;

async function copyStatic() {
  await mkdir(path.join(dist, 'icons'), { recursive: true });
  if (await iconsStale()) {
    try {
      await generateIcons();
    } catch (e) {
      console.warn(`[build] icon regeneration skipped (${e.message.split('\n')[0]}); using committed PNGs`);
    }
  }
  await cp(path.join(root, 'assets/icons'), path.join(dist, 'icons'), { recursive: true });
  await cp(path.join(root, 'assets/icon.svg'), path.join(dist, 'icons/icon.svg'));
  for (const f of ['popup.html', 'options.html', 'onboarding.html', 'ui.css']) {
    await cp(path.join(root, 'src/ui', f), path.join(dist, f));
  }
  await cp(path.join(root, 'src/content/content.css'), path.join(dist, 'content.css'));
  // The built-in model's weights (trained by training/, see docs/TRAINING.md). Only the tree
  // model ships; assets/model/winnow-lr.json is the documented fallback and stays in the repo.
  await mkdir(path.join(dist, 'model'), { recursive: true });
  await cp(path.join(root, 'assets/model/winnow-gbm.json'), path.join(dist, 'model/winnow-gbm.json'));
  let manifest = (await readFile(path.join(root, 'src/manifest.json'), 'utf8')).replace('__VERSION__', pkg.version);
  if (READER) {
    await mkdir(path.join(dist, 'model/reader'), { recursive: true });
    for (const f of ['reader.onnx', 'tokenizer.json', 'tokenizer_config.json']) await cp(path.join(readerDir, f), path.join(dist, 'model/reader', f));
    await mkdir(path.join(dist, 'ort'), { recursive: true });
    for (const f of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) await cp(path.join(root, 'node_modules/onnxruntime-web/dist', f), path.join(dist, 'ort', f));
    await cp(path.join(root, 'src/reader/offscreen.html'), path.join(dist, 'reader.html'));
    // The offscreen document runs WASM threads, which need cross-origin isolation.
    const m = JSON.parse(manifest);
    m.permissions = [...m.permissions, 'offscreen'];
    m.cross_origin_embedder_policy = { value: 'require-corp' };
    m.cross_origin_opener_policy = { value: 'same-origin' };
    // WASM compile needs 'wasm-unsafe-eval' (not 'unsafe-eval'); scripts still load only from the package.
    m.content_security_policy = { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" };
    manifest = JSON.stringify(m, null, 2) + '\n';
  }
  await writeFile(path.join(dist, 'manifest.json'), manifest);
}

/**
 * The build id: a hash of everything that goes into the extension (sources, model weights,
 * icons, version), not the time. The same sources give byte-identical output (reproducible
 * release zips), and any change still gives a new id, which is what lets a new content script
 * take over pages from an old one after an update.
 */
async function buildId() {
  const h = createHash('sha256').update(pkg.version);
  const files = [];
  for (const dir of ['src', 'assets']) {
    for (const e of await readdir(path.join(root, dir), { recursive: true, withFileTypes: true })) {
      if (e.isFile() && !e.name.startsWith('.')) files.push(path.relative(root, path.join(e.parentPath ?? e.path, e.name)).split(path.sep).join('/'));
    }
  }
  for (const f of files.sort()) h.update(`\0${f}\0`).update(await readFile(path.join(root, f)));
  return `${pkg.version}-${h.digest('hex').slice(0, 12)}`;
}

const common = {
  absWorkingDir: root, // entry points are relative to the repo, whatever the shell's directory
  bundle: true,
  target: ['chrome120'],
  sourcemap: watch ? 'inline' : false,
  minify: false, // readable output: reviewers and users can audit what runs
  legalComments: 'none',
  logLevel: 'info',
  define: {
    'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production'),
    // A new id per distinct build: after an extension update, the new content script takes over open pages.
    // Watch mode: a new id per rebuild (see buildId() for release builds).
    __READER__: JSON.stringify(READER),
    __READER_AT__: JSON.stringify(READER_AT),
    __BUILD_ID__: JSON.stringify(watch ? `${pkg.version}-dev-${Date.now().toString(36)}` : await buildId()),
  },
};

const configs = [
  { ...common, entryPoints: { background: 'src/background/index.ts' }, format: 'esm', outdir: dist },
  {
    ...common,
    entryPoints: {
      content: 'src/content/index.ts',
      frames: 'src/content/frames.ts',
      auto: 'src/content/auto.ts',
      popup: 'src/ui/popup.ts',
      options: 'src/ui/options.ts',
      onboarding: 'src/ui/onboarding.ts',
    },
    format: 'iife',
    outdir: dist,
  },
];

if (READER)
  configs.push({
    ...common,
    entryPoints: { reader: 'src/reader/offscreen.ts' },
    format: 'esm',
    outdir: dist,
    // ONNX Runtime loads its WASM glue from dist/ort/ (wasmPaths) instead of bundling it.
    conditions: ['onnxruntime-web-use-extern-wasm'],
  });

const staticPlugin = {
  name: 'static',
  setup(build) {
    build.onEnd(async (r) => {
      if (!r.errors.length) await copyStatic();
    });
  },
};

if (!watch) await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

if (watch) {
  const ctxs = await Promise.all(configs.map((c, i) => esbuild.context(i === 0 ? { ...c, plugins: [staticPlugin] } : c)));
  await Promise.all(ctxs.map((c) => c.watch()));
  console.log('[build] watching… reload the extension in chrome://extensions after changes');
} else {
  await Promise.all(configs.map((c) => esbuild.build(c)));
  await copyStatic();
  console.log(`[build] ${path.relative(root, dist)}/ ready (v${pkg.version})`);
}
