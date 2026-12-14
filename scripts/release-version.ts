// Chromium limits each part of an extension version to 0..65535.
// The checked-in version is the floor. A tag belongs to one commit forever.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function components(value: string) {
  const match = versionPattern.exec(value);
  if (!match || match.slice(1).some(n => Number(n) > 65535) || value === '0.0.0') {
    throw new Error('Invalid Chromium release version ' + value);
  }
  return match.slice(1).map(Number);
}

function compare(a: number[], b: number[]) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export function nextRelease(floor: string, tags: string[], current: string[]) {
  const published = tags.filter(t => t.startsWith('v') && versionPattern.test(t.slice(1)));
  const existing = published.filter(t => current.includes(t));
  const base = components(floor);
  if (existing.length > 1) throw new Error('Multiple release tags on this commit');
  if (existing.length) {
    const version = existing[0].slice(1);
    components(version);
    return { version, tagged: true };
  }
  const [latest] = published.map(t => components(t.slice(1))).sort((a, b) => compare(b, a));
  if (!latest || compare(base, latest) > 0) return { version: floor, tagged: false };
  if (latest[2] === 65535) throw new Error('Increase the minor or major version in package.json');
  latest[2]++;
  return { version: latest.join('.'), tagged: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tags = (...args: string[]) => execFileSync('git', ['tag', '--list', ...args], { encoding: 'utf8' }).split('\n');
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  const release = nextRelease(version, tags(), tags('--points-at', 'HEAD'));
  console.log('version=' + release.version);
  console.log('tagged=' + release.tagged);
}
