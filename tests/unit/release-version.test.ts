import test from 'node:test';
import assert from 'node:assert/strict';
import { nextRelease } from '../../scripts/release-version.ts';

test('the first main release uses the checked-in version', () => {
  assert.deepEqual(nextRelease('0.2.0', ['preview', 'v0.2.0-beta.1'], []), { version: '0.2.0', tagged: false });
});

test('the newest stable tag advances numerically unless the source version is newer', () => {
  const tags = ['v0.2.9', 'v0.1.98', 'v0.2.10', 'v1.0.0-rc.1'];
  assert.deepEqual(nextRelease('0.2.0', tags, []), { version: '0.2.11', tagged: false });
  assert.deepEqual(nextRelease('0.3.0', tags, []), { version: '0.3.0', tagged: false });
});

test('a repeat run retains the commit’s release tag even after another push', () => {
  assert.deepEqual(nextRelease('0.2.0', ['v0.2.0', 'v0.2.1'], ['v0.2.0']), { version: '0.2.0', tagged: true });
  assert.throws(() => nextRelease('0.2.0', ['v1.0.0','v1.0.1'], ['v1.0.0','v1.0.1']), /Multiple/);
});

test('the release version must fit Chromium’s numeric limits', () => {
  for (const bad of ['0.0.0', '0.02.1', '1.65536.0', '1.2.3-rc1']) assert.throws(() => nextRelease(bad, [], []));
  assert.throws(() => nextRelease('0.2.0', ['v0.2.65535'], []), /minor/);
});
