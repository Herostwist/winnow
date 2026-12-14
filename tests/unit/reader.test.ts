// Round 7: the reader's input and tokenizer. The extension tokenises with @huggingface/tokenizers
// (pure JS); training with the Rust tokenizers library. Ids must be identical, or the model
// reads something else in the browser. The comparison runs when a reader model directory and
// its Python parity file exist (training/reader/train_reader.py parity; see docs/READER.md),
// and is skipped, saying so, otherwise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Tokenizer } from '@huggingface/tokenizers';
import { readerInput, READER_MAX_TOKENS } from '../../src/shared/readerInput.ts';
import type { CandidateDescriptor } from '../../src/shared/types.ts';

const DIR = process.env.READER_DIR ?? new URL('../../.cache/reader/dummy-onnx/', import.meta.url).pathname;
const PARITY = process.env.READER_PARITY ?? new URL('../../.cache/reader/parity-py.json', import.meta.url).pathname;
const TEXTS = new URL('../../.cache/reader/parity-texts.json', import.meta.url).pathname;

test('reader input: no host names, no URLs; label first; fields cut to budget', () => {
  const d = {
    kind: 'labelled', tag: 'div', w: 640, h: 180, pos: 'middle-center', fixed: false,
    text: 'Sponsored Winter tyres at tyres.example-shop.com 20% off', label: { text: 'sponsored', strength: 'strong', source: 'own', where: 'top' },
    links: { total: 3, offsite: 3, hosts: ['tyres.example-shop.com'] }, frame: null, images: 1, alts: [], tokens: [], context: 'under heading "From around the web" at news.example.org',
  } as unknown as CandidateDescriptor;
  const t = readerInput(d, { lang: 'en', title: 'Local news – example.org' });
  assert.doesNotMatch(t, /example-shop|example\.org|https?:/);
  assert.match(t, /^en · Local news – <host>\nlabel: sponsored \(own, strong, top\)\ntext: Sponsored Winter tyres at <host> 20% off\nlinks: 3, 3 off-site \(all\)/);
  assert.ok(readerInput({ ...d, text: 'x'.repeat(5000) }, { lang: 'en', title: '' }).length < 900);
});

test('reader tokenizer: the extension’s JS tokenizer gives the training tokenizer’s ids', (t) => {
  if (!fs.existsSync(`${DIR}/tokenizer.json`) || !fs.existsSync(PARITY)) return t.skip('no reader model directory or parity file');
  const tok = new Tokenizer(JSON.parse(fs.readFileSync(`${DIR}/tokenizer.json`, 'utf8')), JSON.parse(fs.readFileSync(`${DIR}/tokenizer_config.json`, 'utf8')));
  const texts = JSON.parse(fs.readFileSync(TEXTS, 'utf8')) as string[];
  const py = JSON.parse(fs.readFileSync(PARITY, 'utf8')) as { ids: number[] }[];
  texts.forEach((s, i) => {
    let ids = tok.encode(s, { add_special_tokens: true }).ids;
    if (ids.length > READER_MAX_TOKENS) ids = [...ids.slice(0, READER_MAX_TOKENS - 1), ids[ids.length - 1]!];
    assert.deepEqual(ids, py[i]!.ids, `text ${i}: ${s.slice(0, 40)}`);
  });
});

test('rd2: the reader sees a label the gate or a veto set aside', () => {
  const d = { kind: 'card', tag: 'div', w: 300, h: 250, pos: 'middle', fixed: false, text: 'x', label: null, links: { total: 0, offsite: 0, distinct: 0, hosts: [] }, frame: null, images: 0, alts: [], tokens: [], context: '', facts: { gateLabel: { text: 'Anzeige', strength: 'strong', source: 'own', where: 'top' }, labelDrop: 'gate' } } as any;
  assert.match(readerInput(d, { lang: 'de', title: '' }), /label: Anzeige \(own, strong, top\)/);
});
