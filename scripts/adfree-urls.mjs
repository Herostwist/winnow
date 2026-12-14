#!/usr/bin/env node
// Builds the ad-free corpus URL list (round 6): pages from sites that carry no advertising at
// all, chosen because their content contains the disclosure words ("Sponsored", "Anzeige",
// "広告", "إعلان"…). On these pages every hide is wrong by construction.
//
//   node scripts/adfree-urls.mjs            → audit/adfree/all.txt, train.txt, test.txt
//
// Sources: Wikimedia projects in many languages (articles and search results found with each
// language's label words), Wiktionary entries for the words, Hacker News search and stories,
// GitHub READMEs, release notes and sponsor pages, arXiv, Project Gutenberg, PyPI, the RFC
// index, government sites' search, sponsor/donor pages of open-source projects and charities,
// MDN, and an ad-free search engine. Only public read-only APIs are queried, with a generic
// client name; nothing about the user is sent. The split is by registrable domain (hash).
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const UA = 'corpus-builder/0.1 (research; contact via repository)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function json(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429) {
        await sleep(5000);
        continue;
      }
      if (!r.ok) return null;
      return await r.json();
    } catch {
      await sleep(1000);
    }
  }
  return null;
}
async function text(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    return r.ok ? await r.text() : null;
  } catch {
    return null;
  }
}

// Label words and look-alikes per language (what a page in that language would contain).
const WORDS = {
  en: ['sponsored', 'advertisement', 'promoted', 'advertorial', 'sponsored content', 'ad', 'paid content', 'partner content'],
  de: ['Anzeige', 'Werbung', 'gesponsert', 'Werbeanzeige', 'Sponsor', 'Reklame'],
  fr: ['publicité', 'sponsorisé', 'annonce', 'contenu sponsorisé', 'publireportage', 'parrainage'],
  es: ['publicidad', 'patrocinado', 'anuncio', 'contenido patrocinado', 'patrocinio'],
  it: ['pubblicità', 'sponsorizzato', 'annuncio', 'contenuto sponsorizzato', 'sponsorizzazione'],
  pt: ['publicidade', 'patrocinado', 'anúncio', 'conteúdo patrocinado', 'patrocínio'],
  nl: ['advertentie', 'gesponsord', 'reclame', 'sponsoring'],
  pl: ['reklama', 'sponsorowany', 'ogłoszenie', 'artykuł sponsorowany', 'sponsor'],
  sv: ['annons', 'sponsrad', 'reklam', 'sponsring'],
  da: ['annonce', 'sponsoreret', 'reklame'],
  no: ['annonse', 'sponset', 'reklame'],
  fi: ['mainos', 'sponsoroitu', 'mainonta'],
  cs: ['reklama', 'sponzorováno', 'inzerát'],
  tr: ['reklam', 'sponsorlu', 'ilan', 'ad'],
  ru: ['реклама', 'спонсор', 'объявление'],
  uk: ['реклама', 'спонсор', 'оголошення'],
  ja: ['広告', 'スポンサー', 'PR', 'プロモーション'],
  zh: ['广告', '赞助', '推广'],
  ko: ['광고', '스폰서', '협찬'],
  ar: ['إعلان', 'ممول', 'رعاية'],
  he: ['פרסומת', 'ממומן'],
  hu: ['hirdetés', 'szponzorált', 'reklám'],
  ro: ['publicitate', 'sponsorizat', 'reclamă'],
  el: ['διαφήμιση', 'χορηγία'],
  id: ['iklan', 'bersponsor', 'sponsor'],
  vi: ['quảng cáo', 'tài trợ'],
  th: ['โฆษณา', 'สปอนเซอร์'],
};
const WIKI_LANG = { no: 'no' };

const out = []; // { url, src }
const add = (url, src) => out.push({ url, src });

