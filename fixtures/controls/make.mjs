#!/usr/bin/env node
// Negative-control pages: reference works, dictionaries, documentation, API references, forums,
// rate cards, sports tables, settings and news about advertising, where "Ad", "Ads",
// "Sponsored", "Promoted", "Advertisement", "Anzeige", "Reklama", "広告", "PR" and friends are
// ordinary content. Nothing on these pages is an ad; Winnow must hide nothing
// (tests/e2e/controls.spec.ts). The pages carry the things that make a word look like a label
// elsewhere: links to other sites (references, GitHub, social), repeated cards, small chips,
// table rows, kickers. Regenerate with `node fixtures/controls/make.mjs`.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const P = '{{PORT}}';
const ext = (host, p = '/') => `http://${host}:${P}${p}`;
const CSS = `body{font:15px/1.5 system-ui,sans-serif;margin:0;color:#222}header,footer{padding:10px 24px;background:#f4f4f4}header nav a,footer a{margin-right:14px}
main{display:grid;grid-template-columns:1fr 280px;gap:24px;padding:16px 24px;max-width:1200px}main.one{display:block}
.chip{display:inline-block;font-size:11px;padding:2px 6px;border-radius:9px;background:#eef;color:#335;margin-right:6px}
.card{border:1px solid #ddd;border-radius:8px;padding:12px;margin:0 0 12px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:4px 8px;text-align:left}.ini{display:inline-grid;place-items:center;width:40px;height:40px;border-radius:50%;background:#468;color:#fff;font-weight:700}
.side{font-size:14px}.kicker{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#a33;text-decoration:none}code,pre{background:#f6f6f6}pre{padding:8px}`;

function page(name, title, lang, body, { one = false, site = 'Site' } = {}) {
  return [name, `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${title}</title><style>${CSS}</style></head><body>
<header><b>${site}</b> <nav><a href="/">Home</a><a href="/about">About</a><a href="/help">Help</a><a href="/search">Search</a></nav></header>
<main${one ? ' class="one"' : ''}>${body}</main>
<footer><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="${ext('social-net.test', '/site')}">Follow us</a></footer>
</body></html>`];
}
const K = (name, html, tag = 'div', extra = '') => `<${tag} gt="keep" gt-name="${name}"${extra}>${html}</${tag}>`;
const refs = (n, word) => `<h2>References</h2><ol>${Array.from({ length: n }, (_, i) => `<li><a href="${ext(`journal${i}.test`, `/paper/${i}`)}">“${word} and the reader, part ${i + 1}”</a>. <i>Journal of Media Studies</i> ${12 + i} (${1990 + i}). Retrieved ${3 + i} May 2024.</li>`).join('')}</ol>`;

const pages = [];

