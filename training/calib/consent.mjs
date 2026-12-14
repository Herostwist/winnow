// Round 7, measurement only (never shipped): consent handling for training/calib/pagejudge.mjs.
// The owner's rule (11 December): reject where a reject choice is offered; where the only ways
// on are "accept" or "pay", the page is unusable and is recorded as such, never photographed.
// A plain accept-only banner (no pay option) is accepted, as in the corpus crawler.
//
// `decide()` is pure, so it is unit-tested (consent.test.mjs); `handleConsent()` drives a page.

export const REJECT = /^\s*(reject( all)?( cookies)?|reject (all )?(and|&) (close|continue)|decline( all)?|refuse( all)?|deny( all)?|disagree|i do not agree|do not accept|only (strictly )?(necessary|essential|required)( cookies)?|(use |allow )?(strictly )?(necessary|essential|required) (cookies )?only|continue without (accepting|agreeing|consent)|alle ablehnen|ablehnen|nicht zustimmen|nur (technisch )?(notwendige|erforderliche|essenzielle)( cookies)?( akzeptieren| zulassen| erlauben)?|ohne (einwilligung|zustimmung) (fortfahren|weiter)|tout refuser|refuser( tout)?|continuer sans accepter|rechazar( todo| todas)?( las cookies)?|rifiuta( tutto| tutti)?|recusar( todos| tudo)?|rejeitar( todos| tudo)?|não aceito|nao aceito|continuar sem aceitar|weigeren|alles weigeren|avvisa( alla)?|neka( alla)?|odrzuć( wszystko)?|odmítnout( vše)?|reddet|hylkää( kaikki)?|отклонить( все)?|拒否|すべて拒否|거부|모두 거부)\s*$/i;

export const ACCEPT = /^\s*(accept( all)?( cookies)?|accept and continue|agree( and (continue|close|proceed))?|i agree|i accept|allow( all)?( cookies)?|alle akzeptieren|akzeptieren|alle cookies akzeptieren|tout accepter|accepter( et fermer)?|j'accepte|aceptar( todo| todas)?|accetta( tutto| tutti)?|accetto|aceitar( todos)?|accepteren|alles accepteren|akceptuj(ę)?( wszystko)?|zaakceptuj( wszystko)?|godkänn( alla)?|acceptera( alla)?|hyväksy( kaikki)?|tümünü kabul et|kabul et|同意する|すべて同意|모두 동의|동의|принять( все)?|souhlasím|přijmout vše|consent|i consent|einwilligen|zustimmen|accept & close|consentire|akzeptieren und weiter|zustimmen und weiter|mit werbung (weiter|lesen|nutzen))\s*$/i;

/** A second-level door to the reject choice ("Manage options", "Einstellungen"). */
export const MANAGE = /^\s*(manage( options| settings| preferences| cookies)?|more options|cookie settings|settings|customi[sz]e|preferences|options|einstellungen( verwalten)?|optionen( verwalten)?|anpassen|details|paramétrer|personnaliser|gérer( les)? (options|cookies)|configurar|gestionar|personalizza|gestisci( opzioni)?|instellingen|anpassa|ustawienia)\s*$/i;

/** "Save" after Manage, with nothing switched on, is a reject. */
export const SAVE = /^\s*(save( (and|&) (exit|close))?|save (my )?(choices|preferences|settings)|confirm (my )?(choices|selection)|auswahl (speichern|bestätigen)|speichern( und schließen)?|enregistrer( mes choix)?|valider|guardar( y salir)?|salva( e esci)?|opslaan)\s*$/i;

/** Text of a box that sells the way out ("pay or OK", Contentpass, PUR-Abo). */
export const PAY = /\b(pur[- ]?abo|contentpass|werbefrei|ohne werbung|ohne tracking|ad[- ]?free|without (ads|advertising)|sans (publicité|pub)|sin publicidad|senza pubblicità|abonn(ier|e)|subscribe|subscription|abo\b|pay\b|bezahl)/i;

export const BOXWORDS = /cookie|consent|privacy|datenschutz|confidentialit|privacidad|prywatno|gdpr|rgpd|tracking|partner|einwillig|zustimm/i;

/**
 * What to do with a consent box, given its visible buttons and text.
 * @param {{ buttons: string[], text: string }} box
 * @returns {'reject'|'manage'|'accept'|'pay-wall'|'none'}
 */
export function decide(box, noManage = false) {
  const b = box.buttons.map((t) => t.trim()).filter((t) => t.length > 0 && t.length < 60);
  if (b.some((t) => REJECT.test(t))) return 'reject';
  const accept = b.some((t) => ACCEPT.test(t));
  if (accept && PAY.test(box.text)) return 'pay-wall';
  if (!noManage && b.some((t) => MANAGE.test(t))) return 'manage';
  if (accept) return 'accept';
  return 'none';
}

/**
 * In the page or a frame: the consent box (the nearest ancestor of a consent button whose text is
 * about consent), its buttons and text; clicking one button by a pattern. Runs in the browser.
 */
function inFrame([what, src]) {
  const RE = Object.fromEntries(Object.entries(src).map(([k, s]) => [k, new RegExp(s, 'i')]));
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity !== 0; };
  const text = (e) => (e.innerText || e.value || e.getAttribute('aria-label') || '').trim();
  const btns = [...document.querySelectorAll('button, [role=button], a[role=button], input[type=button], input[type=submit], a[href="#"], a[href^="javascript"]')].filter(vis);
  const boxOf = (b) => { for (let e = b.parentElement, i = 0; e && i < 10; e = e.parentElement, i++) if (RE.box.test((e.textContent || '').slice(0, 4000))) return e; return null; };
  const ok = btns.filter((b) => text(b).length < 60 && !b.closest('form[action*="search"], form[role=search]') && boxOf(b));
  if (what === 'read') {
    if (!ok.length) return null;
    const box = boxOf(ok[0]);
    return { buttons: ok.map(text), text: (box?.innerText || '').slice(0, 4000) };
  }
  const re = RE[what];
  const b = ok.find((x) => re.test(text(x)));
  if (!b) return null;
  b.click();
  return text(b);
}