// 1. Wikimedia: search result pages (the query word is highlighted in every result) and the
//    articles they list, per language, on Wikipedia and a sister project.
for (const [lang, words] of Object.entries(WORDS)) {
  const wl = WIKI_LANG[lang] ?? lang;
  for (const w of words) {
    add(`https://${wl}.wikipedia.org/w/index.php?search=${encodeURIComponent(w)}&fulltext=1&ns0=1`, 'wikipedia-search');
    const r = await json(`https://${wl}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(w)}&srlimit=22&format=json`);
    for (const s of r?.query?.search ?? []) add(`https://${wl}.wikipedia.org/wiki/${encodeURIComponent(s.title.replace(/ /g, '_'))}`, 'wikipedia');
    await sleep(150);
  }
  // Wiktionary: the words' own entries in this language's edition and in English.
  for (const w of words) add(`https://${wl}.wiktionary.org/wiki/${encodeURIComponent(w)}`, 'wiktionary');
  for (const w of words.slice(0, 3)) add(`https://en.wiktionary.org/wiki/${encodeURIComponent(w)}`, 'wiktionary');
  // Sister projects with old texts and travel guides (search pages).
  add(`https://${wl}.wikisource.org/w/index.php?search=${encodeURIComponent(words[0])}&fulltext=1`, 'wikisource-search');
  add(`https://${wl}.wikivoyage.org/w/index.php?search=${encodeURIComponent(words[0])}&fulltext=1`, 'wikivoyage-search');
}
// Loanwords and the English words, which pages in every language use too ("Sponsor", "PR", "Ad").
for (const lang of Object.keys(WORDS)) {
  const wl = WIKI_LANG[lang] ?? lang;
  for (const w of ['sponsor', 'PR', 'AD', 'promotion']) {
    const r = await json(`https://${wl}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(w)}&srlimit=8&format=json`);
    for (const x of r?.query?.search ?? []) add(`https://${wl}.wikipedia.org/wiki/${encodeURIComponent(x.title.replace(/ /g, '_'))}`, 'wikipedia');
    await sleep(120);
  }
}
// Every label word's own English Wiktionary entry (most exist: "anzeige", "広告", "sponsorlu").
const { LABEL_WORDS } = await import('../src/shared/labels.ts');
for (const w of LABEL_WORDS) if (!/\s/.test(w)) add(`https://en.wiktionary.org/wiki/${encodeURIComponent(w)}`, 'wiktionary');
for (const w of ['Advertisement', 'Werbung', 'Publicité', 'Billboard', '広告', 'Advertising posters']) add(`https://commons.wikimedia.org/w/index.php?search=${encodeURIComponent(w)}&title=Special:MediaSearch&type=image`, 'commons');
for (const w of ['advertising', 'sponsored', 'advertisement']) {
  add(`https://en.wikiquote.org/w/index.php?search=${w}&fulltext=1`, 'wikiquote');
  add(`https://en.wikibooks.org/w/index.php?search=${w}&fulltext=1`, 'wikibooks');
  add(`https://wiki.openstreetmap.org/w/index.php?search=${w}&fulltext=1`, 'osm-wiki');
}

// 2. Hacker News: search for the words (highlighted in titles) and the stories found.
for (const w of ['sponsored', 'promoted', 'advertisement', 'ad', 'ads', 'advertising', 'sponsor', 'adtech', 'adblock', 'anzeige', 'native ads', 'paid content', 'sponsored content', 'promoted tweets', 'google ads', 'ad blocker', 'advertorial', 'billboard', 'ad network', 'malvertising']) {
  add(`https://hn.algolia.com/?q=${encodeURIComponent(w)}`, 'hn-search');
  const r = await json(`https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(w)}&tags=story&hitsPerPage=8`);
  for (const h of r?.hits ?? []) add(`https://news.ycombinator.com/item?id=${h.objectID}`, 'hn-item');
}

// 3. GitHub (no ads): READMEs of projects with sponsor sections, their release notes (funding
//    credits), issue searches for the words, and sponsor profiles.
const gh = await json('https://api.github.com/search/repositories?q=sponsors+in:readme+stars:>5000&sort=stars&per_page=60');
const repos = (gh?.items ?? []).map((x) => x.full_name);
for (const r of repos) add(`https://github.com/${r}`, 'github-readme');
for (const r of repos.slice(0, 30)) add(`https://github.com/${r}/releases`, 'github-releases');
for (const r of repos.slice(0, 20)) add(`https://github.com/${r}/issues?q=sponsored`, 'github-issues');
const ghAds = await json('https://api.github.com/search/repositories?q=ads+OR+advertising+OR+adblock&sort=stars&per_page=40');
for (const x of ghAds?.items ?? []) add(`https://github.com/${x.full_name}`, 'github-readme');
for (const u of ['sindresorhus', 'tj', 'yyx990803', 'antfu', 'ljharb', 'feross', 'wooorm', 'isaacs', 'mitchellh', 'matklad', 'kentcdodds', 'gaearon', 'Rich-Harris', 'egoist', 'posva', 'patak-dev', 'sapphi-red', 'chenglou', 'jaredpalmer', 'zkat'])
  add(`https://github.com/sponsors/${u}`, 'github-sponsors');

