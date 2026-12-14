// Round 10: a frame title names an advert slot only when the advert word stands alone in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adTitledFrame, forbidden, namesAdSlot, titledWork } from '../../src/shared/policy.ts';
import type { CandidateDescriptor, FrameInfo, RegionFacts } from '../../src/shared/types.ts';

const region = (fr: Partial<FrameInfo>, f: Partial<RegionFacts> = {}): CandidateDescriptor => ({
  kind: 'iframe', tag: 'iframe', w: 480, h: 270, pos: 'middle-center', fixed: false, text: '', label: null, links: { total: 0, offsite: 0, hosts: [] },
  frame: { host: 'video.example.net', offsite: true, title: '', embed: 'ad', fullscreen: false, ...fr }, images: 0, alts: [], tokens: [], context: '',
  facts: { adSize: false, adName: false, inArticle: false, linkList: false, dialog: false, form: false, player: false, offsiteHosts: 0, textLen: 0, frameShare: 1, ...f },
});

test('titles that name a slot', () => {
  for (const t of ['Advertisement', '3rd party ad content', '3rd party ad content #1', 'Sponsored', 'Sponsored ad', 'Ads by Google', 'xyz-ad', 'Quayads ad container (4615-722)', 'Display ad for: "Harbour Bikes | Electric (no. 26852)" powered by Quay', 'Publicité', 'Werbung', '広告']) assert.ok(namesAdSlot(t), t);
});
test('longer titles that contain the word do not', () => {
  for (const t of ['Believe | Sponsor a Pup | Harbour Trust Christmas TV Ad', 'Our Christmas advert', 'The Ad Break, episode 12', 'Sponsored walks: a slideshow', 'Advertising guidelines for volunteers (PDF)', 'How we made the ad']) {
    assert.ok(!namesAdSlot(t), t);
    const d = region({ title: t });
    assert.equal(adTitledFrame(d), false, t);
    assert.equal(forbidden(d)?.[0], 'F5', t);
  }
});
test('a titled video player is never an ad-titled frame; a real slot is', () => {
  assert.ok(titledWork(region({ title: 'Advertisement', player: true }).frame!));
  assert.equal(adTitledFrame(region({ title: 'Advertisement' })), true);
  assert.equal(forbidden(region({ title: 'Advertisement' })), null);
});
test('F21: an empty box placed by coordinates', () => {
  const d = region({}, { placedBlank: true });
  assert.equal(forbidden({ ...d, frame: null, kind: 'banner' })?.[0], 'F21');
});
test("F22: a card whose source line is the site's own name, unless it carries a disclosure", () => {
  const card = { ...region({}, { ownStory: true }), frame: null, kind: 'offsite' as const, label: null };
  assert.equal(forbidden(card)?.[0], 'F22');
  assert.notEqual(forbidden({ ...card, label: { text: 'sponsored', strength: 'strong', source: 'own' } as never })?.[0], 'F22');
  assert.notEqual(forbidden({ ...card, facts: { ...card.facts!, ownStory: false } })?.[0], 'F22');
});
