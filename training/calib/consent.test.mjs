// node --test training/calib/consent.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, NOTNOW, PROMPTBOX } from './consent.mjs';

test('a reject choice is taken whenever one is offered', () => {
  assert.equal(decide({ buttons: ['Accept all', 'Reject all', 'Manage options'], text: 'We and our partners use cookies' }), 'reject');
  assert.equal(decide({ buttons: ['Alle akzeptieren', 'Ablehnen'], text: 'Datenschutz' }), 'reject');
  assert.equal(decide({ buttons: ['Tout accepter', 'Continuer sans accepter'], text: 'cookies' }), 'reject');
  assert.equal(decide({ buttons: ['Only necessary cookies', 'Accept'], text: 'cookies' }), 'reject');
});

test('accept or pay, with no reject, makes the page unusable', () => {
  assert.equal(decide({ buttons: ['Akzeptieren und weiter', 'Jetzt PUR-Abo abschließen'], text: 'Mit Werbung weiterlesen oder werbefrei mit dem PUR-Abo. Datenschutz' }), 'pay-wall');
  assert.equal(decide({ buttons: ['Accept', 'Subscribe'], text: 'Accept cookies or subscribe for an ad-free experience. Privacy' }), 'pay-wall');
  assert.equal(decide({ buttons: ['Zustimmen', 'contentpass'], text: 'Einwilligung oder contentpass' }), 'pay-wall');
});

test('manage first when there is no reject; accept when nothing else is offered', () => {
  assert.equal(decide({ buttons: ['Accept all', 'Manage options'], text: 'cookies and partners' }), 'manage');
  assert.equal(decide({ buttons: ['Accept all', 'Manage options'], text: 'cookies and partners' }, true), 'accept');
  assert.equal(decide({ buttons: ['I agree'], text: 'This site uses cookies' }), 'accept');
  assert.equal(decide({ buttons: ['Sign in'], text: 'privacy' }), 'none');
});

test('partner names that mention payments are not a pay wall', () => {
  assert.equal(decide({ buttons: ['Accept all'], text: 'Our partners include PayPal and payment providers. Cookies.' }), 'accept');
});

test('a push or newsletter prompt is dismissed by its "not now" button only', () => {
  for (const b of ['No, grazie', 'No thanks', 'Not now', 'Nein, danke', 'Plus tard', 'Ahora no']) assert.ok(NOTNOW.test(b), b);
  for (const b of ['Accetto', 'Subscribe', 'Allow', 'Iscriviti', 'No']) assert.ok(!NOTNOW.test(b), b);
  assert.ok(PROMPTBOX.test('Ricevi le notizie più importanti sul tuo dispositivo. Iscriviti per le notifiche push'));
});

test('Portuguese reject wording', () => {
  assert.equal(decide({ buttons: ['Aceitar tudo', 'Rejeitar tudo'], text: 'cookies' }), 'reject');
  assert.equal(decide({ buttons: ['Aceito', 'Não aceito'], text: 'privacidade' }), 'reject');
});
