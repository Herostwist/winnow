/**
 * Disclosure labels: the short words sites put on paid placements ("Sponsored", "Anzeige").
 *
 * A label is a *feature*, never a decision by itself (see policy.ts). Words are split in two:
 *
 *  - STRONG words exist almost only to disclose paid placement: "Sponsored", "Promoted",
 *    "Advertisement", "Anzeige", "Gesponsert", "広告"…
 *  - WEAK words are ordinary vocabulary that sometimes acts as a label: "Promotion",
 *    "Advertising" (a group name, a footer link), "annonce" (French: notice), "anuncio",
 *    "reklama", "Werbung", "around the web". A weak label only counts together with
 *    independent off-site evidence.
 *
 * Matching is on short, isolated text such as a badge or a meta line ("Acme · Sponsored").
 */

export type LabelStrength = 'strong' | 'weak';

export interface LabelMatch {
  text: string;
  strength: LabelStrength;
}

const STRONG_WORDS = [
  'ad', 'ads', 'advert', 'adverts', 'advertisement', 'advertisements', 'advertorial',
  'sponsored', 'sponsored content', 'sponsored link', 'sponsored links', 'sponsored post', 'sponsored posts', 'sponsored result', 'sponsored results',
  'sponsored products', 'sponsored product', 'sponsored listing', 'sponsored listings', 'sponsored stories', 'sponsored story', 'sponsored ad',
  'promoted', 'promoted post', 'promoted content', 'promoted stories', 'promoted listing', 'promoted tweet',
  'paid content', 'paid post', 'paid partnership', 'paid promotion', 'partner content', 'sponsor content', 'adchoices', 'ad choices',
  // de, fr, es/pt, it, nl, pl, sv, ja, zh, ko, ar
  'anzeige', 'anzeigen', 'gesponsert', 'publicité', 'publicite', 'sponsorisé', 'sponsorise', 'contenu sponsorisé',
  'publicidad', 'patrocinado', 'patrocinada', 'publicidade', 'pubblicità', 'sponsorizzato', 'sponsorizzata',
  'advertentie', 'gesponsord', 'sponsorowane', 'sponsrad', 'contenuto sponsorizzato', 'contenido patrocinado', 'conteúdo patrocinado', 'publireportage',
  'materiał promocyjny', 'materiały promocyjne', 'materiał sponsorowany', 'artykuł sponsorowany', 'treść sponsorowana', 'współpraca reklamowa',
  'materiał partnera', 'materiały partnera', 'artykuł partnera', 'sponsrat', 'sponsrat innehåll', 'betalt samarbete',
  '広告', 'スポンサー', '广告', '廣告', '赞助', '贊助', '광고', '스폰서', 'إعلان', 'ممول',
  // round 5: more of the same words in the languages Winnow is measured on, and their neighbours
  'contenu partenaire', 'contenu sponsorisé', 'contenus sponsorisés', 'publi-rédactionnel', 'publirédactionnel', 'publi-information',
  'contenido patrocinado', 'contenido promocionado', 'patrocinados', 'patrocinadas', 'publirreportaje',
  'pubblicità', 'contenuto sponsorizzato', 'contenuti sponsorizzati', 'sponsorizzati', 'pubbliredazionale', 'informazione pubblicitaria', 'contenuto pubblicitario',
  'gesponsorde inhoud', 'gesponsorde content', 'gesponsorde links', 'partnerbijdrage', 'partnercontent',
  'gesponserter inhalt', 'gesponserte inhalte', 'anzeigen', 'werbeanzeige', 'sponsored by',
  'treść sponsorowana', 'artykuł reklamowy', 'materiał reklamowy', 'artykuł sponsorowany', 'wpis sponsorowany', 'sponsorowany', 'sponsorowana',
  'conteúdo patrocinado', 'patrocinados', 'conteúdo de marca', 'publieditorial',
  'sponsorlu', 'sponset', 'sponsoreret', 'sponsoroitu', 'sponzorováno', 'sponzorované',
  'スポンサーリンク', 'プロモーション広告', '広告・pr', 'pr広告',
];

const WEAK_WORDS = [
  'advertising', 'promotion', 'promotions', 'promo', 'presented by', 'recommended by', 'around the web', 'from around the web',
  'from our partners', 'from the web', 'you may like', 'you may also like', 'you might like', 'you might also like', 'partner offers', 'offers from our partners',
  'werbung', 'annonce', 'annonces', 'anuncio', 'anuncios', 'annuncio', 'annunci', 'reklama', 'reklame', 'reklam', 'annons', 'annonse', 'mainos',
  'treść zewnętrzna',
  'реклама', 'спонсорский', 'プロモーション', '推广',
];

/** Every label word, in a fixed order (the gate model's word ids, content/gate.ts). */
export const LABEL_WORDS: readonly string[] = [...new Set([...STRONG_WORDS, ...WEAK_WORDS])];

