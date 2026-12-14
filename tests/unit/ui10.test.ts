// Round 10 (reviews/fable-interim7d, section 1c, F24): the sentences the build did not bear out,
// and the rule's new field. WINNOW_SRC points the document checks at another source tree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { forSite, newRule } from '../../src/shared/userRules.ts';

const root = process.env.WINNOW_SRC ? pathToFileURL(`${process.env.WINNOW_SRC}/`) : new URL('../../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8').replace(/\s+/g, ' ');
const readme = () => read('README.md');
const notes = () => {
  const c = read('CHANGELOG.md');
  return c.slice(c.indexOf('## Release notes'), c.indexOf('## Development log'));
};

test('1c-1: README and release notes say a pop-up stays when the page cannot be shown to work', () => {
  assert.match(readme(), /If it can't show that, it puts everything back, hides nothing/);
  assert.match(notes(), /If it can't show that, it puts everything back/);
  for (const d of [readme(), notes()]) assert.doesNotMatch(d, /that nothing is left over the page and that it scrolls|is not detected|cannot detect that/);
});
test('1c-2: README says a saved pop-up rule goes through the same check on every visit', () => {
  assert.match(readme(), /A saved pop-up rule goes through the same check on every visit/);
  assert.match(readme(), /On the first three visits where a pop-up rule is applied, a notice on the page says so/);
});
test('1c-3: README says what is outlined goes, whole pop-up or part', () => {
  assert.doesNotMatch(readme(), /A pick hides only what you picked/);
  assert.match(readme(), /Picking a part hides only that part/);
});
test('1c-4: the welcome page says how long a hide lasts', () => {
  const html = read('src/ui/onboarding.html');
  assert.doesNotMatch(html, /from then on/);
  assert.match(html, /hides it on that site for 180 days/);
});
test('1c-5: labelled adverts are hidden "often" before they are drawn, in both places', () => {
  for (const d of [readme(), notes()]) {
    assert.match(d, /as it arrives, often before it is drawn/);
    assert.doesNotMatch(d, /usually before it is drawn/);
  }
});
test('1c-6: README gives unlabelled advert frames their own, longer time', () => {
  assert.doesNotMatch(readme(), /up to about two on heavy pages/);
  assert.match(readme(), /Advert frames with no label can take several seconds on heavy pages, and some stay/);
});
test('1c-7, F24: README says a box labelled "Advertisement" goes as one block', () => {
  assert.doesNotMatch(readme(), /loses only the paid part|If the paid part cannot be separated/);
  assert.match(readme(), /A box the site itself labels "Advertisement" is hidden as one block/);
});
test('PRIVACY names what Winnow does to a page for a pop-up, and what it keeps', () => {
  const p = read('docs/PRIVACY.md');
  for (const w of ["closes the site's dialog", '`inert`, `aria-hidden`', '`welcomed`, `toldRules`, `appliedRules`']) assert.ok(p.includes(w), w);
});
test('G2: a rule keeps whether it hides a whole pop-up or one part; older rules have neither', () => {
  const r = (popup?: boolean) => newRule('a.test', 'hide', { sig: '', shape: 'div', path: 'div', text: '', ...(popup === undefined ? {} : { popup }) });
  assert.deepEqual([r(true), r(false), r()].map((x) => forSite([x], 'a.test').hide[0]!.popup), [true, false, undefined]);
});

test('only the explicit strip flag requests a layout check on saved visits', () => {
  const item = {sig: '', shape:'div', path: '#edge', text: 'Advertisement'};
  for (const strip of [true, undefined, false, 'true']) {
    const rule = newRule('a.test', 'hide', {...item, strip} as Parameters<typeof newRule>[2]);
    assert.equal(forSite([rule], 'a.test').hide[0]!.strip, strip === true ? true : undefined);
  }
});

test('only the explicit player flag requests a layout check on saved visits', () => {
  const item = {sig: '', shape:'div', path: '#edge', text: 'Advertisement'};
  for (const player of [true, undefined, false, 'true']) {
    const rule = newRule('a.test', 'hide', {...item, player} as Parameters<typeof newRule>[2]);
    assert.equal(forSite([rule], 'a.test').hide[0]!.player, player === true ? true : undefined);
  }
});