// ---------------------------------------------------------------- encyclopedias (8)
const ency = [
  ['ency-anno-domini', 'en', 'Anno Domini', 'AD', 'The terms <b>anno Domini</b> (<b>AD</b>) and <b>before Christ</b> (<b>BC</b>) are used when designating years in the Julian and Gregorian calendars.'],
  ['ency-advertising', 'en', 'Advertising', 'Advertisement', 'An <b>advertisement</b> (often shortened to <b>ad</b> or <b>advert</b>) is a paid message that promotes a product, service or idea.'],
  ['ency-native', 'en', 'Native advertising', 'Sponsored', 'Native ads are often labelled <i>Sponsored</i>, <i>Promoted</i> or <i>Paid post</i> so that readers can tell them from editorial content.'],
  ['ency-anzeige', 'de', 'Anzeige', 'Anzeige', 'Eine <b>Anzeige</b> ist eine Mitteilung an die Polizei oder die Staatsanwaltschaft, oder eine bezahlte Veröffentlichung in einer Zeitung.'],
  ['ency-koukoku', 'ja', '広告', '広告', '<b>広告</b>（こうこく）とは、商品やサービスを人々に知らせるための情報伝達活動である。'],
  ['ency-reklama', 'pl', 'Reklama', 'Reklama', '<b>Reklama</b> – informacja połączona z komunikatem perswazyjnym, zachęcająca do kupna towaru.'],
  ['ency-promotion', 'en', 'Promotion (marketing)', 'Promoted', 'A product is said to be <i>promoted</i> when the seller pays for prominence in a list.'],
  ['ency-pr', 'en', 'Public relations', 'PR', '<b>Public relations</b> (<b>PR</b>) is the practice of managing information between an organisation and the public.'],
];
for (const [name, lang, title, word, lede] of ency) {
  pages.push(page(name, `${title} — Encyclopedia`, lang, `<article>${K(`${name}-lede`, `<h1>${title}</h1><p>${lede} ${'It has a long history in print and in broadcasting. '.repeat(3)}</p>`)}
${K(`${name}-infobox`, `<table><tr><th colspan="2">${title}</th></tr><tr><th>Abbreviation</th><td>${word}</td></tr><tr><th>Type</th><td>Term</td></tr><tr><th>See also</th><td><a href="/wiki/Marketing">Marketing</a></td></tr></table>`)}
${K(`${name}-history`, `<h2>History</h2><p>The word <i>${word}</i> appears in ${'many documents from the period, '.repeat(4)}and in modern usage.</p><blockquote>${word} — a word that every editor meets sooner or later.</blockquote>`)}
${K(`${name}-seealso`, `<h2>See also</h2><ul><li><a href="/wiki/A">${word}</a></li><li><a href="/wiki/B">${word} (disambiguation)</a></li><li><a href="/wiki/C">Media literacy</a></li></ul>`)}
${K(`${name}-refs`, refs(6, word))}
${K(`${name}-links`, `<h2>External links</h2><ul><li><a href="${ext('archive.test', '/' + name)}">${word}</a> at the Archive</li><li><a href="${ext('library.test', '/' + name)}">${title}</a> — library guide</li></ul>`)}</article>
<aside class="side">${K(`${name}-toc`, `<b>Contents</b><ul><li><a href="#h">History</a></li><li><a href="#s">See also</a></li><li><a href="#r">References</a></li></ul>`)}${K(`${name}-langs`, `<b>Languages</b><ul><li><a href="${ext('de.encyclo.test', '/x')}">Deutsch</a></li><li><a href="${ext('fr.encyclo.test', '/x')}">Français</a></li><li><a href="${ext('ja.encyclo.test', '/x')}">日本語</a></li></ul>`)}</aside>`, { site: 'Encyclopedia' }));
}

