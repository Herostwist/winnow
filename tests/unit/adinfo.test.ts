// Round 7: ad-information controls beside a disclosure count as placement evidence
// (content/placement.ts adInfoBeside). The names are matched exactly; aria names must pair an
// ad word with information or feedback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AD_INFO_ARIA, AD_INFO_NAME } from '../../src/shared/labels.ts';

test('ad-information control names', () => {
  for (const s of ['About our ads', 'Why this ad?', 'AdChoices', 'Ad Choices', 'About this ad', 'Warum sehe ich diese Werbung?', 'Pourquoi cette annonce ?']) assert.ok(AD_INFO_NAME.test(s), s);
  for (const s of ['About us', 'Our advertisers', 'Advertise with us', 'Ads', 'Why we advertise', 'About our ads policy and more']) assert.ok(!AD_INFO_NAME.test(s), s);
});

test('ad-information accessible names', () => {
  for (const s of ['View Sponsored information or leave advertisement feedback', 'View Sponsored information or leave ad feedback', 'Leave feedback on sponsored ad', 'Ad feedback', 'Advertisement settings', 'Werbung Informationen', 'スポンサー情報を表示、または広告フィードバックを残す', 'スポンサー広告にフィードバックを残す', 'Informations sur la publicité']) assert.ok(AD_INFO_ARIA.test(s), s);
  for (const s of ['Sponsored', 'Read more information', 'Leave feedback', 'Advertise with us', 'Shipping information', 'スポンサー広告 - コーヒーメーカー', 'Sponsored Ad – Running Shoes']) assert.ok(!AD_INFO_ARIA.test(s), s);
});