// 4. Science, books, standards, packages.
for (const w of ['advertising', 'sponsored search', 'online advertisement', 'ad auction', 'native advertising', 'ad blocking', 'promoted content', 'click fraud']) {
  const xml = await text(`https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(`"${w}"`)}&max_results=8`);
  for (const m of (xml ?? '').matchAll(/<id>http:\/\/arxiv\.org\/abs\/([^<]+)<\/id>/g)) add(`https://arxiv.org/abs/${m[1]}`, 'arxiv');
  add(`https://arxiv.org/a/search?query=${encodeURIComponent(w)}`, 'arxiv-search');
  await sleep(3000);
}
for (const w of ['advertisement', 'advertising', 'sponsor', 'publicité', 'Anzeige', 'reklama', 'publicidad', 'pubblicità']) add(`https://www.gutenberg.org/ebooks/search/?query=${encodeURIComponent(w)}`, 'gutenberg-search');
for (const id of [1342, 84, 11, 1661, 2701, 98, 174, 345, 76, 1952, 2542, 5200, 16328, 1080, 1260, 158, 205, 768, 120, 4300]) add(`https://www.gutenberg.org/ebooks/${id}`, 'gutenberg');
for (const w of ['ads', 'advertising', 'adblock', 'sponsor', 'promoted', 'advertisement']) add(`https://pypi.org/search/?q=${w}`, 'pypi-search');
for (const p of ['google-ads', 'facebook-business', 'adblockparser', 'python-amazon-sp-api', 'bingads', 'twitter-ads', 'adtk', 'pubmatic', 'adspy', 'adsense']) add(`https://pypi.org/project/${p}/`, 'pypi');
for (const p of ['adblock', 'ads', 'google-ads-api', 'react-adsense', 'ad-block', 'is-ad', 'promoted', 'sponsor']) add(`https://www.npmjs.com/package/${p}`, 'npm');
for (const w of ['advertisement', 'sponsored', 'advertising', 'promotion']) add(`https://www.rfc-editor.org/search/rfc_search_detail.php?title=${w}&page=All`, 'rfc');
for (const n of [4271, 2328, 5340, 4861, 3376, 2236, 3810, 6762, 4760, 4364]) add(`https://www.rfc-editor.org/rfc/rfc${n}.html`, 'rfc');
for (const w of ['advertising', 'ads', 'sponsored']) add(`https://developer.mozilla.org/en-US/search?q=${w}`, 'mdn-search');
for (const p of ['docs/Web/HTML/Element/ins', 'docs/Web/Privacy/Guides/Third-party_cookies', 'docs/Web/API/Attribution_Reporting_API', 'docs/Web/API/Topics_API', 'docs/Web/API/Protected_Audience_API', 'docs/Web/HTML/Attributes/rel', 'docs/Web/HTML/Element/iframe', 'docs/Web/HTTP/Headers/Permissions-Policy'])
  add(`https://developer.mozilla.org/en-US/${p}`, 'mdn');
for (const w of ['sponsored', 'advertisement', 'promoted', 'ad', 'anzeige']) add(`https://search.marginalia.nu/search?query=${encodeURIComponent(w)}`, 'marginalia');

// 5. Government (search for the words in their language) and sponsor/donor pages.
const GOV = [
  ['https://www.gov.uk/search/all?keywords=', ['advertising', 'sponsored', 'advertisement', 'sponsor licence']],
  ['https://www.canada.ca/en/sr/srb.html?q=', ['advertising', 'sponsored']],
  ['https://www.service-public.fr/particuliers/recherche?keyword=', ['publicité', 'annonce']],
  ['https://www.bundesregierung.de/breg-de/suche?query=', ['Werbung', 'Anzeige']],
  ['https://www.rijksoverheid.nl/zoeken?trefwoord=', ['reclame', 'advertentie']],
  ['https://www.gov.pl/web/gov/szukaj?query=', ['reklama']],
  ['https://www.regeringen.se/sok/?query=', ['reklam', 'annons']],
  ['https://www.usa.gov/search?query=', ['advertising', 'sponsored']],
  ['https://www.australia.gov.au/search?query=', ['advertising']],
  ['https://www.govt.nz/search?query=', ['advertising']],
  ['https://eur-lex.europa.eu/search.html?text=', ['advertising', 'sponsored']],
];
for (const [base, ws] of GOV) for (const w of ws) add(base + encodeURIComponent(w), 'gov-search');
for (const u of [
  'https://www.gov.uk/government/organisations/advertising-standards-authority', 'https://www.ftc.gov/business-guidance/advertising-marketing',
  'https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking', 'https://www.asa.org.uk/codes-and-rulings/advertising-codes.html',
  'https://www.python.org/psf/sponsors/', 'https://www.python.org/psf/sponsorship/', 'https://foundation.rust-lang.org/members/', 'https://www.apache.org/foundation/thanks.html',
  'https://www.apache.org/foundation/sponsorship.html', 'https://fund.blender.org/', 'https://www.linuxfoundation.org/about/members', 'https://wikimediafoundation.org/support/',
  'https://www.eff.org/thanks', 'https://opencollective.com/webpack', 'https://opencollective.com/babel', 'https://opencollective.com/vuejs', 'https://opencollective.com/eslint',
  'https://opencollective.com/core-js', 'https://opencollective.com/mochajs', 'https://opencollective.com/rollup', 'https://opencollective.com/vitest', 'https://opencollective.com/curl',
  'https://eslint.org/sponsors/', 'https://webpack.js.org/', 'https://vuejs.org/sponsor/', 'https://www.djangoproject.com/fundraising/', 'https://palletsprojects.com/donate',
  'https://www.kernel.org/', 'https://www.postgresql.org/about/sponsors/', 'https://www.freebsd.org/donations/', 'https://www.debian.org/donations', 'https://www.gnome.org/support-gnome/',
  'https://kde.org/community/donations/', 'https://www.mozilla.org/en-US/foundation/', 'https://archive.org/donate', 'https://www.openstreetmap.org/about', 'https://osmfoundation.org/wiki/Corporate_Members',
  'https://www.w3.org/Consortium/Member/List', 'https://www.w3.org/community/web-adv/', 'https://www.ietf.org/about/support/', 'https://letsencrypt.org/sponsors/', 'https://www.isrg.org/sponsors/',
  'https://www.redcross.org/donations/ways-to-donate/corporate-giving.html', 'https://www.msf.org/', 'https://www.oxfam.org/en', 'https://www.unicef.org/partnerships',
]) add(u, 'sponsors-gov');

