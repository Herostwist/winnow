import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyEmbed } from '../../src/content/dom.ts';
import { decide, forbidden } from '../../src/shared/policy.ts';
import type { CandidateDescriptor, RegionFacts } from '../../src/shared/types.ts';

const paid = (extra: Partial<RegionFacts> = {}): CandidateDescriptor => ({
  kind: 'labelled', tag: 'div', w: 500, h: 280, pos: 'middle-center', fixed: false,
  text: 'Promoted stories', label: { text: 'promoted stories', strength: 'strong', source: 'own', where: 'top' },
  links: { total: 4, offsite: 4, hosts: ['referrer.test'] }, frame: null, images: 4, alts: [], tokens: [], context: '',
  facts: { adSize: false, adName: false, inArticle: false, linkList: false, dialog: false, form: false, player: false,
    offsiteHosts: 1, textLen: 120, labelUnit: true, placement: 'offsite', ...extra },
});

test('a promoted rail containing editorial items stays even with a strong label and a confident advert verdict', () => {
  const verdict = { verdict: 'ad' as const, p: 1 };
  assert.equal(decide(paid(), verdict, 0.7).action, 'hide');
  assert.equal(decide(paid({ mixedStories: true }), verdict, 0.7).rule, 'F22');
});

test('a sponsorship status and an event credit both protect an otherwise eligible card', () => {
  assert.equal(forbidden(paid({ sponsorshipAppeal: true }))?.[0], 'F13');
  assert.equal(forbidden({ ...paid(), images: 1, label: null, text: 'Title sponsor of the show' })?.[0], 'F13');
  assert.notEqual(forbidden({ ...paid(), images: 1, text: 'Sponsored hiking boots' })?.[0], 'F13');
});

test('a player title can mention advertising without labelling a slot', () => {
  assert.equal(classifyEmbed('Sponsored content explained — podcast player'), 'media');
  assert.equal(classifyEmbed('Video player: the advertising industry'), 'media');
  assert.equal(classifyEmbed('3rd party ad content'), 'ad');
});
