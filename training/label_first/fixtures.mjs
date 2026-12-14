// Each answer is an external [label selector, whole-unit selector or null].
// The documents carry no answer attributes and make no network requests.
const image = '<img width="190" height="96" alt="Blue notebook" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22190%22 height=%2296%22%3E%3Cpath fill=%22steelblue%22 d=%22M0 0h190v96H0z%22/%3E%3C/svg%3E">';
const frame = '<iframe width="300" height="140" srcdoc="<p>Winter collection</p>"></iframe>';
const out = '<a href="https://store.example/offers">' + image + 'Explore the collection</a>';
const local = '<a href="/notebook">' + image + 'Blue notebook</a>';
const item = (badge = '', price = '£14.95') => '<li>' + badge + local + '<div>' + price + '</div></li>';
const grid = content => '<ul>' + item() + content + item() + '</ul>';
const badge = '<small>Sponsored</small>';
const cases = [
  ['shop', grid(item(badge)), 'small', 'li:nth-child(2)'],
  ['nested-price', grid('<li><div><small>Gesponsert</small>' + local + '</div><strong>12,40 €</strong></li>'), 'small', 'li:nth-child(2)'],
  ['split-japanese', grid(item('<small lang="ja"><b>広</b><b>告</b></small>', '890円')), 'small', 'li:nth-child(2)'],
  ['french-news', '<article><div><small>Contenu sponsorisé</small></div>' + out + '</article>', 'small', 'article'],
  ['polish-link', '<a href="https://partner.example/view"><small>Materiał sponsorowany</small>' + image + 'Czytaj dalej</a>', 'small', 'a'],
  ['spanish-frame', '<aside><small>Publicidad</small>' + frame + '</aside>', 'small', 'aside'],
  ['css-frame', '<style>i:after{content:"Advertisement"}</style><section><i></i>' + frame + '</section>', 'i', 'section'],
  ['mixed-stream', '<article><h2>Local news</h2><a href="/weather">Read the forecast</a><div>' + badge + out + '</div><a href="/sport">Sport</a></article>', 'small', 'article > div'],
  ['caption-last', '<figure>' + frame + '<figcaption>Anzeige</figcaption></figure>', 'figcaption', 'figure'],
  ['local-native', '<article>' + badge + local + '</article>', 'small', 'article'],
  ['linked-copy', '<section><small>Paid post</small><a href="https://store.example/plan">Discover an easier way to book your next trip</a></section>', 'small', 'section'],
  ['detached', '<article><h2>Latest headlines</h2><small>Advertisement</small>' + frame + '<a href="/news">More news</a></article>', 'small', 'iframe'],
  ['far-frame', '<article><small style="margin-bottom:55px">Advertisement</small>' + frame + '<p>Community video</p></article>', 'small', null],
  ['adjacent-news', '<article><small>Ad</small>' + out + '<h2>News archive</h2>' + local + '</article>', 'small', null],
  ['glossary', '<dl><dt>Ad</dt><dd>Short for advertisement. ' + out + '</dd></dl>', 'dt', null],
  ['rates', '<table><tr><td>Sponsored post</td><td>£450</td><td>' + out + '</td></tr></table>', 'td:first-child', null],
  ['navigation', '<nav><a href="/ads">Ads</a>' + out + '</nav>', 'nav a:first-child', null],
  ['directory', '<article><h2>Partner content</h2>' + out + '</article>', 'h2', null],
  ['forum-rank', '<article><small>Promoted</small>' + local + '<button>Reply</button></article>', 'small', null],
  ['editorial-kicker', grid(item('<small>Ads</small>', 'News')), 'small', null],
  ['story-on-ads', '<article><p>What is an <em>Ad</em> worth?</p>' + out + '</article>', 'em', null],
  ['initials', '<article><span>AD</span><a href="/author">' + image + 'Alice Davis</a></article>', 'span', null],
  ['donor-list', '<section><small>Sponsored by</small>' + out + '<a href="https://elsewhere.example/">' + image + '</a></section>', 'small', null],
  ['mixed-neighbours', '<section>' + badge + local + out + '</section>', 'small', null],
  ['hidden-template', grid(item('<small hidden>Sponsored</small>')) , null, null],
  ['invisible', '<article><small style="opacity:0">Sponsored</small>' + out + '</article>', null, null],
];
export const fixtures = cases.map(([name, body, label, target]) => ({
  name, expected: label ? [[label, target]] : [],
  html: `<!doctype html><html lang="en"><meta charset="utf-8"><style>
    body {font:16px/1.4 sans-serif; margin:26px}
    main {width:870px} article,section,figure,aside,li {padding:12px; border:1px solid #aaa; width:320px}
    ul {display:flex; gap:15px; list-style:none} li {width:210px} a,img,iframe,small:not([hidden]),i {display:block}
    a {width:205px} small,i {font:12px/1.5 sans-serif}
  </style><main><h1>Weekly digest</h1>${body}<p>Next issue on Monday</p></main></html>`,
}));

// Multiple identical disclosures must stay associated with their own box.
fixtures.push({
  name: 'two-paid-items',
  html: fixtures[0].html.replace(grid(item(badge)), grid(item(badge) + item(badge))),
  expected: [['li:nth-child(2) small', 'li:nth-child(2)'], ['li:nth-child(3) small', 'li:nth-child(3)']],
});