const STRONG = new Set(STRONG_WORDS);

/**
 * A cheap first test for the early pass (round 9, F10): could this short text be a strong
 * disclosure label? A strong word standing as a word. No language rules, no styles: what it
 * lets through is decided by discovery and the policy as before; what it stops costs nothing.
 */
const STRONG_ANYWHERE = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${[...STRONG_WORDS].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?=$|[^\\p{L}\\p{N}])`, 'iu');
/** The same words without word edges or case rules: what lets most texts go at once (round 10, F10). */
const STRONG_STEMS = new RegExp([...STRONG_WORDS].map((w) => w.toLowerCase()).filter((w, _i, all) => !all.some((o) => o !== w && w.includes(o))).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'));
/** Answers for texts already seen: a page is walked as it arrives, so most texts come round again. */
const seenTexts = new Map<string, boolean>();
export function mayBeStrongLabel(text: string): boolean {
  let hit = seenTexts.get(text);
  if (hit === undefined) {
    // Case folding outside lower-casing (the Turkish dotted I, the long s) goes the long way.
    hit = (STRONG_STEMS.test(text.toLowerCase()) || /[\u0130\u0131\u017f\u212a]/.test(text)) && STRONG_ANYWHERE.test(text);
    if (seenTexts.size >= 4000) seenTexts.clear();
    seenTexts.set(text, hit);
  }
  return hit;
}
const WEAK = new Set(WEAK_WORDS);
/**
 * Disclosure phrases that begin a longer label. A noun-like disclosure ("Advertisement",
 * "Anzeige", "Sponsor content", "Paid for") may run on ("Advertisement · continue reading
 * below", "Sponsor content created with SCUF"); "Advertisement"/"Anzeige" only after a separator or
 * a word that continues the notice ("Anzeige erstatten", to report a crime, is no label). An adjective ("Sponsored", "Promoted") is a
 * disclosure only alone, with "by …", or before a word for what is paid for ("Sponsored
 * links", "Promoted stories"): "Sponsored expeditions" titles a section of an encyclopedia
 * article, "Sponsored walk" a charity event.
 */
const STRONG_PREFIX =
  /^(?:(?:advertisement|anzeige)(?=\s*$|\s*[·•|–—:\-]|\s+(?:continue|scroll|story|article|content|von|by|weiter|artikel)\b)|(?:sponsor content|paid for)\b|ads?\s+(?:by|via)\s+\S|(?:sponsored|promoted|gesponsert|sponsorisé|patrocinado)(?:$|\s+(?:by|von|par|por)\b|\s+(?:content|links?|listings?|products?|posts?|stor(?:y|ies)|results?|ads?|articles?|offers?|deals?|items?|videos?|search(?:es)?|brands?|partners?|picks?|feature|message|placement|advertisements?|adverts?|inhalte?|contenu|contenido)\b))/i;
const WEAK_PREFIX = /^(presented|brought to you|in partnership|powered)\s+(by|with)\b/i;

/** Sentence-length disclosures (affiliate / partnership notices). Always weak. */
const DISCLOSURE_SENTENCE =
  /\b(?:(?:we|i|they|[a-z]+ (?:may|might|could|will)) (?:may |might |could )?(?:earn|receive|get) (?:a |an )?(?:small |affiliate )?(?:commission|fee|share)|affiliate links?|contains? affiliate|paid partnership|in (?:paid )?partnership with|this (?:post|article|content|page) (?:is|was) (?:sponsored|paid for|supported) by|sponsored content from)\b/i;

/** Return a weak 'affiliate disclosure' match if `text` (≤ 200 chars) is an affiliate/partnership notice. */
export function matchDisclosureSentence(text: string): string | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length < 12 || t.length > 200) return null;
  return DISCLOSURE_SENTENCE.test(t) ? 'affiliate disclosure' : null;
}

/** Undo letter-spacing obfuscation: "S p o n s o r e d" → "Sponsored". */
function despace(t: string): string {
  const parts = t.split(' ');
  return parts.length >= 4 && parts.every((p) => p.length === 1) ? parts.join('') : t;
}

/**
 * Japanese pages mark paid placements "PR" (also 【PR】, ［PR］). Elsewhere two letters "PR"
 * mean public relations, a press office or a personal record, so it counts only on a page
 * whose language is Japanese (set once by the content script).
 */
let japanesePage = false;
export function setPageLanguage(lang: string): void {
  japanesePage = /^ja\b/i.test(lang.trim());
}

/**
 * Classify short, isolated text as a disclosure label. `lang` is the language of the text's
 * own part of the page (its nearest `lang` attribute) when that differs from the page's: a
 * Japanese section of a mixed page marks its paid cards "PR" too.
 */
export function classifyLabel(text: string, lang?: string): LabelMatch | null {
  const t = despace(text.replace(/\s+/g, ' ').trim());
  if (!t || t.length > 48) return null;
  const parts = t.split(/\s*[·•|–—:/・]\s*|\s+-\s+/);
  const norm = [t, ...parts].map((raw) => raw.toLowerCase().replace(/^[\s([{"'‹«【［（「]+|[\s)\]}"'›»!.,:;】］）」]+$/g, '')).filter(Boolean);
  for (const p of norm) if (STRONG.has(p)) return { text: p, strength: 'strong' };
  if (lang ? /^ja\b/i.test(lang.trim()) : japanesePage) for (const p of norm) if (p === 'pr') return { text: 'pr', strength: 'strong' };
  for (const p of norm) if (STRONG_PREFIX.test(p) && p.length <= 40) return { text: p, strength: 'strong' };
  for (const p of norm) if (WEAK.has(p)) return { text: p, strength: 'weak' };
  for (const p of norm) if (WEAK_PREFIX.test(p) && p.length <= 40) return { text: p, strength: 'weak' };
  return null;
}

/**
 * A heading is a label only when it is nothing but one disclosure word ("Sponsored",
 * "Anzeige", "広告"). A heading with more ("Sponsored content" over a media kit's price list,
 * "Sponsored by fantastic people" on a project's donor page) titles content about sponsorship.
 */
export function bareLabel(text: string): boolean {
  const t = despace(text.replace(/\s+/g, ' ').trim()).toLowerCase().replace(/^[\s([{"'‹«【［（「]+|[\s)\]}"'›»!.,:;】］）」]+$/g, '');
  return !!t && !/\s/.test(t) && classifyLabel(t)?.strength === 'strong';
}

/** Back-compat helper: the normalised label text, or null. */
export function matchLabel(text: string): string | null {
  return classifyLabel(text)?.text ?? null;
}

/** Round 7: the accessible name or text of an ad-information control ("About our ads", "Why this ad?", AdChoices). */
export const AD_INFO_NAME = /^(?:about (?:our|these|this|the) ads?|why (?:this|am i seeing this) ad\??|ad ?choices|ad info(?:rmation)?|about this advert(?:isement)?|warum sehe ich diese werbung\??|infos? zur werbung|pourquoi cette (?:annonce|pub(?:licité)?)\s*\??|¿?por qué (?:veo )?este anuncio\??|perché vedo questo annuncio\??)$/i;
/** Round 7: an accessible name (aria-label or title, never visible text) pairing an ad word with information or feedback. */
const AD_WORD_ARIA = String.raw`(?:(?<!\p{L})(?:ad|ads|advert|advertisement|advertising|sponsored|werbung|anzeige|gesponsert|publicité|sponsorisé|anuncio|patrocinado|annuncio|sponsorizzato|advertentie|gesponsord|reklama|sponsorowane)(?!\p{L})|スポンサー|広告|广告|赞助|광고|스폰서)`;
const INFO_WORD_ARIA = String.raw`(?:(?<!\p{L})(?:info|information|feedback|choices|settings|preferences|einstellungen|informationen|rückmeldung|informations|commentaires|información|comentarios|informazioni|opinione|informatie|informacje|opinia)(?!\p{L})|情報|フィードバック|反馈|信息|정보|피드백)`;
export const AD_INFO_ARIA = new RegExp(`${AD_WORD_ARIA}[^]{0,40}?${INFO_WORD_ARIA}|${INFO_WORD_ARIA}[^]{0,40}?${AD_WORD_ARIA}`, 'iu');

/** The line a slot's caption may run on with, and nothing else: "Article continues below this ad". */
const READ_ON =
  /(?:the |this )?(?:article|story|content|post|text) continues? (?:below|after)(?: (?:this|the))?(?: ad(?:vert(?:isement)?)?)?|continue reading(?: the (?:article|story))? below|scroll (?:down )?to continue(?: with content| reading)?|(?:la )?suite (?:de l.article )?après (?:la |cette )?(?:publicité|pub)|(?:der )?(?:artikel|text|beitrag) (?:geht|wird) (?:nach|unter) (?:der|dieser) (?:anzeige|werbung) (?:weiter|fortgesetzt)|(?:el artículo |la nota )?contin[uú]a después de (?:la|esta) publicidad|(?:l.articolo )?continua dopo (?:la|questa) pubblicità|continua após a publicidade|(?:het )?artikel gaat verder (?:onder|na) (?:de|deze) advertentie/giu;
/** Is `rest` (a slot's text without its label) empty apart from such a line? */
export function onlyReadOn(rest: string): boolean {
  return !/[\p{L}\p{N}]/u.test(rest.replace(/\s+/g, ' ').replace(READ_ON, ' '));
}
