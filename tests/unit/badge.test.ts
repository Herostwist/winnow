// Round 7 tester item (Dia): the toolbar badge must be readable on a small icon, and the
// tooltip must carry the count in words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BADGE_COLORS, BADGE_TEXT_COLOR, badgeFor, badgeText, contrast } from '../../src/shared/badge.ts';
import type { TabSummary } from '../../src/shared/types.ts';

const sum = (o: Partial<TabSummary>): TabSummary => ({
  tabId: 1, url: 'https://example.com/', host: 'example.com', supported: true,
  run: { enabled: true, auto: true, reason: 'auto-mode' } as TabSummary['run'], phase: 'done', hidden: 0, empty: 0, judged: 0,
  candidates: 0, unsure: 0, revealed: false, failed: 0, limited: false, connected: true, reportedAt: 0, ...o,
});

test('badge colours: white text on every background at 7:1 or better', () => {
  for (const c of Object.values(BADGE_COLORS)) assert.ok(contrast(c, BADGE_TEXT_COLOR) >= 7, `${c}: ${contrast(c, BADGE_TEXT_COLOR).toFixed(2)}`);
  assert.ok(Math.abs(contrast('#000000', '#ffffff') - 21) < 1e-9);
});

test('badge text is at most three characters', () => {
  for (const n of [1, 9, 10, 99, 100, 1234]) assert.ok(badgeText(n).length <= 3, String(n));
  assert.equal(badgeText(99), '99');
  assert.equal(badgeText(100), '99+');
  assert.equal(badgeFor(sum({ hidden: 250 })).text, '99+');
});

test('every badge state sets both colours, and the tooltip says the count in words', () => {
  for (const s of [sum({ hidden: 14 }), sum({ phase: 'scanning', hidden: 0 }), sum({ phase: 'error' }), sum({ hidden: 0 })]) {
    const b = badgeFor(s);
    assert.equal(b.textColor, BADGE_TEXT_COLOR);
    assert.ok(contrast(b.color, b.textColor) >= 7);
  }
  assert.equal(badgeFor(sum({ hidden: 14 })).title, 'Winnow — 14 ads hidden on this page');
  assert.equal(badgeFor(sum({ hidden: 1 })).title, 'Winnow — 1 ad hidden on this page');
  assert.equal(badgeFor(sum({ hidden: 150 })).title, 'Winnow — 150 ads hidden on this page');
  assert.equal(badgeFor(sum({ phase: 'scanning', hidden: 3 })).title, 'Winnow — scanning; 3 ads hidden so far');
});

test('the background sets text colour with every badge colour', () => {
  const bg = fs.readFileSync('src/background/index.ts', 'utf8');
  assert.equal((bg.match(/setBadgeBackgroundColor/g) ?? []).length, (bg.match(/setBadgeTextColor/g) ?? []).length);
  assert.ok(!/#5f6b66|#2f6b4f/.test(bg));
});
