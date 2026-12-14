// Brands (registrable name without the public suffix: amazon.de and amazon.fr are "amazon") and
// the brands on the untouched final labelled list (audit/labelled-final.txt), which training,
// the crawl and the held-out scores leave out entirely.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TWO_LEVEL = /\.(co|com|org|net|ne|or|gov|ac)\.[a-z]{2}$/;

export const brandOf = (host) => {
  const h = host.replace(/^www\./, '');
  const parts = h.split('.');
  return parts[parts.length - (TWO_LEVEL.test(h) ? 3 : 2)] ?? h;
};

const listBrands = (f) =>
  new Set(
    fs
      .readFileSync(path.join(REPO, f), 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^https?:/.test(l))
      .map((l) => brandOf(new URL(l).hostname)),
  );

export const FINAL_BRANDS = listBrands('audit/labelled-final.txt');