// 6. Libraries, archives and museums (collections of historical advertisements), ad-free
//    documentation about advertising products (tables full of "Ad", "Ad group", "Sponsored"),
//    and ad-free forums.
for (const [base, ws] of [
  ['https://www.loc.gov/search/?q=', ['advertisement', 'sponsored', 'advertising posters']],
  ['https://www.europeana.eu/en/search?query=', ['advertising', 'Werbung', 'publicité', 'reklama']],
  ['https://dp.la/search?q=', ['advertisement', 'advertising']],
  ['https://collections.si.edu/search/results.htm?q=', ['advertisement', 'advertising']],
  ['https://gallica.bnf.fr/services/engine/search/sru?operation=searchRetrieve&query=', ['publicit%C3%A9']],
  ['https://www.deutsche-digitale-bibliothek.de/searchresults?query=', ['Werbung', 'Anzeige', 'Reklame']],
  ['https://polona.pl/search/?query=', ['reklama']],
  ['https://www.delpher.nl/nl/tijdschriften/results?query=', ['advertentie', 'reclame']],
  ['https://ndlsearch.ndl.go.jp/search?cs=bib&keyword=', ['広告']],
  ['https://trove.nla.gov.au/search/category/newspapers?keyword=', ['advertisement']],
  ['https://archive.org/search?query=', ['advertisement', 'sponsored']],
  ['https://www.vam.ac.uk/search?q=', ['advertising poster']],
  ['https://www.rijksmuseum.nl/en/search?q=', ['advertentie', 'reclame']],
  ['https://discuss.python.org/search?q=', ['sponsored', 'advertisement', 'promoted']],
  ['https://users.rust-lang.org/search?q=', ['sponsored', 'ads']],
  ['https://meta.discourse.org/search?q=', ['ads', 'sponsored', 'advertising']],
  ['https://community.home-assistant.io/search?q=', ['advertisement', 'ads']],
  ['https://forum.obsidian.md/search?q=', ['sponsored']],
  ['https://discourse.mozilla.org/search?q=', ['ads', 'sponsored']],
  ['https://lobste.rs/search?q=', ['sponsored', 'advertising', 'ads']],
  ['https://lwn.net/Search/DoTextSearch?words=', ['advertising']],
  ['https://docs.prebid.org/search.html?q=', ['ad unit']],
]) for (const w of ws) add(base + (base.includes('sru?') ? w : encodeURIComponent(w)), 'library-docs-forum');
for (const u of [
  'https://developers.google.com/google-ads/api/docs/start', 'https://developers.google.com/google-ads/api/fields/v18/ad_group_ad', 'https://developers.google.com/google-ads/api/docs/concepts/entity-hierarchy',
  'https://developers.google.com/google-ads/api/reference/rpc/v18/AdTypeEnum.AdType', 'https://developers.google.com/ad-manager/api/start', 'https://developers.google.com/publisher-tag/guides/get-started',
  'https://developers.google.com/publisher-tag/reference', 'https://developers.google.com/admob/android/quick-start', 'https://developers.google.com/interactive-media-ads/docs/sdks/html5/client-side',
  'https://learn.microsoft.com/en-us/advertising/guides/', 'https://learn.microsoft.com/en-us/advertising/campaign-management-service/ad', 'https://learn.microsoft.com/en-us/advertising/guides/entity-hierarchy-limits',
  'https://developers.facebook.com/docs/marketing-api/', 'https://developers.facebook.com/docs/marketing-api/reference/adgroup', 'https://developers.facebook.com/docs/marketing-api/reference/ad-campaign-group',
  'https://advertising.amazon.com/API/docs/en-us/sponsored-products/2-0/openapi', 'https://advertising.amazon.com/API/docs/en-us/guides/sponsored-products/overview',
  'https://docs.prebid.org/overview/intro.html', 'https://docs.prebid.org/dev-docs/adunit-reference.html', 'https://docs.prebid.org/dev-docs/publisher-api-reference.html',
  'https://iabtechlab.com/standards/openrtb/', 'https://iabtechlab.com/ads-txt/', 'https://iabtechlab.com/standards/vast/', 'https://github.com/InteractiveAdvertisingBureau/openrtb2.x/blob/main/2.6.md',
  'https://github.com/InteractiveAdvertisingBureau/adstxt/blob/main/README.md', 'https://github.com/prebid/Prebid.js', 'https://github.com/gorhill/uBlock', 'https://github.com/AdguardTeam/AdguardFilters',
  'https://developer.chrome.com/docs/privacy-sandbox/', 'https://privacysandbox.google.com/private-advertising/protected-audience', 'https://wicg.github.io/turtledove/', 'https://patcg.github.io/',
  'https://www.w3.org/TR/', 'https://html.spec.whatwg.org/multipage/iframe-embed-object.html', 'https://datatracker.ietf.org/doc/search?name=advert&activedrafts=on&rfcs=on',
  'https://docs.python.org/3/library/http.cookies.html', 'https://doc.rust-lang.org/book/', 'https://kubernetes.io/docs/concepts/services-networking/service/', 'https://react.dev/reference/react',
  'https://svelte.dev/docs', 'https://nodejs.org/en/about/', 'https://go.dev/doc/', 'https://www.typescriptlang.org/docs/', 'https://tc39.es/ecma262/',
  'https://www.mit.edu/', 'https://www.ox.ac.uk/', 'https://www.cam.ac.uk/', 'https://www.ethz.ch/en.html', 'https://www.uni-heidelberg.de/de', 'https://www.u-tokyo.ac.jp/ja/index.html',
  'https://www.sorbonne-universite.fr/', 'https://www.uva.nl/', 'https://www.uj.edu.pl/', 'https://www.ub.edu/web/portal/ca/', 'https://www.unimi.it/it', 'https://www.usp.br/',
  'https://ocw.mit.edu/search/?q=advertising', 'https://www.coursera.org/search?query=advertising', 'https://www.khanacademy.org/search?page_search_query=advertising',
]) add(u, 'docs-uni');

