import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyLabel, matchDisclosureSentence, matchLabel, setPageLanguage } from '../../src/shared/labels.ts';

test('disclosure labels in several languages are strong', () => {
  for (const t of ['Sponsored', 'ADVERTISEMENT', 'Ad', 'Promoted', 'Anzeige', 'Publicité', 'Patrocinado', '広告', '赞助', '광고', 'Sponsorisé', 'Gesponsert']) {
    assert.equal(classifyLabel(t)?.strength, 'strong', t);
  }
});

test('B2: ordinary words are at most weak labels', () => {
  for (const t of ['Promotion', 'Advertising', 'Annonce', 'Anuncio', 'Annuncio', 'Reklama', 'Werbung', 'Реклама', 'Promotion · 1h', 'Advertising · 44m', 'You may also like']) {
    assert.equal(classifyLabel(t)?.strength, 'weak', t);
  }
});

test('labels embedded in short meta lines', () => {
  assert.equal(matchLabel('Acme Corp · Sponsored'), 'sponsored');
  assert.equal(matchLabel('@squarespace · Promoted'), 'promoted');
  assert.equal(matchLabel('Sponsored · 🌐'), 'sponsored');
  assert.equal(matchLabel('Sponsored by Halden Lighting'), 'sponsored by halden lighting');
  assert.equal(matchLabel('(Ad)'), 'ad');
});

test('M1: letter-spaced labels are recognised', () => {
  assert.equal(classifyLabel('S p o n s o r e d')?.text, 'sponsored');
});

test('ordinary text is not a label', () => {
  for (const t of ['Add to basket', 'Read more', 'Adam Smith', 'Advertising standards body fines retailer over misleading claims', 'Bad', 'Head', 'Promotional rules for the cup final explained', 'Hot deal']) {
    assert.equal(matchLabel(t), null, t);
  }
});

test('affiliate and partnership disclosure sentences', () => {
  for (const t of ['We earn a small commission from GroceryDash on qualifying purchases.', 'The Herald may earn a commission if you buy through this link.', 'This post contains affiliate links.', 'In partnership with Northwind Bank']) {
    assert.ok(matchDisclosureSentence(t), t);
  }
  for (const t of ['The council will earn interest on the deposit.', 'Our reporters visited the partnership offices in May.', 'Short']) {
    assert.equal(matchDisclosureSentence(t), null, t);
  }
});

test('multi-word disclosures in more languages are strong labels', () => {
  for (const t of ['MATERIAŁ PROMOCYJNY', 'Artykuł sponsorowany', 'Contenido patrocinado', 'Contenuto sponsorizzato', 'Publireportage'])
    assert.equal(classifyLabel(t)?.strength, 'strong', t);
});

test('round 4: partner and sponsor-content labels (pl, sv, en) are strong; near-misses are not labels', () => {
  for (const t of ['Materiał partnera', 'Artykuł partnera', 'Sponsor content', 'Sponsor Content Created With SCUF', 'Sponsrat', 'Betalt samarbete', 'Paid Post', 'Partner content'])
    assert.equal(classifyLabel(t)?.strength, 'strong', t);
  assert.equal(classifyLabel('Treść zewnętrzna')?.strength, 'weak');
  for (const t of ['Our sponsors', 'Become a sponsor', 'Partner with us', 'Content partners wanted', 'Sponsorship opportunities', 'Partnerzy', 'Polecane'])
    assert.notEqual(classifyLabel(t)?.strength, 'strong', t);
});

test('round 4: an adjective disclosure needs "by" or a word for what is paid; section titles are not labels', () => {
  for (const t of ['Sponsored links', 'Promoted stories', 'Sponsored products', 'Sponsored by Halden', 'Advertisement continue reading below', 'Sponsored'])
    assert.equal(classifyLabel(t)?.strength, 'strong', t);
  for (const t of ['Sponsored expeditions', 'Sponsored walk for charity', 'Promoted to captain'])
    assert.notEqual(classifyLabel(t)?.strength, 'strong', t);
});

test('round 5: disclosures in es, it, fr, de, pl, nl, pt, tr, sv, no, da, fi and ja are strong', () => {
  for (const s of [
    'Patrocinado', 'Publicidad', 'Contenido patrocinado', // es
    'Pubblicità', 'Sponsorizzato', 'Contenuto sponsorizzato', 'Pubbliredazionale', // it
    'Sponsorisé', 'Publicité', 'Contenu partenaire', // fr
    'Anzeige', 'Gesponsert', // de
    'Sponsorowane', // pl
    'Gesponsord', 'Advertentie', // nl
    'Patrocinado', 'Publicidade', // pt
    'Sponsorlu', 'Sponset', // tr, no
    'スポンサー', 'スポンサーリンク', '広告', // ja
    'Sponsored advertisement', 'Promoted post',
  ]) assert.equal(classifyLabel(s)?.strength, 'strong', s);
  // Words that are also ordinary nouns stay weak: the model and the unit checks decide.
  for (const s of ['Werbung', 'Reklama', 'Annons', 'Annonce', 'Mainos']) assert.equal(classifyLabel(s)?.strength, 'weak', s);
});

test('round 5: "PR" is a disclosure only on Japanese pages; 提供 alone is not one', () => {
  setPageLanguage('en');
  assert.notEqual(classifyLabel('PR')?.strength, 'strong');
  setPageLanguage('ja');
  assert.equal(classifyLabel('PR')?.strength, 'strong');
  assert.equal(classifyLabel('【PR】')?.strength, 'strong');
  assert.equal(classifyLabel('広告・PR')?.strength, 'strong');
  setPageLanguage('');
  assert.equal(classifyLabel('提供'), null);
});

test('round 6: "Anzeige"/"Advertisement" run on only after a separator or a continuing word', () => {
  assert.equal(classifyLabel('Anzeige erstatten'), null);
  assert.equal(classifyLabel('Advertisement for Bids'), null);
  assert.equal(classifyLabel('Anzeige · Weiterlesen')?.strength, 'strong');
  assert.equal(classifyLabel('Advertisement - Scroll to continue')?.strength, 'strong');
  assert.equal(classifyLabel('Anzeige')?.strength, 'strong');
});