const SRC = { box: BOXWORDS.source, reject: REJECT.source, accept: ACCEPT.source, manage: MANAGE.source, save: SAVE.source };

async function eachFrame(page, what) {
  for (const f of page.frames()) {
    try {
      const r = await f.evaluate(inFrame, [what, SRC]);
      if (r) return { frame: f, r };
    } catch {}
  }
  return null;
}

/** Is a consent box still covering a large part of the screen (or a consent frame)? */
export async function wallLeft(page) {
  return page.evaluate((boxSrc) => {
    const box = new RegExp(boxSrc, 'i');
    const vw = innerWidth, vh = innerHeight, big = 0.25 * vw * vh;
    const area = (r) => Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    for (const f of document.querySelectorAll('iframe')) {
      const r = f.getBoundingClientRect();
      if (area(r) >= big && /consent|cmp|sourcepoint|privacy-?m|didomi|onetrust|cookiebot|usercentrics|trustarc|quantcast|consentmanager|sp_message/i.test((f.src || '') + ' ' + (f.id || '') + ' ' + (f.title || ''))) return 'consent frame';
    }
    for (const e of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(e);
      if (cs.position !== 'fixed' && cs.position !== 'sticky' && e.tagName !== 'DIALOG') continue;
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
      const r = e.getBoundingClientRect();
      if (area(r) >= big && box.test((e.innerText || '').slice(0, 3000))) return 'consent box';
    }
    return null;
  }, BOXWORDS.source).catch(() => null);
}

/** The site's own push or newsletter prompt ("Iscriviti per le notifiche push"), not consent. */
export const PROMPTBOX = /notific|push|newsletter|benachrichtig|alertes?|avisos|abonnieren sie|iscriviti/i;
export const NOTNOW = /^\s*(no,? (thanks|thank you|grazie|gracias|merci|danke|obrigado)|not now|maybe later|later|nein,? danke|non merci|plus tard|ahora no|más tarde|non ora|più tardi|agora não|mais tarde|nicht jetzt|später|block|blocca|bloquer|bloquear|blockieren)\s*$/i;

/** Dismiss a site's own push or newsletter prompt, if one is showing. Returns the button text. */
export async function dismissPrompts(page) {
  for (const f of page.frames()) {
    const r = await f.evaluate(([box, no]) => {
      const B = new RegExp(box, 'i'), N = new RegExp(no, 'i');
      for (const b of document.querySelectorAll('button, [role=button], a[role=button], a[href="#"]')) {
        const t = (b.innerText || b.getAttribute('aria-label') || '').trim();
        const r = b.getBoundingClientRect();
        if (!t || t.length > 30 || !N.test(t) || !r.width || !r.height) continue;
        for (let e = b.parentElement, i = 0; e && i < 6; e = e.parentElement, i++) {
          if (B.test((e.innerText || '').slice(0, 600))) { b.click(); return t; }
        }
      }
      return null;
    }, [PROMPTBOX.source, NOTNOW.source]).catch(() => null);
    if (r) return r;
  }
  return null;
}

/**
 * Reject if possible, else (no pay option) accept. Returns
 * { outcome: 'rejected'|'accepted'|'none'|'pay-wall'|'wall-left', clicked?: string[] }.
 */
export async function handleConsent(page, wait = (ms) => page.waitForTimeout(ms)) {
  const clicked = [];
  let triedManage = false;
  for (let step = 0; step < 3; step++) {
    const seen = await eachFrame(page, 'read');
    if (!seen) break;
    const d = decide(seen.r, triedManage);
    if (d === 'pay-wall') return { outcome: 'pay-wall', clicked };
    if (d === 'none') break;
    if (d === 'manage') {
      // Second level: reject there, or save with nothing switched on.
      const m = await seen.frame.evaluate(inFrame, ['manage', SRC]).catch(() => null);
      triedManage = true;
      if (!m) continue;
      clicked.push(m);
      await wait(1200);
      const r = (await eachFrame(page, 'reject')) ?? (await eachFrame(page, 'save'));
      if (r) { clicked.push(r.r); await wait(1500); return (await wallLeft(page)) ? { outcome: 'wall-left', clicked } : { outcome: 'rejected', clicked }; }
      // Manage led nowhere: fall back to the first level's accept, unless it sells a way out.
      continue;
    }
    const r = await seen.frame.evaluate(inFrame, [d, SRC]).catch(() => null);
    if (!r) break;
    clicked.push(r);
    await wait(1500);
    if (!(await wallLeft(page))) return { outcome: d === 'reject' ? 'rejected' : 'accepted', clicked };
  }
  const left = await wallLeft(page);
  if (left) return { outcome: 'wall-left', clicked, left };
  return { outcome: clicked.length ? 'accepted' : 'none', clicked };
}