// De-duplicate, then split by registrable domain (last two labels; three for co.uk-style).
const seen = new Set();
const rows = out.filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true)));
const domain = (u) => {
  const h = new URL(u).hostname.replace(/^www\./, '');
  const p = h.split('.');
  return p.slice(/^(co|com|org|gov|ac|net)$/.test(p[p.length - 2] ?? '') && p.length > 2 ? -3 : -2).join('.');
};
// Wikimedia language editions are one site each in practice (same software, different
// language communities); they are split by host so both halves hold several languages.
const unit = (u) => {
  const h = new URL(u).hostname;
  return /\.(wikipedia|wiktionary|wikisource|wikivoyage|wikiquote|wikibooks)\.org$/.test(h) ? h : domain(u);
};
const testSide = (k) => createHash('sha1').update(k).digest()[0] % 2 === 1;
const train = rows.filter((r) => !testSide(unit(r.url)));
const test = rows.filter((r) => testSide(unit(r.url)));
await mkdir('audit/adfree', { recursive: true });
const fmt = (rs) => rs.map((r) => r.url).join('\n') + '\n';
await writeFile('audit/adfree/all.txt', fmt(rows));
await writeFile('audit/adfree/train.txt', fmt(train));
await writeFile('audit/adfree/test.txt', fmt(test));
const bySrc = {};
for (const r of rows) bySrc[r.src] = (bySrc[r.src] ?? 0) + 1;
console.log(rows.length, 'urls;', train.length, 'train,', test.length, 'test');
console.log(bySrc);