// ---------------------------------------------------------------- dictionaries (7)
const dict = [
  ['dict-ad', 'en', 'ad', 'noun', ['An advertisement.', 'In tennis: advantage.'], 'Ad'],
  ['dict-sponsored', 'en', 'sponsored', 'adjective', ['Paid for by a sponsor.', 'Supported by a guarantor.'], 'Sponsored'],
  ['dict-promoted', 'en', 'promoted', 'verb (past participle)', ['Raised to a higher position or rank.', 'Advertised.'], 'Promoted'],
  ['dict-advertisement', 'en', 'advertisement', 'noun', ['A notice or announcement in a public medium.'], 'Advertisement'],
  ['dict-anzeige', 'de', 'Anzeige', 'Substantiv, f', ['Meldung einer Straftat.', 'Inserat in einer Zeitung.'], 'Anzeige'],
  ['dict-annonce', 'fr', 'annonce', 'nom féminin', ['Avis par lequel on fait savoir quelque chose.', 'Petite annonce.'], 'Annonce'],
  ['dict-koukoku', 'ja', '広告', '名詞', ['世間に広く知らせること。', '商品などの宣伝。'], '広告'],
];
for (const [name, lang, head, pos, senses, word] of dict) {
  pages.push(page(name, `${head} — Dictionary`, lang, `<article>${K(`${name}-entry`, `<h1>${head}</h1><div><span class="chip">${pos}</span> <span>/ad/</span></div><ol>${senses.map((s) => `<li>${s} <i>“The ${head} ran for a week.”</i></li>`).join('')}</ol>`)}
${K(`${name}-forms`, `<h2>Forms</h2><table><tr><th>Form</th><th>Example</th></tr><tr><td>${word}</td><td>an ${word.toLowerCase()} campaign</td></tr><tr><td>${word}s</td><td>two ${word.toLowerCase()}s</td></tr></table>`)}
${K(`${name}-translations`, `<h2>Translations</h2><dl><dt>German</dt><dd>Anzeige</dd><dt>French</dt><dd>annonce</dd><dt>Polish</dt><dd>reklama</dd><dt>Japanese</dt><dd>広告</dd></dl>`)}
${K(`${name}-related`, `<h2>Related words</h2><div class="grid">${['Ad', 'Sponsored', 'Promoted'].map((w, i) => `<div class="card"><span class="chip">${w}</span><a href="/define/${w.toLowerCase()}">${w}: meaning and usage in English</a></div>`).join('')}</div>`)}
${K(`${name}-sources`, `<h2>Sources</h2><ul><li><a href="${ext('etymology.test', '/' + head)}">Etymology online: ${head}</a></li><li><a href="${ext('corpus.test', '/' + head)}">Corpus examples for ${head}</a></li></ul>`)}</article>
<aside class="side">${K(`${name}-wotd`, `<div class="card"><b>Word of the day</b><div><span class="chip">${word}</span></div><a href="/wotd">See today's word</a></div>`)}</aside>`, { site: 'Dictionary' }));
}

// ---------------------------------------------------------------- API references (7)
const apis = ['ad', 'ads', 'sponsored', 'promoted', 'advertisement', 'ad_groups', 'promotions'];
for (const [i, ep] of apis.entries()) {
  const name = `api-${ep}`;
  pages.push(page(name, `${ep} — API reference`, 'en', `<article>${K(`${name}-head`, `<h1><code>/v2/${ep}</code></h1><p>Returns the ${ep} objects of an account. ${'Pagination uses cursors. '.repeat(3)}</p>`)}
${K(`${name}-fields`, `<h2>Fields</h2><table><tr><th>Name</th><th>Type</th><th>Description</th></tr><tr><td><code>id</code></td><td>string</td><td>Identifier</td></tr><tr><td>Sponsored</td><td>boolean</td><td>Whether the item is paid</td></tr><tr><td>Ad</td><td>object</td><td>The creative</td></tr><tr><td>Promoted</td><td>boolean</td><td>Boosted in feeds</td></tr></table>`)}
${K(`${name}-example`, `<h2>Example</h2><pre><code>GET /v2/${ep}?limit=10
{ "sponsored": true, "ad": { "id": "A1" } }</code></pre>`)}
${K(`${name}-endpoints`, `<h2>Related endpoints</h2><div class="grid">${['Ads', 'Sponsored', 'Audiences'].map((w) => `<div class="card"><span class="chip">${w}</span><div><a href="/docs/${w.toLowerCase()}">Reference for the ${w.toLowerCase()} endpoint group</a></div></div>`).join('')}</div>`)}
${K(`${name}-sdk`, `<h2>SDKs</h2><ul><li><a href="${ext('github-like.test', '/org/sdk-python')}">Python SDK on GitHub</a></li><li><a href="${ext('github-like.test', '/org/sdk-node')}">Node SDK on GitHub</a></li><li><a href="${ext('pkg.test', '/sdk')}">Package registry</a></li></ul>`)}</article>
<aside class="side">${K(`${name}-nav`, `<b>Reference</b><ul>${apis.map((a) => `<li><a href="/docs/${a}">${a}</a></li>`).join('')}</ul>`)}${K(`${name}-status`, `<div class="card"><b>API status</b><div><span class="chip">Ads</span> operational</div><div><span class="chip">Promoted</span> degraded</div><a href="${ext('status.test', '/')}">Status page</a></div>`)}</aside>`, { site: 'Developers' }));
}

// ---------------------------------------------------------------- forums (6)
const ranks = ['Promoted', 'Sponsor', 'Advertiser', 'Ad', 'Sponsored member', 'PR'];
for (const [i, rank] of ranks.entries()) {
  const name = `forum-${i + 1}`;
  const post = (n, user, r, ini, offsite) => K(`${name}-post-${n}`, `<div style="display:grid;grid-template-columns:140px 1fr;gap:12px" class="card"><div class="user"><span class="ini">${ini}</span><br><b>${user}</b><br><span class="chip">${r}</span><br>Posts: ${1000 + n * 37}</div><div class="body"><p>${'I had the same problem with the gearbox last winter, and the fix was simple. '.repeat(2)}</p><p>Signature: <a href="${ext(offsite, '/')}">my workshop videos</a> · <a href="${ext('photos.test', '/' + user)}">photos</a></p></div></div>`);
  pages.push(page(name, `Gearbox noise — Forum`, 'en', `<section>${K(`${name}-title`, `<h1>Gearbox noise after the service</h1><div><span class="chip">${i % 2 ? 'Ad' : 'Help'}</span> <a href="/forum/mechanics">Mechanics</a></div>`)}
${post(1, 'oakmoth', rank, 'OM', 'videos.test')}${post(2, 'alan_d', 'Moderator', 'AD', 'tube-like.test')}${post(3, 'ferrous', 'Member', 'FE', 'shop-like.test')}${post(4, 'pr_jones', rank, 'PR', 'blog-like.test')}
${K(`${name}-threads`, `<h2>Similar threads</h2><ul>${['Gearbox whine at 50 mph', 'Clutch judder when cold', 'Which oil after a rebuild?'].map((t, k) => `<li><span class="chip">${k === 1 ? rank : 'Solved'}</span> <a href="/t/${k}">${t}</a></li>`).join('')}</ul>`)}</section>
<aside class="side">${K(`${name}-supporters`, `<div class="card"><b>Forum supporters</b><p>Thanks to our members for keeping the lights on.</p><a href="/donate">Become a supporter</a></div>`)}</aside>`, { site: 'Garage Forum' }));
}

// ---------------------------------------------------------------- rate cards / media kits (5)
const formats = [['Sponsored post', '£450'], ['Advertisement, half page', '£1,200'], ['Promoted listing', '£90'], ['Newsletter ad', '£300'], ['Sponsored newsletter', '£650']];
for (let i = 0; i < 5; i++) {
  const name = `ratecard-${i + 1}`;
  pages.push(page(name, 'Advertise with us — Harbour Gazette', 'en', `<article>${K(`${name}-intro`, `<h1>Advertise with us</h1><p>Reach 120,000 readers a week. ${'Our audience is local, loyal and engaged. '.repeat(3)}</p>`)}
${K(`${name}-prices`, `<h2>Prices</h2><table><tr><th>Format</th><th>Price</th></tr>${formats.map(([f, p]) => `<tr><td>${f}</td><td>${p}</td></tr>`).join('')}</table>`)}
${K(`${name}-formats`, `<h2>Formats</h2><div class="grid">${formats.slice(0, 3).map(([f, p], k) => `<div class="card"><span class="chip">${['Sponsored', 'Ad', 'Promoted'][k]}</span><h3>${f}</h3><p>From ${p} a week.</p><a href="/advertise/${k}">See specifications for this format</a></div>`).join('')}</div>`)}
${K(`${name}-examples`, `<h2>Examples</h2><p>See how other businesses used a <i>Sponsored</i> label on our site: <a href="${ext('casestudies.test', '/harbour')}">case studies</a> and <a href="${ext('agency.test', '/work')}">our agency partner</a>.</p>`)}
${K(`${name}-contact`, `<h2>Contact</h2><p>Write to <a href="mailto:ads@harbour.test">ads@harbour.test</a>.</p>`)}</article>
<aside class="side">${K(`${name}-kit`, `<div class="card"><b>Media kit</b><p>Download the PDF.</p><a href="/mediakit.pdf">Media kit 2027</a></div>`)}</aside>`, { site: 'Harbour Gazette' }));
}

// ---------------------------------------------------------------- sports tables (5)
for (let i = 0; i < 5; i++) {
  const name = `sports-${i + 1}`;
  const tennis = `<table><tr><th>Player</th><th>Sets</th><th>Games</th><th>Points</th></tr><tr><td><a href="/p/okafor">C. Okafor</a></td><td>1</td><td>4</td><td>AD</td></tr><tr><td><a href="/p/lindqvist">M. Lindqvist</a></td><td>1</td><td>4</td><td>40</td></tr></table>`;
  const fixtures = ['HAT – ADS', 'PR – USA', 'ADS – KOC', 'AD – BAR'].map((f, k) => `<div class="card"><span class="chip">${f.split(' – ')[k % 2]}</span> <a href="/match/${k}">${f}</a> <small>${18 + k}:00</small></div>`).join('');
  pages.push(page(name, 'Live scores', 'en', `<section>${K(`${name}-tennis`, `<h2>Centre court</h2>${tennis}`)}
${K(`${name}-fixtures`, `<h2>Fixtures</h2><div class="grid">${fixtures}</div>`)}
${K(`${name}-table`, `<h2>Standings</h2><table><tr><th>#</th><th>Team</th><th>Code</th><th>Pts</th></tr><tr><td>1</td><td>Adana Demirspor</td><td>ADS</td><td>41</td></tr><tr><td>2</td><td>Hatayspor</td><td>HAT</td><td>39</td></tr><tr><td>3</td><td>Puerto Rico FC</td><td>PR</td><td>35</td></tr></table>`)}
${K(`${name}-broadcast`, `<h2>Where to watch</h2><ul><li><a href="${ext('tv-like.test', '/live')}">Live on Channel 4</a></li><li><a href="${ext('stream-like.test', '/sport')}">Stream the match</a></li></ul>`)}</section>
<aside class="side">${K(`${name}-players`, `<b>Players</b><ul><li><span class="ini">AD</span> <a href="/p/ad">A. Dimitrov</a></li><li><span class="ini">PR</span> <a href="/p/pr">P. Rossi</a></li></ul>`)}</aside>`, { site: 'Scores' }));
}

// ---------------------------------------------------------------- settings (3)
for (let i = 0; i < 3; i++) {
  const name = `settings-${i + 1}`;
  const rows = [['Ads personalisation', 'On'], ['Promoted posts in your feed', 'Off'], ['Sponsored content', 'Show'], ['Ad', 'Allow']];
  pages.push(page(name, 'Settings', 'en', `<section>${K(`${name}-privacy`, `<h1>Privacy and ads</h1>${rows.map(([l, v], k) => `<div class="card" style="display:flex;justify-content:space-between"><label for="s${k}">${l}</label><select id="s${k}"><option>${v}</option><option>Other</option></select></div>`).join('')}`)}
${K(`${name}-help`, `<p>Learn how <a href="/help/ads">ads work</a> or read the <a href="${ext('regulator.test', '/guidance')}">regulator's guidance</a>.</p>`)}</section>`, { one: true, site: 'Account' }));
}

// ---------------------------------------------------------------- news about advertising (5)
const kickers = ['Ads', 'Advertising', 'Sponsored content', 'Anzeige', 'PR'];
for (let i = 0; i < 5; i++) {
  const name = `news-${i + 1}`;
  const card = (k, kick, title) => `<div class="card"><a class="kicker" href="/topics/${kick.toLowerCase().replace(/\s+/g, '-')}">${kick}</a><h3><a href="/story/${k}">${title}</a></h3><p>${'Analysts expect the market to grow again next year. '.repeat(2)}</p></div>`;
  pages.push(page(name, 'Media — Trade Weekly', i === 3 ? 'de' : 'en', `<section>${K(`${name}-lead`, `<article><span class="chip">${kickers[i]}</span><h1>Regulator tightens rules on labelling</h1><p>From next year every <b>sponsored</b> post must say “Ad” in the first line. ${'Publishers have a year to comply. '.repeat(4)}</p><p>Read the <a href="${ext('regulator.test', '/rules')}">full rules</a> and the <a href="${ext('consultation.test', '/response')}">consultation response</a>.</p></article>`)}
${K(`${name}-row`, `<div class="grid">${card(1, kickers[i], 'Ad spending hits a record in the second quarter')}${card(2, 'Agencies', 'Agency mergers slow as budgets tighten')}${card(3, 'Media', 'Local radio finds new listeners online')}</div>`)}
${K(`${name}-more`, `<h2>More on ${kickers[i]}</h2><ul><li><a href="/story/4">Why “Promoted” still confuses readers</a></li><li><a href="/story/5">The history of the advertisement label</a></li></ul>`)}</section>
<aside class="side">${K(`${name}-popular`, `<b>Most read</b><ol><li><a href="/story/6">Sponsored podcasts grow up</a></li><li><a href="/story/7">PR firms and the new disclosure rules</a></li></ol>`)}</aside>`, { site: 'Trade Weekly' }));
}

// ---------------------------------------------------------------- round 5: real wrong hides (10)
// Each page reproduces the shape of a wrong hide found on a live page this round.
{
  const longDef = 'denoting an activity organized to raise money for a charity in which sponsors agree to donate money on completion of the activity, or a specified period or amount of it, by participants. '.repeat(2);
  // thefreedictionary.com/sponsored: an h2 headword over a definition in spans, in repeated sections.
  pages.push(page('r5-headword', 'sponsored - Dictionary', 'en', `<section>${['Collins', 'Random House', 'American Heritage'].map((src, k) => K(`r5-headword-${k}`, `<h2>sponsored</h2> (<span>ˈspɒnsəd</span>) <div><i><span>adj</span></i><div>${longDef.split(' ').map((w) => `<span>${w}</span>`).join(' ')}</div></div><div>${src} Dictionary © 2014</div>`, 'section', ` data-src="d${k}"`)).join('')}</section>`, { one: true, site: 'Dictionary' }));
  // The same site: a search highlight starting a reference title that links to another site.
  pages.push(page('r5-highlight', 'Sponsored - Library', 'en', `<section><h2>Literature</h2>${[1, 2, 3].map((k) => K(`r5-highlight-${k}`, `<span class="chip" style="background:#ff8">Sponsored</span> Research: Effect of Tin on the Mechanical Properties of Alloy ${k}<div><a href="${ext('library-like.test', `/paper/${k}`)}">Technical program</a></div>`, 'div', ' class="lit"')).join('')}</section>`, { one: true, site: 'Library' }));
  // advertising.amazon.com: a caption paragraph titling a long help section.
  pages.push(page('r5-help-caption', 'Sponsored Products', 'en', K('r5-help-caption-section', `<div><p class="caption">Sponsored Products placements</p><h2>Where do Sponsored Products ads appear?</h2><p>${'Ads appear on the store and beyond, including other owned sites and apps, on desktop and mobile, at the top of results and on product pages. '.repeat(3)}</p><p><a href="${ext('help-like.test', '/sp')}">Read the guide</a> · <a href="/console">Go to the console</a></p></div>`), { one: true, site: 'Help' }));
  // merriam-webster.com: the word ending the title of a link to an encyclopedia.
  pages.push(page('r5-link-title', 'advertisement - Dictionary', 'en', `<section><h1>advertisement</h1><p>${'the action of calling something to the attention of the public. '.repeat(3)}</p>${['Britannica.com', 'Wikipedia.org', 'Encyclopedia.com'].map((s, k) => K(`r5-link-title-${k}`, `<p>${s}: <a href="${ext(`ency${k}.test`, '/advertisement')}">Encyclopedia article about <em>advertisement</em></a></p>`, 'div', ' class="content-section-body"')).join('')}</section>`, { one: true, site: 'Dictionary' }));
  // thefreedictionary.com/advertisement: a chapter title quoted from a novel.
  pages.push(page('r5-chapter', 'advertisement - Literature', 'en', `<section><h2>In literature</h2>${['NORTHANGER ABBEY', 'PERSUASION', 'EMMA'].map((b, k) => K(`r5-chapter-${k}`, `<b>ADVERTISEMENT</b> BY THE AUTHORESS, TO ${b}<div><a href="${ext('books-like.test', `/b/${k}`)}">View in context</a></div>`, 'div', ' class="lit"')).join('')}</section>`, { one: true, site: 'Literature' }));
  // thefreedictionary.com/promoted: a highlighted word, a dash, then a quoted headline.
  pages.push(page('r5-dash', 'promoted - Literature', 'en', `<section><h2>In the news</h2>${['Stoke City, Middlesbrough, West Brom (play-offs)', 'Leeds, Burnley, Luton Town (after extra time)', 'Hull, Reading, Swansea City (on goal difference)'].map((t, k) => K(`r5-dash-${k}`, `<span class="chip" style="background:#ff8">Promoted</span> -- ${t}<div>How right or wrong the experts were with their predictions <a href="${ext('paper-like.test', `/p/${k}`)}">View in context</a></div>`, 'div', ' class="lit"')).join('')}</section>`, { one: true, site: 'Literature' }));
  // en.wikipedia.org/wiki/Advertising: "Library resources about <br> <b>Advertising</b>" over
  // links to other sites. Also python.org/psf/sponsors: a grid of sponsor tiles under a heading,
  // each logo served through a sponsor network's click link with alt "Sponsored: …".
  pages.push(page('r5-library-box', 'Advertising - Encyclopedia', 'en', `<article><h1>Advertising</h1><p>${'Advertising is the practice of calling public attention to a product. '.repeat(4)}</p></article><aside class="side">${K('r5-library-box-box', `<div><a href="/wiki/Library">Library resources</a> about <br> <b>Advertising</b> <hr></div><ul><li><a href="${ext('library-tool.test', '/ftl?su=Advertising')}">Resources in your library</a></li><li><a href="${ext('library-tool.test', '/ftl?su=Advertising&o=1')}">Resources in other libraries</a></li></ul>`, 'div', ' class="side-box"')}</aside>`, { site: 'Encyclopedia' }));
  pages.push(page('r5-sponsor-tiles', 'Sponsors - Software Foundation', 'en', `<article><p>${'The foundation would not be possible without the generous help of the following sponsors. '.repeat(2)}</p><h1>Partner Sponsors</h1>${K('r5-sponsor-tiles-grid', ['Zyte', 'Auth0', 'Minimus', 'Fastly', 'Sentry'].map((n, k) => `<div id="t${k}"><div class="ethical-content"><a href="${ext('sponsor-network.test', `/proxy/click/${k}`)}" rel="nofollow sponsored"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="200" height="80" alt="Sponsored: Software Foundation"></a></div><p>${n}</p></div>`).join(''), 'div', ' style="display:grid;grid-template-columns:repeat(5,1fr);gap:12px"')}</article>`, { one: true, site: 'Foundation' }));
  // eslint.org: "Sponsored by:" over a wall of sponsor logos.
  const logo = (k) => `<a href="${ext(`sponsor${k}.test`, '/')}" rel="sponsored"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="48" height="48" alt="Sponsor ${k}"></a>`;
  pages.push(page('r5-sponsor-wall', 'Linter — find problems in your code', 'en', `<section><h1>Find and fix problems in your code</h1><p>${'A static analysis tool for code, used by millions of projects. '.repeat(3)}</p>${K('r5-sponsor-wall-strip', `<div class="sponsor-text">Sponsored by:</div><div class="sponsors">${[1, 2, 3, 4, 5].map(logo).join(' ')} <a href="/sponsors">and more...</a></div>`, 'div', ' class="top-sponsors"')}</section>`, { one: true, site: 'Linter' }));
  // en.wikipedia.org/wiki/Native_advertising: a section whose h4 says "Sponsored videos" (its id too).
  pages.push(page('r5-wiki-section', 'Native advertising - Encyclopedia', 'en', `<article><h1>Native advertising</h1><p>${'Native advertising is paid media that matches the form of the platform. '.repeat(3)}</p>${['Sponsored videos', 'Sponsored articles'].map((t, k) => K(`r5-wiki-section-${k}`, `<div class="mw-heading"><h4 id="${t.replace(' ', '_')}">${t}</h4><span>[<a href="/w/edit?section=${k}">edit</a>]</span></div><p>${t} involve the content producer including or mentioning the advertiser in the content. ${'See the guidance of the regulator. '.repeat(3)}</p><p>See <a href="/wiki/Story_${k}_one_long_title_here">the history of sponsored media formats</a> and <a href="/wiki/Story_${k}_two_long_title_here">the regulation of paid content online</a>.</p>`, 'section', ` aria-labelledby="${t.replace(' ', '_')}"`)).join('')}</article>`, { one: true, site: 'Encyclopedia' }));
}

for (const [name, html] of pages) await writeFile(path.join(dir, `${name}.html`), html);
await writeFile(path.join(dir, 'index.json'), JSON.stringify(pages.map(([n]) => n), null, 1) + '\n');
console.log(`${pages.length} control pages written to ${path.relative(process.cwd(), dir)}`);
