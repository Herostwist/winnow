// Round 7 tester item (Dia): corrections are named so a person recognises them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collapseRepeats, correctionText, cutWords, pickedText, tidyStoredText, plainWhy } from '../../src/shared/itemText.ts';
import type { CandidateDescriptor } from '../../src/shared/types.ts';

const d = (o: Partial<CandidateDescriptor>): CandidateDescriptor => ({
  kind: 'labelled', tag: 'div', w: 1200, h: 260, pos: 'top-center', fixed: false, text: '', label: null,
  links: { total: 0, offsite: 0, hosts: [] }, frame: null, images: 0, alts: [], tokens: [], context: '', ...o,
} as CandidateDescriptor);

test('a phrase repeated straight after itself is kept once', () => {
  assert.equal(collapseRepeats('2026 Deep Bass Bluetooth 5.4 Earbuds 2026 Deep Bass Bluetooth 5.4 Earbuds Sponsored'), '2026 Deep Bass Bluetooth 5.4 Earbuds Sponsored');
  assert.equal(collapseRepeats('New New arrivals'), 'New arrivals');
  assert.equal(collapseRepeats('Buy 2 2 for 1'), 'Buy 2 2 for 1'); // a lone number is not a phrase
});

test('cut at a word boundary with an ellipsis', () => {
  const s = cutWords('2026 Deep Bass Bluetooth 5.4 Earbuds with Charging Case and Microphone', 40);
  assert.ok(s.length <= 40, s);
  assert.ok(s.endsWith('…'));
  const kept = s.slice(0, -1);
  const orig = '2026 Deep Bass Bluetooth 5.4 Earbuds with Charging Case and Microphone';
  assert.ok(orig.startsWith(kept) && orig[kept.length] === ' ', s); // ends on a whole word
  assert.equal(cutWords('short', 40), 'short');
});

test('the Amazon brand strip from the tester report reads as a person would name it', () => {
  const strip = d({
    text: '2026 Deep Bass Bluetooth 5.4 Earbuds 2026 Deep Bass Bluetooth 5.4 Earbuds Sponsored',
    label: { text: 'Sponsored' } as CandidateDescriptor['label'], images: 4, alts: ['Soundcore'], links: { total: 5, offsite: 0, hosts: ['amazon.co.uk'] },
  });
  const t = correctionText(strip, 'amazon.co.uk');
  assert.equal(t, 'Sponsored strip · 2026 Deep Bass Bluetooth 5.4 Earbuds (Soundcore)');
  assert.ok(!/Earbuds.*Earbuds/.test(t));
});

test('frames and off-site advertisers', () => {
  // Round 7 (M10): a slot with no words of its own is told apart by place and size.
  assert.equal(correctionText(d({ frame: { host: 'ads.example.net', title: '' } as CandidateDescriptor['frame'], w: 300, h: 250, pos: 'upper-right' })), 'Advert slot, right-hand side, 300×250 (ads.example.net)');
  const link = d({ text: 'Ten places to visit this winter', label: { text: 'Paid content' } as CandidateDescriptor['label'], links: { total: 1, offsite: 1, hosts: ['www.travel-deals.example'] }, w: 300, h: 60 });
  assert.equal(correctionText(link, 'news.example'), 'Paid content link · Ten places to visit this winter (travel-deals.example)');
});

test('corrections saved before round 7 are tidied when shown', () => {
  assert.equal(tidyStoredText("2026 Deep Bass Bluetooth 5.4 Earbuds 2026 Deep Bass Bluetooth 5.4 Earbuds Sponso", 60), '2026 Deep Bass Bluetooth 5.4 Earbuds Sponso');
  assert.ok(tidyStoredText('word '.repeat(10) + 'a much longer tail of text that goes past the limit for sure', 30).endsWith('…'));
});

test('things the user hid are named by what they are, not as adverts (M10)', () => {
  assert.equal(pickedText({ kind: 'Headline', heading: 'Harbour town votes to restore its lido after a decade of campaigning by residents', w: 600, h: 40 }), 'Headline: Harbour town votes to restore its lido after a decade of…');
  assert.equal(pickedText({ kind: 'Dialog', heading: 'Join our newsletter', w: 420, h: 300 }), 'Dialog: Join our newsletter');
  assert.equal(pickedText({ kind: 'Picture', w: 300, h: 250, place: 'right-hand side' }), 'Picture, right-hand side, 300×250');
  assert.equal(tidyStoredText('dialog'), 'Dialog (saved without a description)');
  assert.equal(tidyStoredText('CLOSE'), '“Close” (a button or short label)');
});

test('L2: why an item is hidden, in plain words (no percentages, no layer or model names)', () => {
  assert.equal(plainWhy('L1', 'ADVERTISEMENT'), 'labelled “Advertisement”');
  assert.equal(plainWhy('L1', 'sponsored'), 'labelled “Sponsored”');
  assert.equal(plainWhy('L2'), 'advert frame');
  assert.equal(plainWhy('L4'), 'advert frame');
  assert.equal(plainWhy('L3', 'around the web'), 'sponsored links (“Around the web”)');
  assert.equal(plainWhy('model'), 'looks like an advert');
  for (const r of ['L1', 'L2', 'L3', 'L4', 'model', 'P3', undefined]) assert.doesNotMatch(plainWhy(r, 'ad'), /\d|%|model|L\d/);
});
