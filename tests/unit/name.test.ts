// Owner decision (11 December): the public repository is `winnow`
// (https://github.com/Herostwist/winnow); "ai-add-blocker" was a temporary name. No shipped file
// and no document may use the old name, and none may carry a path from the developer's machine.
// The local folder keeps its name, so this checks the files, not where they sit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Not shipped and not published: dependencies, builds, crawl output, logs, private reviews,
// training data (all gitignored).
const SKIP = new Set(['node_modules', '.git', '.merge11', 'dist', 'release', 'logs', 'reviews', 'test-results', 'playwright-report', '.cache', 'data', '.venv']);
const TEXT = /\.(ts|mjs|js|json|md|txt|html|css|py|sh|yml|yaml)$|^(LICENSE|README|CHANGELOG|PRIVACY)/;

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith('.build') || name.endsWith('-results')) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* files(p);
    else if (st.size < 2_000_000 && TEXT.test(name)) yield p;
  }
}

test('no shipped file or document uses the old name ai-add-blocker or a local path', () => {
  const bad: string[] = [];
  const self = fileURLToPath(import.meta.url);
  for (const p of files(root)) {
    if (p === self) continue;
    const s = readFileSync(p, 'utf8');
    if (/ai[-_ ]?add[-_ ]?blocker/i.test(s)) bad.push(`${relative(root, p)}: old name`);
    if (/\/Users\/[a-z]+\/Documents\//.test(s)) bad.push(`${relative(root, p)}: local path`);
  }
  assert.deepEqual(bad, []);
});

test('README links to releases on the winnow repository', () => {
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  assert.match(readme, /https:\/\/github\.com\/Herostwist\/winnow\/releases/);
});
