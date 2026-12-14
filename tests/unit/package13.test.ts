// Exercise the real packager in a scratch directory, never the installed files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

test('release packaging is deterministic, checks model and manifest, and rejects extra files', t => {
  const temp = mkdtempSync(join(tmpdir(), 'winnow-pack-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const env = { ...process.env, WINNOW_DIST: join(temp, 'build'), WINNOW_RELEASE: join(temp, 'zip'), WINNOW_READER: '' };
  const run = (file: string) => spawnSync(process.execPath, [file], { env, encoding: 'utf8' });
  const build = run('scripts/build.mjs');
  assert.equal(build.status, 0, build.stderr);
  const pack = () => run('scripts/package.mjs');
  const first = pack();
  assert.equal(first.status, 0, first.stderr);
  const zip = readdirSync(env.WINNOW_RELEASE).find(x => x.endsWith('.zip'))!;
  const bytes = () => readFileSync(join(env.WINNOW_RELEASE, zip));
  const before = bytes();
  const hash = createHash('sha256').update(before).digest('hex');
  assert.equal(readFileSync(join(env.WINNOW_RELEASE, zip + '.sha256'), 'utf8'), hash + '  ' + zip + '\n');
  assert.equal(pack().status, 0);
  assert.deepEqual(bytes(), before);
  const reader = join(env.WINNOW_DIST, 'model', 'reader');
  mkdirSync(reader);
  writeFileSync(join(reader, 'reader.onnx'), 'test');
  assert.match(pack().stderr, /Unexpected or empty release asset/);
  rmSync(reader, {recursive:true});
  for (const file of ['manifest.json', 'model/winnow-gbm.json']) {
    const path = join(env.WINNOW_DIST, file);
    const original = readFileSync(path);
    // Build copies preserve read-only source permissions in a frozen snapshot.
    chmodSync(path, 0o600);
    writeFileSync(path, '{}');
    const result = pack();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /differs from release source/);
    writeFileSync(path, original);
  }
  assert.deepEqual(bytes(), before);
});
